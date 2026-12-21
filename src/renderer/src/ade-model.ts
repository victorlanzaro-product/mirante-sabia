import type { Agent, DomainEvent, Execution, Message, ProviderId, Task } from '../../shared/domain'
import { relativeTargetForExecution } from './activity-path'
import type { PaletteToken } from './palette'
import { attentionQueue, attentionReasonLabel, type NeedsYou } from './project-attention'
import { STAGE_NAMES, stageInSentence } from './stage-names'
import { stateMeta, type UiState } from './ui/state-meta'
import { operationalBoard, primaryRequest, type OperationalAgent, type OperationalColumnId, type OperationalProjection, type OperationalRequest } from './operational-projection'

/** Os quatro estados aprovados, mais `unknown` para status vindo de log antigo ou novo demais. */
export type AdeState = 'working' | 'needs_you' | 'blocked' | 'idle' | 'unknown'

/**
 * Estado de apresentação (`stateMeta`) de cada estado da ADE. A projeção não muda aqui: `reviewing` continua
 * caindo em `working` até o P2 separar revisão e entrega pronta.
 */
export const adeUiState: Record<AdeState, UiState> = { working: 'running', needs_you: 'needs_you', blocked: 'blocked', idle: 'idle', unknown: 'unknown' }

const adeState = (state: AdeState, token: PaletteToken) => ({ label: stateMeta[adeUiState[state]].label, token, mark: stateMeta[adeUiState[state]].glyph })

/** Um estado, uma cor e um texto: o mesmo no selo, no ponto, na cena e na legenda. Rótulo e marca vêm de `stateMeta`. */
export const adeStates: Record<AdeState, { label: string; token: PaletteToken; mark: string }> = {
  working: adeState('working', 'stateWorking'),
  needs_you: adeState('needs_you', 'stateNeedsYou'),
  blocked: adeState('blocked', 'stateBlocked'),
  idle: adeState('idle', 'stateIdle'),
  // Sem cor própria: usa a de ocioso, e o texto diz que o estado não é conhecido.
  unknown: adeState('unknown', 'stateIdle')
}

const statusToState: Record<string, AdeState> = { working: 'working', reviewing: 'working', blocked: 'blocked', idle: 'idle', waiting: 'idle' }

export function adeStateFor(status: string, needsYou?: NeedsYou): AdeState {
  if (needsYou) return needsYou.reason === 'blocked' ? 'blocked' : 'needs_you'
  return statusToState[status] ?? 'unknown'
}

export interface AdeAgentRow {
  id: string; name: string; runtime: Agent['runtime']; state: AdeState; needsYou?: NeedsYou; reason?: string
  /** Só quando a projeção operacional é passada: estado de nove valores e motivo honesto. */
  operational?: OperationalAgent
  /** Só quando a projeção operacional é passada: todos os pedidos do agente, na ordem da fila. */
  requests?: OperationalRequest[]
}

/**
 * Agentes do projeto ativo para a coluna esquerda. Quem precisa de você vem primeiro,
 * na ordem da fila do G1 (`attentionQueue`); o resto mantém a ordem do Event Log.
 * O operador humano não é agente e não entra.
 *
 * Com `projection` (P2), o pedido principal de cada agente vem da projeção operacional e
 * a linha carrega `operational` e `requests` (todos os pedidos dele). `state` segue o
 * vocabulário de quatro estados até a UI passar a ler `operational.state` com `stateMeta`.
 */
export function adeAgentRows(agents: Agent[], attention: Record<string, NeedsYou>, projectId?: string, projection?: OperationalProjection): AdeAgentRow[] {
  const operationalById = new Map(projection?.agents.map((agent) => [agent.id, agent]))
  const requestById = new Map(projection?.requests.map((item) => [item.id, item]))
  const requestsOf = (id: string) => (operationalById.get(id)?.requestIds ?? []).map((key) => requestById.get(key)).filter((item): item is OperationalRequest => Boolean(item))
  const effective: Record<string, NeedsYou> = projection
    ? Object.fromEntries(projection.agents.flatMap((agent) => { const primary = primaryRequest(requestsOf(agent.id)); return primary ? [[agent.id, primary.needsYou]] : [] }))
    : attention
  const eligible = agents.filter((agent) => agent.runtime !== 'human' && (!projectId || agent.projectId === projectId))
  const byId = new Map(eligible.map((agent) => [agent.id, agent]))
  const queued = attentionQueue(effective).map((item) => byId.get(item.agentId)).filter((agent): agent is Agent => Boolean(agent))
  const queuedIds = new Set(queued.map((agent) => agent.id))
  const rows = [...queued, ...eligible.filter((agent) => !queuedIds.has(agent.id))].map((agent) => {
    const needsYou = effective[agent.id]
    const operational = operationalById.get(agent.id)
    return {
      id: agent.id, name: agent.name, runtime: agent.runtime, state: adeStateFor(agent.status, needsYou),
      ...(needsYou ? { needsYou, reason: needsYou.detail ?? attentionReasonLabel(needsYou.reason) } : {}),
      ...(operational ? { operational, requests: requestsOf(agent.id) } : {})
    }
  })
  const sessionRows = (projection?.requests ?? []).filter((item) => item.kind === 'session').flatMap((item): AdeAgentRow[] => {
    if (item.target.type !== 'session') return []
    const name = item.target.agent === 'claude-code' ? 'Claude Code' : item.target.agent === 'codex-cli' ? 'Codex' : item.target.agent === 'cursor-agent' ? 'Cursor CLI' : 'Sessão do terminal'
    return [{ id: item.agentId, name, runtime: item.target.agent ?? 'openai-compatible', state: 'needs_you', needsYou: item.needsYou, reason: item.label, requests: [item] }]
  })
  return [...rows, ...sessionRows]
}

export interface AdeSessionItem { id: string; at: string; text: string }
export interface AdeSession { agent: AdeAgentRow; activity: AdeSessionItem[]; messages: AdeSessionItem[] }

const toolLabel: Record<string, string> = { shell: 'Comando', edit: 'Edição', read: 'Leitura', search: 'Busca', web: 'Web', other: 'Ferramenta' }

/** Sessão do agente selecionado: só eventos dele. Trocar de A para B não carrega nada de A. */
export function adeSession(row: AdeAgentRow | undefined, events: DomainEvent[], messages: Message[], limit = 12, executions: Execution[] = []): AdeSession | undefined {
  if (!row) return undefined
  const executionById = new Map(executions.map((item) => [item.id, item]))
  const activity = events
    .filter((event) => event.type === 'execution.activity' && (event.payload as { agentId?: string }).agentId === row.id)
    .slice(-limit)
    .map((event) => {
      const payload = event.payload as { executionId?: string; kind?: string; tool?: string; target?: string }
      const verb = payload.kind === 'tool_finished' ? 'terminou' : payload.kind === 'tool_started' ? 'começou' : payload.kind === 'thinking' ? 'pensando' : 'mensagem'
      const target = payload.target ? relativeTargetForExecution(payload.target, payload.executionId ? executionById.get(payload.executionId) : undefined) : ''
      return { id: event.id, at: event.occurredAt, text: `${toolLabel[payload.tool ?? 'other'] ?? 'Ferramenta'} ${verb}: ${target}`.trim() }
    })
  const agentMessages = messages
    .filter((message) => message.from === row.id || message.to === row.id)
    .slice(-limit)
    .map((message) => ({ id: message.id, at: message.occurredAt, text: `${message.from === row.id ? 'Enviou' : 'Recebeu'}: ${message.body}` }))
  return { agent: row, activity, messages: agentMessages }
}

export type BoardColumnId = 'ideas' | 'doing' | 'review' | 'done'
/**
 * Quadro legado de quatro colunas (a cena e a ADE desenham quatro). Deriva de
 * `operationalBoard`, que separa "Esperando você" (`awaiting_human`); aqui ela volta a
 * dobrar dentro de "Revisando" até a UI passar a ler o quadro operacional.
 */
export const boardColumns: Array<{ id: BoardColumnId; title: string; statuses: Task['status'][] }> = [
  { id: 'ideas', title: STAGE_NAMES.queue, statuses: ['draft', 'queued'] },
  { id: 'doing', title: STAGE_NAMES.doing, statuses: ['in_progress', 'failed'] },
  { id: 'review', title: STAGE_NAMES.review, statuses: ['in_review', 'awaiting_human'] },
  { id: 'done', title: STAGE_NAMES.done, statuses: ['completed'] }
]

const foldedInto: Record<OperationalColumnId, BoardColumnId> = { ideas: 'ideas', doing: 'doing', review: 'review', awaiting: 'review', done: 'done' }

export const taskStatusText: Record<Task['status'], string> = {
  draft: 'rascunho', queued: stageInSentence('queue'), in_progress: stageInSentence('doing'), failed: 'falhou', in_review: stageInSentence('review'), awaiting_human: stageInSentence('needsYou'), completed: stageInSentence('done')
}

/** `awaitingIntegration`: aprovada em worktree Git, falta integrar; o status gravado continua `completed`. */
export const taskStatusLabel = (status: Task['status'], awaitingIntegration = false): string =>
  status === 'completed' && awaitingIntegration ? 'Aprovada · falta integrar' : taskStatusText[status]

export function boardFor(tasks: Task[]): Array<{ id: BoardColumnId; title: string; tasks: Task[] }> {
  const columnOf = new Map<string, BoardColumnId>()
  for (const column of operationalBoard(tasks)) for (const task of column.tasks) columnOf.set(task.id, foldedInto[column.id])
  return boardColumns.map((column) => ({ id: column.id, title: column.title, tasks: tasks.filter((task) => columnOf.get(task.id) === column.id) }))
}

/**
 * Sinais que cada provider envia hoje, lidos no código dos adapters.
 * A barra "Uso" só mostra o que está aqui como `true`; o resto aparece como "sem dado".
 */
export const providerSignals: Record<'codex-cli' | 'claude-code' | 'cursor-agent', { messages: boolean; tools: boolean; state: boolean; model: boolean; tokens: boolean; cost: boolean; diff: boolean }> = {
  'codex-cli': { messages: true, tools: true, state: true, model: false, tokens: true, cost: false, diff: false },
  'claude-code': { messages: true, tools: true, state: true, model: false, tokens: true, cost: true, diff: false },
  'cursor-agent': { messages: true, tools: true, state: true, model: false, tokens: true, cost: false, diff: false }
}

export const NO_DATA = 'sem dado'
export interface UsageRow { provider: 'codex-cli' | 'claude-code' | 'cursor-agent'; label: string; inputTokens: string; outputTokens: string; cost: string }
const providerLabel = { 'codex-cli': 'Codex', 'claude-code': 'Claude', 'cursor-agent': 'Cursor' } as const

function sum(values: Array<number | undefined>): number | undefined {
  const present = values.filter((value): value is number => typeof value === 'number')
  return present.length ? present.reduce((total, value) => total + value, 0) : undefined
}

export function usageRows(executions: Execution[]): UsageRow[] {
  return (Object.keys(providerSignals) as Array<'codex-cli' | 'claude-code' | 'cursor-agent'>).map((provider) => {
    const signals = providerSignals[provider]
    const usage = executions.filter((execution) => execution.provider === (provider as ProviderId)).map((execution) => execution.usage)
    const input = signals.tokens ? sum(usage.map((item) => item?.inputTokens)) : undefined
    const output = signals.tokens ? sum(usage.map((item) => item?.outputTokens)) : undefined
    const cost = signals.cost ? sum(usage.map((item) => item?.estimatedCostUsd)) : undefined
    return {
      provider, label: providerLabel[provider],
      inputTokens: input === undefined ? NO_DATA : `${input.toLocaleString('pt-BR')} tokens`,
      outputTokens: output === undefined ? NO_DATA : `${output.toLocaleString('pt-BR')} tokens`,
      cost: cost === undefined ? NO_DATA : `US$ ${cost.toFixed(2)}`
    }
  })
}
