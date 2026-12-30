import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { EventBus } from '../core/event-bus'
import { projectEvents, type Projection } from '../core/projector'
import { createDefaultRuntimeRegistry } from '../runtimes/codex/factory'
import type { RuntimeAdapter, RuntimeExit, RuntimeText } from '../runtimes/domain'
import type { RuntimeRegistry } from '../runtimes/registry'
import { isProviderId, MIRANTE_AGENT_ID, type DomainEvent, type EventType, type Execution, type ProviderId } from '../shared/domain'
import { MIRANTE_CONVERSATION_TASK_ID, MIRANTE_THREAD_ID, parseMiranteReply, visibleReplyText, type MiranteAction, type MiranteReplyOutcome } from '../shared/mirante-chat'
import { preferredReadyTool, toolDescriptor, type ToolDetection, type ToolProvider } from '../shared/tool-detection'
import type { MiranteChatEvent } from '../shared/bridge'
import { buildMirantePrompt } from './mirante-prompt'
import { redactBounded } from './redaction'
import { isApiKeyVerified } from './api-key-verification'

/**
 * Conversa de verdade com o Mirante.
 *
 * Cada mensagem da pessoa vira uma execução somente leitura na ferramenta do Mirante
 * (sempre `read-only`), na pasta do projeto ou, sem projeto, numa pasta neutra do app.
 * O texto chega aos poucos para a tela; a resposta final e as mensagens ficam no Event Log
 * do projeto (human→maestro e maestro→human). A sessão da ferramenta é retomada a cada
 * mensagem; se a retomada falhar, o Mirante recomeça com as últimas mensagens como contexto.
 */

export type { MiranteChatEvent } from '../shared/bridge'

export interface MiranteChatDeps {
  bus: EventBus
  registry?: RuntimeRegistry<RuntimeAdapter>
  /** Pasta vazia do app para conversar sem projeto. Quem fornece garante que existe. */
  neutralDir: () => Promise<string>
  /** Estado das ferramentas; o serviço guarda o resultado por pouco tempo. */
  detectTools: () => Promise<Array<Pick<ToolDetection, 'provider' | 'state' | 'nextAction'>>>
  notify: (event: MiranteChatEvent) => void
  timeoutMs?: number
  detectionTtlMs?: number
  now?: () => Date
}

export interface MiranteChatService {
  send(input: { projectId: string; body: string }): Promise<{ turnId: string }>
  /** Responde de novo à última mensagem da pessoa, sem repeti-la no histórico. */
  retry(input: { projectId: string }): Promise<{ turnId: string }>
  stop(input: { projectId: string }): Promise<void>
  /** Resposta em andamento no projeto, com o texto já escrito (para quem abre a tela no meio). */
  current(projectId: string): { turnId: string; text: string } | undefined
  /** Há resposta em andamento, mesmo antes de o texto começar. */
  isBusy(projectId: string): boolean
  shutdown(): Promise<void>
}

export const MAX_MESSAGE_CHARS = 8_000
const DEFAULT_TIMEOUT_MS = 10 * 60_000
const DEFAULT_DETECTION_TTL_MS = 60_000

interface Turn {
  projectId: string
  turnId: string
  humanMessageId: string
  text: string
  stopRequested: boolean
  adapter?: RuntimeAdapter
  runId?: string
}

type RunOutcome =
  | { kind: 'succeeded'; exit: RuntimeExit; text: string }
  | { kind: 'stopped'; exit?: RuntimeExit; text: string }
  | { kind: 'failed'; exit?: RuntimeExit; text: string; reason: string }

export function createMiranteChatService(deps: MiranteChatDeps): MiranteChatService {
  const registry = deps.registry ?? createDefaultRuntimeRegistry()
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const ttl = deps.detectionTtlMs ?? DEFAULT_DETECTION_TTL_MS
  const now = deps.now ?? (() => new Date())
  const turns = new Map<string, Turn>()
  const running = new Set<Promise<void>>()
  let closed = false
  let detection: { at: number; value: Awaited<ReturnType<MiranteChatDeps['detectTools']>> } | undefined

  const iso = () => now().toISOString()
  const project = async (projectId: string): Promise<Projection> => projectEvents(await deps.bus.list(projectId))
  const publish = (projectId: string, type: EventType, actorId: string, payload: Record<string, unknown>, correlationId: string) =>
    deps.bus.publish({ id: randomUUID(), type, projectId, actorId, payload, correlationId, occurredAt: iso() } satisfies DomainEvent)

  const tools = async (fresh = false) => {
    if (!fresh && detection && now().getTime() - detection.at < ttl) return detection.value
    const value = await deps.detectTools()
    detection = { at: now().getTime(), value }
    return value
  }

  /** A pessoa escolheu a ferramenta do Mirante (Configurações)? Escolha do app não conta. */
  const chosenByPerson = (state: Projection) => state.events.some((event) => {
    const payload = event.payload as { agentId?: unknown; provider?: unknown }
    return event.actorId === 'human' && payload.agentId === MIRANTE_AGENT_ID && payload.provider !== undefined
      && (event.type === 'agent.runtime.changed' || event.type === 'agent.configured')
  })

  const isApiKeyAvailable = (): boolean => {
    if (!registry.has('openai-compatible')) return false
    try {
      return registry.create('openai-compatible', { cwd: '.' }).isAvailable() && isApiKeyVerified()
    } catch {
      return false
    }
  }

  /**
   * Ferramenta da conversa: a escolhida pela pessoa ou, se ela nunca escolheu, a primeira
   * pronta do catálogo (gravada no agente para Configurações mostrar a mesma).
   */
  const resolveTool = async (state: Projection, projectId: string): Promise<{ provider?: ProviderId; ready: boolean; hint?: string; alternative?: ToolProvider }> => {
    const declared = state.agents[MIRANTE_AGENT_ID]?.runtime
    const detections = await tools()
    let provider: ProviderId | undefined = isProviderId(declared) ? declared : undefined
    if (!chosenByPerson(state)) {
      const preferred: ProviderId | undefined = preferredReadyTool(detections) ?? (isApiKeyAvailable() ? 'openai-compatible' : undefined)
      if (preferred && preferred !== provider) {
        if (state.agents[MIRANTE_AGENT_ID]) await publish(projectId, 'agent.runtime.changed', 'system', { agentId: MIRANTE_AGENT_ID, provider: preferred }, `agent:${MIRANTE_AGENT_ID}`)
        provider = preferred
      }
    }
    if (provider === 'openai-compatible') {
      const ready = isApiKeyAvailable()
      const alternative = preferredReadyTool(detections)
      return {
        provider,
        ready,
        hint: ready ? undefined : 'Configure uma API Key válida em Configurações → Ferramentas → API Key direta.',
        alternative
      }
    }
    const status = detections.find((item) => item.provider === provider)
    const ready = Boolean(provider && registry.has(provider) && status?.state === 'ready')
    const alternative = preferredReadyTool(detections.filter((item) => item.provider !== provider))
    return { provider, ready, hint: status?.nextAction, alternative }
  }

  const lastSession = (state: Projection, provider: ProviderId): string | undefined => Object.values(state.executions)
    .filter((execution): execution is Execution & { providerThreadId: string } => execution.kind === 'conversation' && execution.agentId === MIRANTE_AGENT_ID
      && execution.provider === provider && execution.status === 'succeeded' && Boolean(execution.providerThreadId))
    .at(-1)?.providerThreadId

  const toolLabel = (provider?: ProviderId) => provider === 'claude-code' || provider === 'codex-cli' || provider === 'cursor-agent' ? toolDescriptor(provider).name : provider === 'openai-compatible' ? 'API Key (OpenAI compatível)' : 'ferramenta do Mirante'

  /** Motivo em linguagem simples; o detalhe técnico fica só no registro da execução. */
  const plainReason = (exit: RuntimeExit | undefined, provider?: ProviderId): string => {
    const name = toolLabel(provider)
    if (exit?.status === 'timed_out') return 'A resposta demorou demais e foi interrompida.'
    if (exit?.status !== 'succeeded' && exit?.usageLimit) {
      const reset = exit.usageLimit.resetsAt ? Date.parse(exit.usageLimit.resetsAt) : Number.NaN
      if (Number.isFinite(reset)) {
        const time = new Date(reset).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false })
        return `O ${name} atingiu o limite de uso. Volta às ${time}.`
      }
      return `O ${name} atingiu o limite de uso e não disse quando volta.`
    }
    const error = (exit?.error ?? '').toLowerCase()
    if (/enoent|not found|não encontrad/.test(error)) return `O ${name} não foi encontrado neste computador.`
    if (/login|auth|unauthori|401|403|credential|sign in/.test(error)) return `O ${name} pediu login de novo.`
    if (/\b429\b|overloaded/.test(error)) return `O ${name} está sobrecarregado agora. Tente de novo em instantes.`
    return `O ${name} parou de responder no meio do caminho.`
  }

  const startRun = async (turn: Turn, provider: ProviderId, cwd: string, prompt: string, model: string | undefined, resumeSessionId: string | undefined): Promise<RunOutcome> => {
    const runId = randomUUID()
    turn.runId = runId
    turn.text = ''
    let settle: (exit: RuntimeExit) => void = () => undefined
    const exited = new Promise<RuntimeExit>((resolve) => { settle = resolve })
    const adapter = registry.create(provider, {
      cwd,
      onText: (chunk: RuntimeText) => {
        if (chunk.runId !== runId) return
        turn.text = chunk.replace ? chunk.text : turn.text + chunk.text
        deps.notify({ projectId: turn.projectId, turnId: turn.turnId, kind: 'text', text: chunk.text, ...(chunk.replace ? { replace: true } : {}) })
      },
      onExit: (exit) => { if (exit.runId === runId) settle(exit) }
    })
    turn.adapter = adapter
    const execution: Execution = {
      id: runId, projectId: turn.projectId, taskId: MIRANTE_CONVERSATION_TASK_ID, kind: 'conversation', agentId: MIRANTE_AGENT_ID, provider,
      ...(model ? { model } : {}), status: 'queued', attempt: 1, workspacePath: cwd, baseWorkspacePath: cwd, isolation: 'shared'
    }
    const correlationId = `conversation:${turn.turnId}`
    try {
      await publish(turn.projectId, 'execution.created', MIRANTE_AGENT_ID, { execution }, correlationId)
      await publish(turn.projectId, 'execution.starting', MIRANTE_AGENT_ID, { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID }, correlationId)
      if (turn.stopRequested || closed) {
        await publish(turn.projectId, 'execution.cancelled', 'human', { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID, reason: 'Resposta interrompida.', finishedAt: iso() }, correlationId)
        return { kind: 'stopped', text: '' }
      }
      const run = await adapter.start({
        runId, taskId: MIRANTE_CONVERSATION_TASK_ID, provider, prompt, cwd, mode: 'read-only', timeoutMs, streamText: true,
        ...(model ? { model } : {}), ...(resumeSessionId ? { resumeSessionId } : {})
      })
      if (run.status === 'running') await publish(turn.projectId, 'execution.started', MIRANTE_AGENT_ID, { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID, startedAt: run.startedAt }, correlationId)
      if (turn.stopRequested || closed) await adapter.cancel(runId).catch(() => undefined)
      const exit = await exited
      const status = exit.status ?? (exit.code === 0 ? 'succeeded' : 'failed')
      const telemetry = { ...(exit.providerThreadId ? { providerThreadId: exit.providerThreadId } : {}), ...(exit.usage ? { usage: exit.usage } : {}), finishedAt: exit.finishedAt ?? iso() }
      if (turn.stopRequested && status !== 'succeeded') {
        await publish(turn.projectId, 'execution.cancelled', 'human', { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID, reason: 'Resposta interrompida.', ...telemetry }, correlationId)
        return { kind: 'stopped', exit, text: turn.text }
      }
      if (status === 'succeeded') {
        const raw = exit.finalMessage?.trim() ? exit.finalMessage : turn.text
        await publish(turn.projectId, 'execution.succeeded', MIRANTE_AGENT_ID, { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID, summary: redactBounded(parseMiranteReply(raw).text, 400), evidenceIds: [], ...telemetry }, correlationId)
        return { kind: 'succeeded', exit, text: raw }
      }
      const reason = redactBounded(exit.error ?? `A ferramenta encerrou com código ${exit.code ?? 'desconhecido'}.`, 600)
      await publish(turn.projectId, status === 'timed_out' ? 'execution.timed_out' : status === 'cancelled' ? 'execution.cancelled' : 'execution.failed', MIRANTE_AGENT_ID, { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID, reason, ...telemetry }, correlationId)
      return { kind: 'failed', exit, text: turn.text, reason: plainReason(exit, provider) }
    } catch (error) {
      await adapter.cancel(runId).catch(() => undefined)
      const reason = redactBounded(error instanceof Error ? error.message : String(error), 600)
      await publish(turn.projectId, 'execution.failed', MIRANTE_AGENT_ID, { executionId: runId, taskId: MIRANTE_CONVERSATION_TASK_ID, reason, finishedAt: iso() }, correlationId).catch(() => undefined)
      return { kind: 'failed', text: turn.text, reason: plainReason({ runId, code: null, error: reason }, provider) }
    } finally {
      turn.adapter = undefined
      await adapter.shutdown().catch(() => undefined)
    }
  }

  const reply = async (turn: Turn, input: { body: string; actions?: MiranteAction[]; outcome?: MiranteReplyOutcome; failureReason?: string; executionId?: string }) => {
    await publish(turn.projectId, 'message.sent', MIRANTE_AGENT_ID, {
      from: MIRANTE_AGENT_ID, to: 'human', body: input.body, act: 'inform', taskId: '', threadId: MIRANTE_THREAD_ID, replyTo: turn.humanMessageId,
      ...(input.actions?.length ? { actions: input.actions } : {}),
      ...(input.outcome ? { outcome: input.outcome, failureReason: input.failureReason } : {}),
      ...(input.executionId ? { executionId: input.executionId } : {})
    }, `maestro:${turn.humanMessageId}`)
  }

  const runTurn = async (turn: Turn, body: string): Promise<void> => {
    let finalStatus: 'succeeded' | MiranteReplyOutcome = 'failed'
    try {
      const state = await project(turn.projectId)
      const tool = await resolveTool(state, turn.projectId)
      if (turn.stopRequested) {
        await reply(turn, { body: '', outcome: 'stopped', failureReason: 'Você interrompeu a resposta.' })
        finalStatus = 'stopped'
        return
      }
      if (!tool.provider || !tool.ready) {
        detection = undefined
        const name = toolLabel(tool.provider)
        const failureReason = tool.alternative
          ? `O ${name} não está pronto agora. ${tool.hint ?? ''} Se preferir, o Mirante pode conversar pelo ${toolDescriptor(tool.alternative).name}.`.replace(/\s+/g, ' ').trim()
          : `O ${name} não está pronto agora e não há outra ferramenta pronta. ${tool.hint ?? 'Confira as ferramentas em Configurações.'}`.replace(/\s+/g, ' ').trim()
        await reply(turn, { body: '', outcome: 'failed', failureReason, actions: tool.alternative ? [{ type: 'switch_tool', provider: tool.alternative }] : [{ type: 'open_settings' }] })
        return
      }
      const provider = tool.provider
      const folder = state.projects[turn.projectId]?.workspacePath
      const hasProjectFolder = Boolean(folder && existsSync(folder))
      const cwd = hasProjectFolder ? folder! : await deps.neutralDir()
      const model = state.agents[MIRANTE_AGENT_ID]?.model
      const session = lastSession(state, provider)
      const promptFor = (resumed: boolean) => buildMirantePrompt({ state, projectId: turn.projectId, provider, hasProjectFolder, body, resumed, humanMessageId: turn.humanMessageId })
      let outcome = await startRun(turn, provider, cwd, promptFor(Boolean(session)), model, session)
      // Retomada que falhou sem escrever nada: recomeça a sessão, levando as últimas mensagens.
      if (outcome.kind === 'failed' && session && !outcome.text.trim() && !turn.stopRequested && !closed) {
        deps.notify({ projectId: turn.projectId, turnId: turn.turnId, kind: 'text', text: '', replace: true })
        outcome = await startRun(turn, provider, cwd, promptFor(false), model, undefined)
      }
      const executionId = turn.runId
      if (outcome.kind === 'succeeded') {
        const parsed = parseMiranteReply(outcome.text)
        if (parsed.text || parsed.actions.length) {
          await reply(turn, { body: parsed.text, actions: parsed.actions, executionId })
          finalStatus = 'succeeded'
        } else {
          await reply(turn, { body: '', outcome: 'failed', failureReason: 'O Mirante terminou sem responder.', executionId })
        }
        return
      }
      const partial = parseMiranteReply(visibleReplyText(outcome.text)).text
      if (outcome.kind === 'stopped') {
        await reply(turn, { body: partial, outcome: 'stopped', failureReason: 'Você interrompeu a resposta.', executionId })
        finalStatus = 'stopped'
        return
      }
      // A ferramenta pode ter caído (login, desinstalação): oferece trocar, sem trocar sozinho.
      detection = undefined
      const after = await resolveToolStatus(provider)
      const actions: MiranteAction[] = !after.ready && after.alternative ? [{ type: 'switch_tool', provider: after.alternative }] : []
      const failureReason = !after.ready
        ? `${outcome.reason} ${after.hint ?? ''}`.replace(/\s+/g, ' ').trim()
        : outcome.reason
      await reply(turn, { body: partial, outcome: 'failed', failureReason, actions, executionId })
    } catch (error) {
      const reason = redactBounded(error instanceof Error ? error.message : String(error), 300)
      await reply(turn, { body: turn.text ? visibleReplyText(turn.text) : '', outcome: 'failed', failureReason: `Não consegui registrar a resposta: ${reason}` }).catch(() => undefined)
    } finally {
      turns.delete(turn.projectId)
      deps.notify({ projectId: turn.projectId, turnId: turn.turnId, kind: 'finished', status: finalStatus })
    }
  }

  const resolveToolStatus = async (provider: ProviderId) => {
    const detections = await tools(true)
    const status = detections.find((item) => item.provider === provider)
    return { ready: status?.state === 'ready', hint: status?.nextAction, alternative: preferredReadyTool(detections.filter((item) => item.provider !== provider)) }
  }

  const begin = async (projectId: string, humanMessageId: string, body: string) => {
    const turn: Turn = { projectId, turnId: randomUUID(), humanMessageId, text: '', stopRequested: false }
    turns.set(projectId, turn)
    deps.notify({ projectId, turnId: turn.turnId, kind: 'started' })
    const work = runTurn(turn, body)
    running.add(work)
    void work.finally(() => running.delete(work))
    return { turnId: turn.turnId }
  }

  const guard = async (projectId: unknown) => {
    if (closed) throw new Error('O app está fechando.')
    if (typeof projectId !== 'string' || !projectId.trim()) throw new Error('projectId is required.')
    if (turns.has(projectId)) throw new Error('O Mirante ainda está respondendo. Espere terminar ou toque em Parar.')
    if (!(await project(projectId)).projects[projectId]) throw new Error('Project does not exist.')
  }

  return {
    async send({ projectId, body }) {
      const text = typeof body === 'string' ? body.trim() : ''
      if (!text) throw new Error('Escreva uma mensagem para o Mirante.')
      if (text.length > MAX_MESSAGE_CHARS) throw new Error(`A mensagem passou de ${MAX_MESSAGE_CHARS} caracteres.`)
      await guard(projectId)
      const messageId = randomUUID()
      // Reserva o turno antes de gravar: duas mensagens seguidas não disparam duas respostas.
      turns.set(projectId, { projectId, turnId: '', humanMessageId: messageId, text: '', stopRequested: false })
      try {
        await deps.bus.publish({
          id: messageId, type: 'message.sent', projectId, actorId: 'human', correlationId: `maestro:${messageId}`, occurredAt: iso(),
          payload: { from: 'human', to: MIRANTE_AGENT_ID, body: text, act: 'request', taskId: '', threadId: MIRANTE_THREAD_ID }
        })
      } catch (error) {
        turns.delete(projectId)
        throw error
      }
      return begin(projectId, messageId, text)
    },
    async retry({ projectId }) {
      await guard(projectId)
      const state = await project(projectId)
      const last = Object.values(state.messages)
        .filter((message) => message.threadId === MIRANTE_THREAD_ID && ((message.from === 'human' && message.to === MIRANTE_AGENT_ID) || message.from === MIRANTE_AGENT_ID))
        .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
      const human = [...last].reverse().find((message) => message.from === 'human')
      if (!human) throw new Error('Não há mensagem para responder de novo.')
      return begin(projectId, human.id, human.body)
    },
    async stop({ projectId }) {
      const turn = typeof projectId === 'string' ? turns.get(projectId) : undefined
      if (!turn) return
      turn.stopRequested = true
      if (turn.adapter && turn.runId) await turn.adapter.cancel(turn.runId).catch(() => undefined)
    },
    current(projectId) {
      const turn = turns.get(projectId)
      return turn?.turnId ? { turnId: turn.turnId, text: turn.text } : undefined
    },
    isBusy: (projectId) => turns.has(projectId),
    async shutdown() {
      closed = true
      await Promise.all([...turns.values()].map((turn) => { turn.stopRequested = true; return turn.adapter && turn.runId ? turn.adapter.cancel(turn.runId).catch(() => undefined) : undefined }))
      await Promise.race([Promise.allSettled([...running]), new Promise((resolve) => setTimeout(resolve, 2_000).unref?.())])
    }
  }
}

export interface IpcLike { handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void }

export const MIRANTE_CHAT_CHANNELS = {
  send: 'mirante:chat:send', retry: 'mirante:chat:retry', stop: 'mirante:chat:stop', current: 'mirante:chat:current', event: 'mirante:chat:event'
} as const

/** O renderer só fala com o projeto ativo (`resolveProject` recusa qualquer outro). */
export function registerMiranteChatIpc(ipc: IpcLike, service: MiranteChatService, resolveProject: (value: unknown) => string) {
  ipc.handle(MIRANTE_CHAT_CHANNELS.send, (_event, input) => {
    const raw = (input ?? {}) as { body?: unknown; projectId?: unknown }
    return service.send({ projectId: resolveProject(raw.projectId), body: typeof raw.body === 'string' ? raw.body : '' })
  })
  ipc.handle(MIRANTE_CHAT_CHANNELS.retry, (_event, projectId) => service.retry({ projectId: resolveProject(projectId) }))
  ipc.handle(MIRANTE_CHAT_CHANNELS.stop, (_event, projectId) => service.stop({ projectId: resolveProject(projectId) }))
  ipc.handle(MIRANTE_CHAT_CHANNELS.current, (_event, projectId) => service.current(resolveProject(projectId)) ?? null)
}
