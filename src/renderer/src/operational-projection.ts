import type { Projection } from '../../core/projector'
import type { Agent, Approval, DomainEvent, Execution, ProviderId, SessionAgent, Task, WaitingKind } from '../../shared/domain'
import { formatFailureReason } from './failure-message'
import type { AttentionReason, NeedsYou } from './project-attention'
import type { OperationalState } from './operational-state-meta'
import { STAGE_NAMES, stageInSentence } from './stage-names'
import { pausedTaskUsageLimit } from './usage-limit-model'

/**
 * P2 · Projeção operacional única. Função pura sobre o estado projetado (`projectEvents`)
 * e um `now` injetado: não publica evento, não lê relógio, não toca no Main.
 * Lista de agentes, fila de pedidos, quadro e rodapé leem daqui, então contam a mesma coisa.
 */

export type RequestKind = 'permission' | 'delivery_approval' | 'delivery_integration' | 'plan' | 'failure' | 'block' | 'start_task' | 'ci_fix' | 'session'
export type RequestTarget =
  | { type: 'permission'; requestId: string }
  | { type: 'approval'; approvalId: string }
  | { type: 'integration'; executionId: string }
  | { type: 'plan'; planId: string }
  | { type: 'execution'; executionId: string }
  | { type: 'task'; taskId: string }
  /** Dispatch recusado (`policy.evaluated` negado): a ação é ir a Configurações. */
  | { type: 'policy_decision'; decisionId: string }
  /** Bloqueio declarado em `agent.status.changed`. */
  | { type: 'agent_status'; eventId: string }
  | { type: 'ci_fix'; executionId: string; sha: string }
  | { type: 'session'; sessionId: string; agent?: SessionAgent }

/** De onde vem o rótulo de um bloqueio. "Sem login" só com evidência explícita. */
export type BlockEvidence = 'not_logged_in' | 'not_found' | 'provider_unavailable' | 'missing_profile' | 'reported' | 'unreported'

export interface OperationalRequest {
  /** Identidade estável e única: `tipo:alvo`. */
  id: string
  kind: RequestKind
  reason: AttentionReason
  agentId: string
  taskId?: string
  since: string
  /** O que você decide ou abre: approvalId, planId, executionId ou o fato que bloqueou. */
  target: RequestTarget
  targetId: string
  /** Texto curto e honesto do pedido. */
  label: string
  detail?: string
  block?: BlockEvidence
  /** Forma legada, para quem ainda consome `NeedsYou`. */
  needsYou: NeedsYou
}

export interface OperationalAgent {
  id: string
  name: string
  runtime: Agent['runtime']
  state: OperationalState
  reason: string
  /** Todos os pedidos do agente, na ordem da fila. */
  requestIds: string[]
  taskId?: string
  executionId?: string
}

export type OperationalColumnId = 'ideas' | 'doing' | 'review' | 'awaiting' | 'done'
export interface OperationalColumn { id: OperationalColumnId; title: string; statuses: Task['status'][]; tasks: Task[] }

export interface OperationalCounters { agents: number; running: number; reviewing: number; awaitingYou: number; blocked: number }

export interface OperationalProjection {
  agents: OperationalAgent[]
  requests: OperationalRequest[]
  board: OperationalColumn[]
  /** Tarefas aprovadas cuja integração no Git ainda falta (status gravado segue `completed`). */
  awaitingIntegrationTaskIds: string[]
  counters: OperationalCounters
}

/** Estado de detecção de ferramenta (forma do `ToolDetection` do J1); opcional enquanto o J1 não entra. */
export type ProviderDetectionState = 'missing' | 'signed_out' | 'incompatible' | 'error' | 'ready'
export type ProviderDetection = Partial<Record<ProviderId, { state: ProviderDetectionState }>>

export interface OperationalOptions {
  /** Epoch em ms. Sempre injetado: a projeção não lê o relógio. */
  now: number
  projectId?: string
  providerDetection?: ProviderDetection
}

/** Execução rodando sem nenhum sinal por mais que isto vira "sem sinal da ferramenta". */
export const NO_SIGNAL_MS = 120_000

/**
 * Quadro. `awaiting_human` tem coluna própria ("Esperando você"): a revisão do agente
 * terminou e falta só você; "Revisando" fica só com `in_review`.
 */
export const operationalColumns: ReadonlyArray<Omit<OperationalColumn, 'tasks'>> = [
  { id: 'ideas', title: STAGE_NAMES.queue, statuses: ['draft', 'queued'] },
  { id: 'doing', title: STAGE_NAMES.doing, statuses: ['in_progress', 'failed'] },
  { id: 'review', title: STAGE_NAMES.review, statuses: ['in_review'] },
  { id: 'awaiting', title: STAGE_NAMES.needsYou, statuses: ['awaiting_human'] },
  { id: 'done', title: STAGE_NAMES.done, statuses: ['completed'] }
]

/** `awaitingIntegration`: tarefas aprovadas e ainda não integradas contam em "Esperando você", não em "Entregue". */
export function operationalBoard(tasks: Task[], awaitingIntegration: ReadonlySet<string> = new Set()): OperationalColumn[] {
  const columnOf = (task: Task): OperationalColumnId | undefined =>
    task.status === 'completed' && awaitingIntegration.has(task.id) ? 'awaiting' : operationalColumns.find((column) => column.statuses.includes(task.status))?.id
  return operationalColumns.map((column) => ({ ...column, statuses: [...column.statuses], tasks: tasks.filter((task) => columnOf(task) === column.id) }))
}

/** Prioridade de um pedido para decidir o estado do agente (menor vence). */
export const requestPriority: Record<AttentionReason, number> = { permission: 0, gate: 0, session_waiting: 0, integration: 1, ci_failed: 2, plan: 3, failed: 4, timed_out: 4, provider_unavailable: 5, missing_profile: 5, blocked: 6, ready_to_run: 7 }

const kindFor: Record<AttentionReason, RequestKind> = {
  permission: 'permission', gate: 'delivery_approval', integration: 'delivery_integration', plan: 'plan', failed: 'failure', timed_out: 'failure', ci_failed: 'ci_fix', provider_unavailable: 'block', missing_profile: 'block', blocked: 'block', ready_to_run: 'start_task', session_waiting: 'session'
}

const blockLabel: Record<BlockEvidence, string> = {
  not_logged_in: 'sem login', not_found: 'ferramenta não encontrada', provider_unavailable: 'ferramenta indisponível',
  missing_profile: 'sem perfil declarado', reported: 'bloqueado', unreported: 'bloqueado sem motivo registrado'
}

const LOGIN_TEXT = /sem login|not logged in|signed[ _-]?out|logged[ _-]?out/i
const NOT_FOUND_TEXT = /não encontrad|nao encontrad|not found|enoent/i

function waitingSessionRequests(sessions: Projection['terminalSessions'], projectId?: string): OperationalRequest[] {
  const providerName = (agent?: SessionAgent) => agent === 'claude-code' ? 'Claude Code' : agent === 'cursor-agent' ? 'Cursor CLI' : agent === 'codex-cli' ? 'Codex' : 'A sessão do terminal'
  const detailFor = (kind?: WaitingKind) => kind === 'permission' ? 'quer permissão para continuar' : kind === 'question' ? 'fez uma pergunta' : kind === 'auth' ? 'pediu login' : 'espera você'
  const out: OperationalRequest[] = []
  for (const [sessionId, current] of Object.entries(sessions)) {
    if (!current.opened || current.state !== 'waiting' || (projectId && current.projectId !== projectId)) continue
    const agent = current.agent
    const label = `${providerName(agent)} ${detailFor(current.kind)}`
    const needsYou: NeedsYou = { reason: 'session_waiting', since: current.since, action: 'open_session', sessionId, requestId: `session:${sessionId}:${current.since}`, detail: label }
    out.push(request(`session:${sessionId}`, needsYou, { type: 'session', sessionId, ...(agent ? { agent } : {}) }, sessionId, label, undefined, needsYou.requestId))
  }
  return out
}

/**
 * Evidência de um provider recusado. Ordem: detecção do J1 (se houver), depois o motivo
 * registrado, inequívoco. Sem nenhum dos dois, "ferramenta indisponível" — nunca "sem login".
 */
export function classifyUnavailable(provider: string | undefined, recordedReason: string, detection?: ProviderDetection): BlockEvidence {
  const detected = provider ? detection?.[provider as ProviderId]?.state : undefined
  if (detected === 'signed_out') return 'not_logged_in'
  if (detected === 'missing') return 'not_found'
  if (LOGIN_TEXT.test(recordedReason)) return 'not_logged_in'
  if (NOT_FOUND_TEXT.test(recordedReason)) return 'not_found'
  return 'provider_unavailable'
}

function request(agentId: string, needsYou: NeedsYou, target: RequestTarget, targetId: string, label: string, block?: BlockEvidence, requestId?: string): OperationalRequest {
  return {
    id: requestId ?? `${target.type}:${targetId}`, kind: kindFor[needsYou.reason], reason: needsYou.reason, agentId, since: needsYou.since, target, targetId, label,
    ...(needsYou.taskId ? { taskId: needsYou.taskId } : {}), ...(needsYou.detail ? { detail: needsYou.detail } : {}), ...(block ? { block } : {}), needsYou
  }
}

/** Ordem estável da fila: mais antigo primeiro, depois agente, prioridade e id. */
export function compareRequests(a: OperationalRequest, b: OperationalRequest): number {
  return a.since.localeCompare(b.since) || a.agentId.localeCompare(b.agentId) || requestPriority[a.reason] - requestPriority[b.reason] || a.id.localeCompare(b.id)
}

const payloadOf = (event: DomainEvent) => event.payload as Record<string, unknown>
const executionIdOfCreated = (event: DomainEvent) => (payloadOf(event).execution as { id?: string } | undefined)?.id

/**
 * Entregas aprovadas em worktree Git que ainda não foram integradas. O projector marca a tarefa
 * como `completed` ao aprovar; "entregue" de verdade só existe depois de integrar. Sem Git
 * (`shared`) ou com `integratedAt` (inclusive histórico em que aprovar já integrava) não entra.
 */
export function pendingIntegrations(state: Projection): Array<{ approval: Approval; task: Task; execution: Execution }> {
  const out: Array<{ approval: Approval; task: Task; execution: Execution }> = []
  const seen = new Set<string>()
  for (const approval of Object.values(state.approvals).filter((item) => item.status === 'granted')) {
    const task = state.tasks[approval.taskId]
    const execution = state.executions[approval.executionId]
    if (!task || task.status !== 'completed') continue
    if (!execution || execution.projectId !== approval.projectId) continue
    if (execution.isolation !== 'git_worktree' || !execution.commitSha || execution.integratedAt) continue
    if (execution.pullRequest?.state === 'open') continue
    if (seen.has(execution.id)) continue
    seen.add(execution.id)
    out.push({ approval, task, execution })
  }
  return out
}

/** Mesmo padrão do app: sem política gravada vale `ask`. `allow` roda sozinho e `deny` nem chega ao humano. */
function startNeedsHuman(state: Projection, task: Task): boolean {
  const effect = state.policies[`policy:${task.projectId}`]?.rules.implementation ?? 'ask'
  if (effect !== 'ask') return false
  if (task.currentExecutionId && ACTIVE.includes(state.executions[task.currentExecutionId]?.status)) return false
  return task.dependencyIds.every((id) => state.tasks[id]?.status === 'completed')
}

/**
 * Todos os pedidos abertos do log, um por fato (aprovação, plano, execução, recusa, bloqueio),
 * sem filtrar projeto nem agente. Mesmas regras de abertura e resolução do G1.
 */
export function collectRequests(state: Projection, detection?: ProviderDetection, projectId?: string): OperationalRequest[] {
  const events = state.events
  const out: OperationalRequest[] = []
  for (const r of Object.values(state.permissions)) {
    if (r.status !== 'pending') continue
    out.push(request(r.agentId, { reason: 'permission', requestId: r.id, since: r.requestedAt, action: 'decide', taskId: r.taskId, executionId: r.executionId },
      { type: 'permission', requestId: r.id }, r.id, 'quer rodar um comando'))
  }
  for (const approval of Object.values(state.approvals).filter((item) => item.status === 'pending')) {
    const task = state.tasks[approval.taskId]
    const agentId = task?.assigneeId ?? approval.requestedBy
    out.push(request(agentId, { reason: 'gate', since: approval.requestedAt, action: 'decide', taskId: approval.taskId, approvalId: approval.id },
      { type: 'approval', approvalId: approval.id }, approval.id, 'entrega pronta para sua aprovação'))
  }
  for (const { approval, task, execution } of pendingIntegrations(state)) {
    const agentId = task.assigneeId ?? execution.agentId
    const since = approval.decidedAt ?? approval.requestedAt
    out.push(request(agentId, { reason: 'integration', since, action: 'integrate', taskId: task.id, executionId: execution.id, approvalId: approval.id },
      { type: 'integration', executionId: execution.id }, execution.id, 'entrega aprovada pronta para integrar'))
  }
  for (const plan of Object.values(state.plans).filter((item) => item.status === 'proposed')) {
    const agentId = events.find((event) => event.type === 'plan.proposed' && (payloadOf(event).plan as { id?: string } | undefined)?.id === plan.id)?.actorId ?? 'maestro'
    out.push(request(agentId, { reason: 'plan', since: plan.createdAt, action: 'review_plan', planId: plan.id }, { type: 'plan', planId: plan.id }, plan.id, 'plano proposto aguardando decisão'))
  }
  for (const execution of Object.values(state.executions)) {
    const pullRequest = execution.pullRequest
    const task = state.tasks[execution.taskId]
    const checks = pullRequest?.checks
    if (!task || task.projectId !== execution.projectId || !pullRequest || pullRequest.state !== 'open' || checks?.state !== 'failed' ||
        checks.sha !== (pullRequest.headSha ?? execution.commitSha)) continue
    const correctionExists = Object.values(state.tasks).some((candidate) => candidate.projectId === execution.projectId &&
      candidate.ciFix?.executionId === execution.id && candidate.ciFix.sha === checks.sha && candidate.status !== 'failed')
    if (correctionExists) continue
    const names = checks.failed.map((check) => check.name).filter(Boolean)
    const detail = names.join(', ')
    out.push(request(task.assigneeId ?? execution.agentId, {
      reason: 'ci_failed', since: checks.checkedAt, action: 'start_ci_fix', taskId: task.id, executionId: execution.id, ...(detail ? { detail } : {})
    }, { type: 'ci_fix', executionId: execution.id, sha: checks.sha }, `${execution.id}:${checks.sha}`, `CI do PR #${pullRequest.number} falhou`, undefined, `ci:${execution.id}:${checks.sha}`))
  }
  const createdIndex = (id: string) => events.findIndex((event) => event.type === 'execution.created' && executionIdOfCreated(event) === id)
  for (const execution of Object.values(state.executions)) {
    if (execution.status !== 'failed' && execution.status !== 'timed_out') continue
    // Falha de teste devolvida ao Dev: a nova tentativa assume o pedido, a pessoa só vê o resultado dela.
    if (Object.values(state.executions).some((later) => later.verificationRetryOf === execution.id)) continue
    const created = createdIndex(execution.id)
    const recovered = Object.values(state.executions).some((later) => {
      if (later.agentId !== execution.agentId || later.id === execution.id || later.status !== 'succeeded') return false
      const laterIndex = createdIndex(later.id)
      const succeededIndex = events.findIndex((event) => event.type === 'execution.succeeded' && payloadOf(event).executionId === later.id)
      return laterIndex > created && succeededIndex > laterIndex
    })
    if (recovered) continue
    // Motivo que a tarefa registrou depois desta falha (ex.: a nova tentativa automática não começou) vale mais que o da execução.
    const taskFailure = state.tasks[execution.taskId]?.currentExecutionId === execution.id
      ? [...events].reverse().find((event) => event.type === 'task.failed' && payloadOf(event).taskId === execution.taskId)
      : undefined
    const laterReason = taskFailure && typeof payloadOf(taskFailure).reason === 'string' && taskFailure.occurredAt >= (execution.finishedAt ?? '') ? payloadOf(taskFailure).reason as string : undefined
    const detail = formatFailureReason(laterReason ?? execution.error)
    out.push(request(execution.agentId, { reason: execution.status, since: execution.finishedAt ?? execution.startedAt ?? '', action: 'view_error', taskId: execution.taskId, executionId: execution.id, ...(detail ? { detail } : {}) },
      { type: 'execution', executionId: execution.id }, execution.id, execution.status === 'failed' ? 'execução falhou' : 'execução expirou'))
  }
  const failedTaskIds = new Set(out.filter((item) => item.kind === 'failure' && item.taskId).map((item) => item.taskId!))
  for (const task of Object.values(state.tasks).filter((item) => item.status === 'failed' && !failedTaskIds.has(item.id))) {
    const failedEvent = [...events].reverse().find((event) => event.type === 'task.failed' && payloadOf(event).taskId === task.id)
    if (!failedEvent) continue
    const payload = payloadOf(failedEvent)
    const executionId = typeof payload.executionId === 'string' ? payload.executionId : undefined
    const agentId = (executionId ? state.executions[executionId]?.agentId : undefined) ?? task.assigneeId
    const detail = formatFailureReason(typeof payload.reason === 'string' ? payload.reason : undefined)
    const target: RequestTarget = executionId ? { type: 'execution', executionId } : { type: 'task', taskId: task.id }
    const targetId = executionId ?? task.id
    out.push(request(agentId, { reason: 'failed', since: failedEvent.occurredAt, action: 'view_error', taskId: task.id, ...(executionId ? { executionId } : {}), ...(detail ? { detail } : {}) },
      target, targetId, 'execução falhou'))
  }
  // Aprovação humana ligada: tarefa pronta na fila (dependências aprovadas) só começa no clique do humano.
  for (const task of Object.values(state.tasks).filter((item) => item.status === 'queued' && startNeedsHuman(state, item))) {
    const lastReview = [...events].reverse().find((event) => event.type === 'review.completed' && payloadOf(event).taskId === task.id)
    const returned = lastReview !== undefined && payloadOf(lastReview).approved === false
    out.push(request(task.assigneeId, { reason: 'ready_to_run', since: task.updatedAt, action: 'start_dev', taskId: task.id }, { type: 'task', taskId: task.id }, task.id, returned ? 'precisa refazer: a revisão pediu ajustes' : 'tem uma tarefa pronta para começar'))
  }
  for (const decision of Object.values(state.policyDecisions).filter((item) => !item.allowed)) {
    const text = decision.reason.toLowerCase()
    const reason: AttentionReason | undefined = /indispon|unavailable/.test(text) || LOGIN_TEXT.test(text) ? 'provider_unavailable' : /perfil|profile/.test(text) ? 'missing_profile' : undefined
    if (!reason || !decision.resourceId) continue
    const decisionIndex = events.findIndex((event) => event.type === 'policy.evaluated' && (payloadOf(event).decision as { id?: string } | undefined)?.id === decision.id)
    const later = events.slice(decisionIndex + 1)
    const runtimeChange = [...later].reverse().find((event) => event.type === 'agent.runtime.changed' && payloadOf(event).agentId === decision.resourceId)
    const agent = state.agents[decision.resourceId]
    const provider = runtimeChange ? (payloadOf(runtimeChange).provider as string | undefined) : agent?.runtime
    const project = state.projects[decision.projectId]
    const configured = provider === 'codex-cli' ? project?.runtimeProfiles?.['codex-cli'] ?? project?.runtimeProfile : project?.runtimeProfiles?.[provider as ProviderId]
    const profileSelected = later.some((event) => event.type === 'project.runtime.profile.selected' && payloadOf(event).provider === provider && Boolean(payloadOf(event).profile))
    const recovered = later.some((created, index) => {
      if (created.type !== 'execution.created') return false
      const execution = payloadOf(created).execution as { id?: string; agentId?: string } | undefined
      const executionId = execution?.id
      if (execution?.agentId !== decision.resourceId || !executionId) return false
      const started = later.findIndex((event, after) => after > index && event.type === 'execution.started' && payloadOf(event).executionId === executionId)
      const succeeded = later.findIndex((event, after) => after > started && event.type === 'execution.succeeded' && payloadOf(event).executionId === executionId)
      return started >= 0 && succeeded > started
    })
    if (profileSelected || recovered || (reason === 'missing_profile' && configured)) continue
    const target: RequestTarget = { type: 'policy_decision', decisionId: decision.id }
    if (runtimeChange) {
      if (configured) continue
      out.push(request(decision.resourceId, { reason: 'missing_profile', since: runtimeChange.occurredAt, action: 'open_settings', detail: `Sem perfil para ${provider ?? 'a ferramenta escolhida'}` },
        target, decision.id, blockLabel.missing_profile, 'missing_profile'))
      continue
    }
    const block = reason === 'missing_profile' ? 'missing_profile' : classifyUnavailable(provider, decision.reason, detection)
    out.push(request(decision.resourceId, { reason, since: decision.occurredAt, action: 'open_settings', detail: decision.reason }, target, decision.id, blockLabel[block], block))
  }
  for (const agent of Object.values(state.agents).filter((item) => item.status === 'blocked')) {
    const statusEvent = [...events].reverse().find((event) => event.type === 'agent.status.changed' && payloadOf(event).agentId === agent.id && payloadOf(event).status === 'blocked')
    const detail = statusEvent && payloadOf(statusEvent).reason
    if (typeof detail === 'string' && detail.trim()) {
      out.push(request(agent.id, { reason: 'blocked', since: statusEvent!.occurredAt, action: 'view_block', detail }, { type: 'agent_status', eventId: statusEvent!.id }, statusEvent!.id, `bloqueado: ${detail.trim()}`, 'reported'))
    }
  }
  out.push(...waitingSessionRequests(state.terminalSessions, projectId))
  return out.sort(compareRequests)
}

/** O pedido que define o estado do agente: maior prioridade, depois o mais antigo. */
export function primaryRequest(requests: OperationalRequest[]): OperationalRequest | undefined {
  return requests.reduce<OperationalRequest | undefined>((best, item) =>
    !best || requestPriority[item.reason] < requestPriority[best.reason] || (requestPriority[item.reason] === requestPriority[best.reason] && item.since < best.since) ? item : best, undefined)
}

const stateForRequest: Record<AttentionReason, OperationalState> = {
  permission: 'needs_you', gate: 'delivery_ready', integration: 'delivery_ready', ci_failed: 'needs_you', plan: 'plan_pending', failed: 'failed', timed_out: 'failed', provider_unavailable: 'blocked', missing_profile: 'blocked', blocked: 'blocked', ready_to_run: 'needs_you', session_waiting: 'needs_you'
}

const ACTIVE: ReadonlyArray<Execution['status']> = ['queued', 'starting', 'running']

function lastSignalFor(agent: Agent, state: Projection): number | undefined {
  const stamps = [agent.currentActivity?.since]
  for (const event of state.events) if (event.type === 'execution.activity' && payloadOf(event).agentId === agent.id) stamps.push(event.occurredAt)
  for (const message of Object.values(state.messages)) if (message.from === agent.id || message.to === agent.id) stamps.push(message.occurredAt)
  const times = stamps.filter((value): value is string => Boolean(value)).map((value) => Date.parse(value)).filter((value) => !Number.isNaN(value))
  return times.length ? Math.max(...times) : undefined
}

function startOf(execution: Execution, state: Projection): number {
  const stamp = execution.startedAt ?? state.events.filter((event) => (event.type === 'execution.started' && payloadOf(event).executionId === execution.id) || (event.type === 'execution.created' && executionIdOfCreated(event) === execution.id)).at(-1)?.occurredAt
  return stamp ? Date.parse(stamp) : Number.NaN
}

/** Execução rodando há mais de `NO_SIGNAL_MS` e sem sinal (atividade, mensagem) há mais que isso. */
export function isWithoutSignal(execution: Execution, agent: Agent, state: Projection, now: number): boolean {
  if (execution.status !== 'running') return false
  const started = startOf(execution, state)
  if (Number.isNaN(started) || now - started <= NO_SIGNAL_MS) return false
  const last = lastSignalFor(agent, state)
  return last === undefined || now - last > NO_SIGNAL_MS
}

const minutes = (ms: number) => Math.max(2, Math.floor(ms / 60_000))

function agentState(agent: Agent, state: Projection, requests: OperationalRequest[], now: number): Omit<OperationalAgent, 'id' | 'name' | 'runtime' | 'requestIds'> {
  const primary = primaryRequest(requests)
  if (primary) return { state: stateForRequest[primary.reason], reason: primary.label, ...(primary.taskId ? { taskId: primary.taskId } : {}), ...(primary.needsYou.executionId ? { executionId: primary.needsYou.executionId } : {}) }
  if (agent.status === 'blocked') return { state: 'blocked', reason: blockLabel.unreported }
  const active = Object.values(state.executions).filter((execution) => execution.agentId === agent.id && ACTIVE.includes(execution.status)).at(-1)
  const task = active ? state.tasks[active.taskId] : undefined
  const on = task ? `: ${task.title}` : ''
  const ids = { ...(active ? { executionId: active.id, taskId: active.taskId } : {}) }
  if (active && isWithoutSignal(active, agent, state, now)) {
    const last = lastSignalFor(agent, state) ?? startOf(active, state)
    return { state: 'no_signal', reason: `sem sinal da ferramenta há ${minutes(now - last)} min`, ...ids }
  }
  if (active?.kind === 'review' || agent.status === 'reviewing') return { state: 'reviewing', reason: `revisando${on}`, ...ids }
  if (active || agent.status === 'working') return { state: 'running', reason: active?.status === 'running' || !active ? `${stageInSentence('doing')}${on}` : `iniciando${on}`, ...ids }
  if (agent.status === 'idle' || agent.status === 'waiting') return { state: 'idle', reason: 'ocioso' }
  return { state: 'unknown', reason: `status desconhecido: ${String(agent.status)}` }
}

/** A projeção operacional do projeto: agentes, pedidos, quadro e contadores, todos do mesmo estado. */
export function projectOperational(state: Projection, options: OperationalOptions): OperationalProjection {
  const { now, projectId, providerDetection } = options
  const agents = Object.values(state.agents).filter((agent) => agent.runtime !== 'human' && (!projectId || agent.projectId === projectId))
  const known = new Set(agents.map((agent) => agent.id))
  const pausedTaskIds = new Set(Object.values(state.tasks)
    .filter((task) => !projectId || task.projectId === projectId)
    .filter((task) => pausedTaskUsageLimit(task, Object.values(state.executions), state.usageLimits, now))
    .map((task) => task.id))
  const requests = collectRequests(state, providerDetection, projectId)
    .filter((item) => !(item.taskId && pausedTaskIds.has(item.taskId)))
    .filter((item) => known.has(item.agentId) || item.kind === 'session')
  const byAgent = new Map<string, OperationalRequest[]>()
  for (const item of requests) byAgent.set(item.agentId, [...(byAgent.get(item.agentId) ?? []), item])
  const operational: OperationalAgent[] = agents.map((agent) => {
    const own = byAgent.get(agent.id) ?? []
    return { id: agent.id, name: agent.name, runtime: agent.runtime, ...agentState(agent, state, own, now), requestIds: own.map((item) => item.id) }
  })
  const tasks = Object.values(state.tasks).filter((task) => !projectId || task.projectId === projectId)
  const awaitingIntegrationTaskIds = pendingIntegrations(state).map((item) => item.task.id).filter((id) => tasks.some((task) => task.id === id))
  return {
    agents: operational,
    requests,
    board: operationalBoard(tasks, new Set(awaitingIntegrationTaskIds)),
    awaitingIntegrationTaskIds,
    counters: {
      agents: operational.length,
      running: operational.filter((agent) => agent.state === 'running').length,
      reviewing: operational.filter((agent) => agent.state === 'reviewing').length,
      awaitingYou: requests.length,
      blocked: operational.filter((agent) => agent.state === 'blocked').length
    }
  }
}

/** Texto do rodapé: "N agentes · X trabalhando · Y revisando · Z esperando você". */
export function countersText(counters: OperationalCounters): string {
  return `${counters.agents} ${counters.agents === 1 ? 'agente' : 'agentes'} · ${counters.running} ${stageInSentence('doing')} · ${counters.reviewing} ${stageInSentence('review')} · ${counters.awaitingYou} ${stageInSentence('needsYou')}`
}
