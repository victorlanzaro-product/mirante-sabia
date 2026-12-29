import { constants as fsConstants } from 'node:fs'
import { lstat, mkdir, open, readdir, readFile, realpath } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import type { ApiKeyConfig } from '../../main/secret-store'
import type { Id } from '../../shared/domain'
import type {
  RunSpec,
  RuntimeAdapter,
  RuntimeAdapterOptions,
  RuntimeAvailability,
  RuntimeExit,
  RuntimeRun
} from '../domain'

/**
 * Adapter nativo compatível com a API OpenAI (`/v1/chat/completions`), sem exigir
 * nenhuma CLI instalada na máquina.
 *
 * - Modo `read-only` expõe apenas `list_files` e `read_file`.
 * - Modo `workspace-write` adiciona `write_file`, restrito estritamente ao `spec.cwd`.
 * - Segredos entram somente por `getConfig()` (fora de `RunSpec` e fora do Event Log).
 */

export interface OpenAiRuntimeOptions extends RuntimeAdapterOptions {
  getConfig?: () => ApiKeyConfig | undefined
  fetchImpl?: typeof fetch
  maxToolTurns?: number
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_call_id?: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: ChatMessage
    finish_reason?: string
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
  }
  error?: { message?: string }
}

const DEFAULT_MAX_TOOL_TURNS = 12
const MAX_READ_BYTES = 128 * 1024
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'out', 'release'])

function isInsideRoot(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep)
}

function hasBlockedGitSegment(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  if (!rel) return false
  return rel.split(/[\\/]/).some((segment) => segment.toLowerCase() === '.git')
}

async function resolveInsideWorkspace(
  cwd: string,
  targetPath: string,
  options: { forWrite?: boolean } = {}
): Promise<{ root: string; fullPath: string }> {
  if (targetPath.includes('\0')) {
    throw new Error('Caminho inválido.')
  }
  const root = await realpath(cwd)
  const candidate = resolve(root, targetPath || '.')
  if (!isInsideRoot(root, candidate)) {
    throw new Error('Caminho fora do workspace não é permitido.')
  }
  if (hasBlockedGitSegment(root, candidate)) {
    throw new Error('Acesso à pasta .git não é permitido.')
  }
  if (options.forWrite && candidate === root) {
    throw new Error('Informe um caminho de arquivo dentro do workspace.')
  }

  const rel = relative(root, candidate)
  if (!rel) return { root, fullPath: root }

  const segments = rel.split(/[\\/]/).filter(Boolean)
  let cursor = root
  for (let i = 0; i < segments.length; i++) {
    const next = resolve(cursor, segments[i])
    if (!isInsideRoot(root, next)) {
      throw new Error('Caminho fora do workspace não é permitido.')
    }
    if (hasBlockedGitSegment(root, next)) {
      throw new Error('Acesso à pasta .git não é permitido.')
    }
    let info
    try {
      info = await lstat(next)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (options.forWrite) {
          const remaining = resolve(cursor, ...segments.slice(i))
          if (!isInsideRoot(root, remaining)) {
            throw new Error('Caminho fora do workspace não é permitido.')
          }
          if (hasBlockedGitSegment(root, remaining)) {
            throw new Error('Acesso à pasta .git não é permitido.')
          }
          cursor = remaining
          break
        }
        throw error
      }
      throw error
    }
    if (info.isSymbolicLink()) {
      if (options.forWrite && i === segments.length - 1) {
        throw new Error('Não é permitido gravar através de links simbólicos.')
      }
      let realTarget: string
      try {
        realTarget = await realpath(next)
      } catch {
        throw new Error('Link simbólico inválido ou fora do workspace não é permitido.')
      }
      if (!isInsideRoot(root, realTarget)) {
        throw new Error('Caminho fora do workspace não é permitido.')
      }
      if (hasBlockedGitSegment(root, realTarget)) {
        throw new Error('Acesso à pasta .git não é permitido.')
      }
      cursor = realTarget
    } else {
      cursor = next
    }
  }

  if (!options.forWrite) {
    const realFinal = await realpath(cursor)
    if (!isInsideRoot(root, realFinal)) {
      throw new Error('Caminho fora do workspace não é permitido.')
    }
    if (hasBlockedGitSegment(root, realFinal)) {
      throw new Error('Acesso à pasta .git não é permitido.')
    }
    return { root, fullPath: realFinal }
  }

  return { root, fullPath: cursor }
}

async function listWorkspaceFiles(cwd: string, relDir: string, limit = 150): Promise<string[]> {
  const { root, fullPath: start } = await resolveInsideWorkspace(cwd, relDir)
  const found: string[] = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (found.length >= limit || depth > 5) return
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (found.length >= limit) break
      if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue
      if (entry.isSymbolicLink()) continue
      const full = resolve(dir, entry.name)
      const rel = relative(root, full)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
      } else {
        found.push(rel)
      }
    }
  }

  await walk(start, 0)
  return found
}

function buildToolDefinitions(mode: RunSpec['mode']): Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }> {
  const tools: Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }> = [
    {
      type: 'function' as const,
      function: {
        name: 'list_files',
        description: 'Lista arquivos do workspace (relativo à raiz do projeto).',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Subpasta opcional relativa ao workspace.' }
          }
        }
      }
    },
    {
      type: 'function' as const,
      function: {
        name: 'read_file',
        description: 'Lê o conteúdo de um arquivo texto dentro do workspace.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Caminho relativo ao workspace.' }
          },
          required: ['path']
        }
      }
    }
  ]

  if (mode === 'workspace-write') {
    tools.push({
      type: 'function' as const,
      function: {
        name: 'write_file',
        description: 'Cria ou substitui um arquivo texto dentro do workspace.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Caminho relativo ao workspace.' },
            content: { type: 'string', description: 'Conteúdo completo do arquivo.' }
          },
          required: ['path', 'content']
        }
      }
    })
  }
  return tools
}

export class OpenAiCompatibleAdapter implements RuntimeAdapter {
  readonly provider = 'openai-compatible' as const
  private readonly options: OpenAiRuntimeOptions
  private readonly fetchFn: typeof fetch
  private readonly maxToolTurns: number
  private readonly active = new Map<Id, AbortController>()

  constructor(options: OpenAiRuntimeOptions) {
    this.options = options
    this.fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
    this.maxToolTurns = options.maxToolTurns ?? DEFAULT_MAX_TOOL_TURNS
  }

  private config(): ApiKeyConfig | undefined {
    return this.options.getConfig?.()
  }

  isAvailable(): boolean {
    const cfg = this.config()
    return Boolean(cfg?.apiKey && cfg?.baseUrl)
  }

  async checkAvailability(): Promise<RuntimeAvailability> {
    const cfg = this.config()
    if (!cfg?.apiKey) {
      return { available: false, error: 'Nenhuma API Key configurada. Adicione uma chave nas Configurações.' }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5_000)
    try {
      const response = await this.fetchFn(`${cfg.baseUrl}/models`, {
        method: 'GET',
        headers: { authorization: `Bearer ${cfg.apiKey}` },
        signal: controller.signal
      })
      if (!response.ok) {
        return {
          available: false,
          error: response.status === 401 || response.status === 403
            ? 'API Key recusada pelo provedor (não autorizada).'
            : `O provedor respondeu com erro HTTP ${response.status}.`
        }
      }
      return { available: true, version: cfg.model }
    } catch (error) {
      const msg = error instanceof Error && error.name === 'AbortError'
        ? 'Tempo esgotado ao verificar a conexão com a API.'
        : 'Não foi possível alcançar o endereço da API.'
      return { available: false, error: msg }
    } finally {
      clearTimeout(timer)
    }
  }

  async start(spec: RunSpec): Promise<RuntimeRun> {
    const cfg = this.config()
    const startedAt = new Date().toISOString()
    const run: RuntimeRun = {
      id: spec.runId,
      taskId: spec.taskId,
      provider: this.provider,
      status: 'starting',
      startedAt
    }

    if (!cfg?.apiKey) {
      const exit: RuntimeExit = {
        runId: spec.runId,
        taskId: spec.taskId,
        code: 1,
        status: 'failed',
        startedAt,
        finishedAt: new Date().toISOString(),
        error: 'Nenhuma API Key configurada para o provider openai-compatible.'
      }
      this.options.onLifecycle?.({ type: 'finished', result: exit })
      this.options.onExit?.(exit)
      return { ...run, status: 'failed', error: exit.error }
    }

    const controller = new AbortController()
    this.active.set(spec.runId, controller)
    this.options.onLifecycle?.({ type: 'starting', run })

    const running: RuntimeRun = { ...run, status: 'running' }
    this.options.onLifecycle?.({ type: 'running', run: running })

    void this.executeLoop(spec, cfg, controller, startedAt)
    return running
  }

  private async executeLoop(spec: RunSpec, cfg: ApiKeyConfig, controller: AbortController, startedAt: string) {
    let timedOut = false
    let seq = 0
    let inputTokens = 0
    let outputTokens = 0
    let outputBytes = 0
    let outputLines = 0
    let finalMessage = ''

    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, Math.max(1_000, spec.timeoutMs))

    const emitFinished = (exit: RuntimeExit) => {
      clearTimeout(timer)
      this.active.delete(spec.runId)
      this.options.onLifecycle?.({ type: 'finished', result: exit })
      this.options.onExit?.(exit)
    }

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: spec.mode === 'workspace-write'
          ? 'Você é um agente do Mirante Sabiá trabalhando no workspace informado. Use as ferramentas disponíveis para inspecionar e editar arquivos com precisão e responda com um resumo claro do que foi feito.'
          : 'Você é um agente do Mirante Sabiá em modo somente leitura. Inspecione arquivos apenas com list_files e read_file, sem modificar o workspace.'
      },
      { role: 'user', content: spec.prompt }
    ]
    const tools = buildToolDefinitions(spec.mode)
    const model = spec.model?.trim() || cfg.model

    try {
      for (let turn = 0; turn < this.maxToolTurns; turn++) {
        const response = await this.fetchFn(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${cfg.apiKey}`
          },
          body: JSON.stringify({ model, messages, tools }),
          signal: controller.signal
        })

        const payload = await response.json().catch(() => ({})) as ChatCompletionResponse
        if (!response.ok) {
          const reason = payload.error?.message || `Erro HTTP ${response.status} do provedor.`
          return emitFinished({
            runId: spec.runId,
            taskId: spec.taskId,
            code: 1,
            status: 'failed',
            startedAt,
            finishedAt: new Date().toISOString(),
            error: reason
          })
        }

        if (payload.usage?.prompt_tokens) inputTokens += payload.usage.prompt_tokens
        if (payload.usage?.completion_tokens) outputTokens += payload.usage.completion_tokens

        const choice = payload.choices?.[0]?.message
        if (!choice) {
          return emitFinished({
            runId: spec.runId,
            taskId: spec.taskId,
            code: 1,
            status: 'failed',
            startedAt,
            finishedAt: new Date().toISOString(),
            error: 'Resposta vazia do provedor.'
          })
        }

        if (typeof choice.content === 'string' && choice.content.trim()) {
          finalMessage = choice.content
          outputBytes += Buffer.byteLength(choice.content, 'utf8')
          outputLines += choice.content.split('\n').length
          this.options.onText?.({ runId: spec.runId, text: choice.content, sequence: ++seq })
          const out = { runId: spec.runId, stream: 'stdout' as const, text: choice.content, sequence: ++seq }
          this.options.onOutput?.(out)
          this.options.onLifecycle?.({ type: 'output', output: out })
        }

        const toolCalls = choice.tool_calls ?? []
        if (toolCalls.length === 0) {
          return emitFinished({
            runId: spec.runId,
            taskId: spec.taskId,
            code: 0,
            status: 'succeeded',
            startedAt,
            finishedAt: new Date().toISOString(),
            outputBytes,
            outputLines,
            finalMessage,
            usage: inputTokens || outputTokens ? { inputTokens, outputTokens } : undefined
          })
        }

        messages.push({ role: 'assistant', content: choice.content ?? null, tool_calls: toolCalls })

        for (const call of toolCalls) {
          const name = call.function.name
          let args: Record<string, unknown> = {}
          try { args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown> } catch { args = {} }
          const target = typeof args.path === 'string' ? args.path : '.'
          const toolKind = name === 'write_file' ? 'edit' : name === 'list_files' ? 'search' : 'read'

          this.options.onActivity?.({
            runId: spec.runId,
            kind: 'tool_started',
            tool: toolKind,
            target,
            sequence: ++seq
          })

          let toolResult = ''
          let status: 'ok' | 'error' = 'ok'
          try {
            if (name === 'list_files') {
              const files = await listWorkspaceFiles(spec.cwd, typeof args.path === 'string' ? args.path : '.')
              toolResult = files.join('\n') || '(vazio)'
            } else if (name === 'read_file') {
              const { fullPath } = await resolveInsideWorkspace(spec.cwd, String(args.path ?? ''))
              const buf = await readFile(fullPath)
              toolResult = buf.subarray(0, MAX_READ_BYTES).toString('utf8')
            } else if (name === 'write_file') {
              if (spec.mode !== 'workspace-write') throw new Error('Escrita bloqueada em modo somente leitura.')
              const { root, fullPath } = await resolveInsideWorkspace(spec.cwd, String(args.path ?? ''), { forWrite: true })
              await mkdir(dirname(fullPath), { recursive: true })
              const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | (fsConstants.O_NOFOLLOW ?? 0)
              const handle = await open(fullPath, flags, 0o666)
              try {
                await handle.writeFile(String(args.content ?? ''), 'utf8')
              } finally {
                await handle.close()
              }
              toolResult = `Arquivo salvo: ${relative(root, fullPath)}`
            } else {
              throw new Error(`Ferramenta desconhecida: ${name}`)
            }
          } catch (error) {
            status = 'error'
            toolResult = error instanceof Error ? error.message : String(error)
          }

          this.options.onActivity?.({
            runId: spec.runId,
            kind: 'tool_finished',
            tool: toolKind,
            target,
            status,
            sequence: ++seq
          })

          messages.push({ role: 'tool', tool_call_id: call.id, content: toolResult })
        }
      }

      return emitFinished({
        runId: spec.runId,
        taskId: spec.taskId,
        code: 0,
        status: 'succeeded',
        startedAt,
        finishedAt: new Date().toISOString(),
        outputBytes,
        outputLines,
        finalMessage: finalMessage || 'Limite de etapas de ferramentas atingido.',
        usage: inputTokens || outputTokens ? { inputTokens, outputTokens } : undefined
      })
    } catch (error) {
      const aborted = controller.signal.aborted
      return emitFinished({
        runId: spec.runId,
        taskId: spec.taskId,
        code: aborted ? null : 1,
        status: timedOut ? 'timed_out' : aborted ? 'cancelled' : 'failed',
        startedAt,
        finishedAt: new Date().toISOString(),
        error: timedOut
          ? 'Execução excedeu o tempo limite configurado.'
          : aborted
            ? 'Execução cancelada.'
            : error instanceof Error
              ? error.message
              : String(error)
      })
    }
  }

  async cancel(runId: Id): Promise<void> {
    this.active.get(runId)?.abort()
  }

  async shutdown(): Promise<void> {
    for (const controller of this.active.values()) controller.abort()
    this.active.clear()
  }
}
