import { spawn, spawnSync } from 'node:child_process'
import type { ExecutionUsage, Id } from '../../shared/domain'
import type { RuntimeAdapter, RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RunSpec } from '../domain'
import { CommonCliRuntime, extractErrorMessage, nonNegativeNumber, shellTarget, usageFromRecord, type CommonCliRuntimeOptions, type RunState } from '../cli-runtime'
import { parseVerificationCommands } from '../../shared/verification-command'
import type { ParsedJsonlLine } from '../jsonl-parser'

export type { RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RuntimeUsage } from '../domain'
export type { RunSpec, RuntimeAdapter } from '../domain'

export type ClaudeRuntimeOptions = Omit<CommonCliRuntimeOptions, 'provider' | 'authArgs' | 'unavailableMessage' | 'command'> & { command?: string }
type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>
/**
 * No Claude, `input_tokens` NÃO inclui cache: o prompt total é input + cache_read + cache_creation.
 * Somamos para `inputTokens` (mesma semântica do Codex, onde o cache é subconjunto da entrada);
 * `cachedInputTokens` continua sendo só a leitura de cache.
 */
const withCacheInInput = (usage: ProviderUsage | undefined, raw: unknown): ProviderUsage | undefined => {
  if (!usage || !raw || typeof raw !== 'object') return usage
  const record = raw as Record<string, unknown>
  const creation = nonNegativeNumber(record.cache_creation_input_tokens)
  const read = nonNegativeNumber(record.cache_read_input_tokens)
  if (usage.inputTokens === undefined || (creation === undefined && read === undefined)) return usage
  return { ...usage, inputTokens: usage.inputTokens + (read ?? 0) + (creation ?? 0) }
}
const optionalUsage = (value: unknown): ProviderUsage | undefined => {
  const parsed = usageFromRecord(value)
  if (!parsed) return undefined
  return Object.fromEntries(Object.entries(parsed).filter(([, metric]) => metric !== undefined)) as ProviderUsage
}

/** `tool_result.content` é string ou lista de blocos `{type:'text', text}`. */
const toolResultText = (content: unknown): string => typeof content === 'string'
  ? content
  : Array.isArray(content) ? content.map((part) => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '').filter(Boolean).join('\n') : ''

/** Lista positiva do modo read-only: nenhuma ferramenta de escrita ou execução (Edit, Write, Bash, NotebookEdit...). */
export const CLAUDE_READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob'] as const

/**
 * O agente do squad não herda hooks, plugins nem MCPs pessoais de quem usa a máquina:
 * eles bloqueavam ferramentas e multiplicavam o custo. O login continua valendo.
 */
const ISOLATED_CONFIG = ['--setting-sources', 'project,local', '--strict-mcp-config'] as const

/** Fonte única do comando e das consultas de login; a detecção de ferramentas reaproveita estes valores. */
export const CLAUDE_COMMAND = 'claude'
export const CLAUDE_AUTH_ARGS: readonly string[] = ['auth', 'status']
/** Flags que `argsFor` realmente passa ao `claude`; sua ausência em `claude --help` indica CLI incompatível. */
export const CLAUDE_REQUIRED_FLAGS: readonly string[] = ['--print', '--output-format', '--verbose', '--model', '--tools', '--allowedTools', '--setting-sources', '--strict-mcp-config', '--permission-mode', '--resume', '--include-partial-messages', '--settings']
export const CLAUDE_HELP_ARGS: readonly string[] = ['--help']

/**
 * Interpretadores e wrappers: `Bash(<bin>:*)` equivaleria a liberar execução arbitrária,
 * então para eles só o comando exato é liberado (sem argumentos extras).
 */
const ARBITRARY_EXEC_BINARIES = new Set([
  'sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh',
  'node', 'nodejs', 'deno', 'bun', 'python', 'ruby', 'perl', 'php', 'lua', 'rscript', 'osascript', 'pwsh', 'powershell', 'cmd',
  'env', 'eval', 'exec', 'sudo', 'doas', 'xargs', 'nohup', 'time', 'timeout', 'command', 'builtin', 'find',
  'npx', 'pnpx', 'bunx', 'uvx', 'uv', 'pipx'
])

/** Normaliza maiúsculas, caminho, extensão do Windows e sufixo de versão (`python3.12` → `python`). */
function binaryName(command: string): string {
  const base = (command.split(' ')[0] ?? '').split(/[\\/]/).pop() ?? ''
  return base.toLowerCase().replace(/\.(exe|cmd|bat)$/, '').replace(/[\d.]+$/, '')
}

export function allowedBashPatterns(command: string): string[] {
  return ARBITRARY_EXEC_BINARIES.has(binaryName(command)) ? [`Bash(${command})`] : [`Bash(${command})`, `Bash(${command}:*)`]
}

export class ClaudeCodeAdapter extends CommonCliRuntime {
  private readonly toolByUseId = new Map<string, { tool: 'shell' | 'edit' | 'read' | 'search' | 'web' | 'other'; target: string; command?: string }>()
  constructor(options: ClaudeRuntimeOptions)
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(optionsOrCwd: ClaudeRuntimeOptions | string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void) {
    const options: ClaudeRuntimeOptions = typeof optionsOrCwd === 'string' ? { cwd: optionsOrCwd, onOutput, onExit } : optionsOrCwd
    super({ ...options, provider: 'claude-code', command: options.command ?? CLAUDE_COMMAND, authArgs: [...CLAUDE_AUTH_ARGS], unavailableMessage: 'Claude Code sem login ativo.' })
  }

  protected argsFor(spec: RunSpec, hookUrl?: string): string[] {
    const model = spec.model?.trim()
    const modelArgs = model ? ['--model', model] : []
    const session = spec.resumeSessionId?.trim()
    const verificationTools = spec.mode === 'read-only'
      ? []
      : parseVerificationCommands(spec.verificationCommand).flatMap((cmd) => allowedBashPatterns(cmd))
    const access = spec.mode === 'read-only'
      ? ['--tools', CLAUDE_READ_ONLY_TOOLS.join(','), '--permission-mode', 'plan']
      : [...(verificationTools.length ? ['--allowedTools', ...verificationTools] : []), '--permission-mode', 'acceptEdits']
    if (hookUrl) access.push('--settings', JSON.stringify({ hooks: { PermissionRequest: [{ matcher: '*', hooks: [{
      type: 'http', url: hookUrl, timeout: 3700, headers: { Authorization: 'Bearer $MIRANTE_HOOK_TOKEN' }, allowedEnvVars: ['MIRANTE_HOOK_TOKEN']
    }] }] } }))
    const stream = spec.streamText ? ['--include-partial-messages'] : []
    // '--tools' e '--allowedTools' são variadicos no CLI; '--' garante que o prompt nunca seja lido como nome de ferramenta ou flag.
    return session
      ? ['-p', '--output-format', 'stream-json', '--verbose', ...stream, ...modelArgs, ...ISOLATED_CONFIG, ...access, '--resume', session, '--', spec.prompt]
      : ['-p', '--output-format', 'stream-json', '--verbose', ...stream, ...modelArgs, ...ISOLATED_CONFIG, ...access, '--', spec.prompt]
  }

  protected translateLine(state: RunState, line: ParsedJsonlLine): void {
    if (!line.value || typeof line.value !== 'object') return
    const record = line.value as Record<string, unknown>
    if (record.type === 'rate_limit_event' && record.rate_limit_info && typeof record.rate_limit_info === 'object' && !Array.isArray(record.rate_limit_info)) {
      const info = record.rate_limit_info as Record<string, unknown>
      if (info.status === 'rejected') state.claudeRateLimitInfo = info
    }
    if (record.type === 'stream_event') {
      // Pedaços da mensagem enquanto é escrita (só com --include-partial-messages).
      const event = record.event && typeof record.event === 'object' ? record.event as Record<string, unknown> : {}
      const delta = event.delta && typeof event.delta === 'object' ? event.delta as Record<string, unknown> : {}
      if (event.type === 'message_start') { state.textDeltas = true; this.emitText(state, '', true) }
      if (event.type === 'content_block_delta' && delta.type === 'text_delta' && typeof delta.text === 'string') { state.textDeltas = true; this.emitText(state, delta.text) }
      return
    }
    if (record.type === 'assistant' && !state.textDeltas) {
      const message = record.message && typeof record.message === 'object' ? record.message as Record<string, unknown> : record
      const text = (Array.isArray(message.content) ? message.content : [])
        .map((block) => block && typeof block === 'object' && (block as Record<string, unknown>).type === 'text' ? String((block as Record<string, unknown>).text ?? '') : '')
        .filter(Boolean).join('\n\n')
      if (text) this.emitText(state, text, true)
    }
    if (record.type === 'assistant' || record.type === 'user') {
      const message = record.message && typeof record.message === 'object' ? record.message as Record<string, unknown> : record
      const content = Array.isArray(message.content) ? message.content : []
      const commandRuns: Array<{ command: string; output: string; isError: boolean }> = []
      for (const blockValue of content) {
        if (!blockValue || typeof blockValue !== 'object') continue
        const block = blockValue as Record<string, unknown>
        if (block.type === 'tool_use') {
          const name = String(block.name ?? '')
          const input = block.input && typeof block.input === 'object' ? block.input as Record<string, unknown> : {}
          const tool = /bash|shell/i.test(name) ? 'shell' : /edit|write/i.test(name) ? 'edit' : /read/i.test(name) ? 'read' : /search|grep|glob/i.test(name) ? 'search' : /web|browser/i.test(name) ? 'web' : 'other'
          const command = tool === 'shell' && typeof input.command === 'string' ? input.command.trim() : ''
          const target = command ? shellTarget(command) : String(input.file_path ?? input.path ?? input.pattern ?? input.query ?? name)
          const useId = String(block.id ?? '')
          if (useId) this.toolByUseId.set(`${state.run.id}:${useId}`, { tool, target, ...(command ? { command } : {}) })
          this.emitActivity(state, { kind: 'tool_started', tool, target, ...(command ? { command } : {}) })
        } else if (block.type === 'tool_result') {
          const isError = block.is_error === true
          const useId = String(block.tool_use_id ?? '')
          const prior = this.toolByUseId.get(`${state.run.id}:${useId}`)
          this.emitActivity(state, { kind: 'tool_finished', tool: prior?.tool ?? 'other', target: prior?.target ?? 'resultado da ferramenta', ...(prior?.command ? { command: prior.command } : {}), status: isError ? 'error' : 'ok' })
          // Anotação normalizada para o Main montar a mesma evidência de comando do Codex.
          if (prior?.command) commandRuns.push({ command: prior.command, output: toolResultText(block.content), isError })
          if (useId) this.toolByUseId.delete(`${state.run.id}:${useId}`)
        }
      }
      // Uma mensagem pode trazer vários resultados (ferramentas em paralelo): nenhum sobrescreve o outro.
      if (commandRuns.length) record.mirante_commands = commandRuns
    }
    if (record.type === 'system' && typeof record.session_id === 'string') state.providerThreadId = record.session_id
    if (record.type === 'error' || (record.type === 'result' && record.is_error === true)) {
      const error = extractErrorMessage(record.message) ?? extractErrorMessage(record.error) ?? extractErrorMessage(record.result)
      // Sem mensagem extraível, ainda assim é falha: não deixa um exit 0 virar `succeeded`.
      state.providerError = error ?? 'Claude Code reportou erro sem mensagem.'
    }
    if (record.type === 'result' && typeof record.result === 'string') state.finalMessage = record.result
    // No `result` o custo (`total_cost_usd`) fica no topo, fora de `usage`: mescla os dois, tokens do `usage` aninhado.
    const nested = withCacheInInput(optionalUsage(record.usage), record.usage)
    const top = record.type === 'result' || record.type === 'usage' ? optionalUsage(record) : undefined
    const usage = nested || top ? { ...top, ...nested, ...(top?.estimatedCostUsd !== undefined ? { estimatedCostUsd: top.estimatedCostUsd } : {}) } : undefined
    if (usage) state.usage = { ...state.usage, ...usage }
  }
}
