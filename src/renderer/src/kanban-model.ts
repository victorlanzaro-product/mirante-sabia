import type { Agent, Approval, Execution, Task, UsageLimitPause } from '../../shared/domain'
import { taskStatusLabel } from './ade-model'
import { STAGE_NAMES, stageInSentence } from './stage-names'
import { pausedTaskUsageLimit } from './usage-limit-model'

export type KanbanColumnId = 'backlog' | 'developing' | 'reviewing' | 'needs_you' | 'done'
export type KanbanQuickFilter = 'all' | 'needs_you' | 'active' | 'blocked'

export interface KanbanColumnMeta {
  id: KanbanColumnId
  title: string
  tone: 'idle' | 'running' | 'review' | 'needs-you' | 'done'
}

export const KANBAN_COLUMNS: readonly KanbanColumnMeta[] = [
  { id: 'backlog', title: STAGE_NAMES.queue, tone: 'idle' },
  { id: 'developing', title: STAGE_NAMES.doing, tone: 'running' },
  { id: 'reviewing', title: STAGE_NAMES.review, tone: 'review' },
  { id: 'needs_you', title: STAGE_NAMES.needsYou, tone: 'needs-you' },
  { id: 'done', title: STAGE_NAMES.done, tone: 'done' }
]

export type KanbanCardActionKind = 'start' | 'open_session' | 'review' | 'retry'

export interface KanbanCard {
  task: Task
  column: KanbanColumnId
  statusLabel: string
  agentId: string
  agentName: string
  agentRole?: Agent['role']
  agentSprite?: string
  /** O que o agente está fazendo agora (ou motivo da parada/espera). */
  liveActivity?: string
  /** Trecho final de `liveActivity` que é comando ou caminho: só ele vai em fonte de código. */
  activityCode?: string
  isRunning: boolean
  isBlockedByDeps: boolean
  pendingDependencies: number
  awaitingIntegration: boolean
  hasPendingApproval: boolean
  actionKind: KanbanCardActionKind
  actionLabel: string
  paused?: { toolName: string; until?: string }
}

export interface KanbanFilterState {
  quick: KanbanQuickFilter
  agentId: string
  query: string
}

const TOOL_VERB: Record<NonNullable<Agent['currentActivity']>['tool'], string> = {
  edit: 'Editando',
  read: 'Lendo',
  search: 'Buscando',
  shell: 'Executando',
  web: 'Consultando',
  other: 'Trabalhando em'
}

export function formatAgentLiveActivity(agent?: Agent): string | undefined {
  const activity = agent?.currentActivity
  if (!activity) return undefined
  if (activity.kind === 'thinking') return 'Analisando o próximo passo…'
  if (activity.kind === 'message') return activity.target || 'Escrevendo resposta…'
  const verb = TOOL_VERB[activity.tool] ?? 'Trabalhando em'
  const target = activity.command || activity.target
  return target ? `${verb} ${target}` : `${verb}…`
}

function agentActivityCode(agent?: Agent): string | undefined {
  const activity = agent?.currentActivity
  if (!activity || activity.kind === 'thinking' || activity.kind === 'message') return undefined
  return activity.command || activity.target || undefined
}

/** O que o cartão inteiro faz ao ser clicado. Na fila ele só fica escolhido, e aí mostra `Começar`. */
export function kanbanCardOpen(card: KanbanCard): { kind: 'select' | 'session' | 'review'; label: string } {
  if (card.column === 'backlog') return { kind: 'select', label: 'Escolher tarefa' }
  if (card.actionKind === 'review') return { kind: 'review', label: card.column === 'done' ? 'Ver entrega' : 'Abrir revisão' }
  return { kind: 'session', label: 'Abrir sessão' }
}

/** O único botão do cartão: sempre em quem espera a pessoa; na fila, só no cartão escolhido ou em foco. */
export function kanbanCardAction(card: KanbanCard, active: boolean): string | undefined {
  if (card.paused) return undefined
  return card.column === 'needs_you' || (card.column === 'backlog' && active) ? card.actionLabel : undefined
}

/** O estado só aparece quando diz algo além do nome da coluna. */
export function kanbanCardStatus(card: KanbanCard): string | undefined {
  const title = KANBAN_COLUMNS.find((column) => column.id === card.column)!.title
  return card.statusLabel.toLocaleLowerCase('pt-BR') === title.toLocaleLowerCase('pt-BR') ? undefined : card.statusLabel
}

export function kanbanColumnForTask(task: Task, awaitingIntegration: boolean): KanbanColumnId {
  if (task.status === 'completed') return awaitingIntegration ? 'needs_you' : 'done'
  if (task.status === 'awaiting_human' || task.status === 'failed') return 'needs_you'
  if (task.status === 'in_review') return 'reviewing'
  if (task.status === 'in_progress') return 'developing'
  return 'backlog'
}

export function buildKanbanCards(input: {
  tasks: readonly Task[]
  agents: readonly Agent[]
  executions: readonly Execution[]
  approvals: readonly Approval[]
  awaitingIntegrationTaskIds: readonly string[]
  usageLimits?: Partial<Record<Agent['runtime'], UsageLimitPause>>
  now?: number
  spritesByAgentId?: ReadonlyMap<string, string>
}): KanbanCard[] {
  const agentsById = new Map(input.agents.map((agent) => [agent.id, agent]))
  const tasksById = new Map(input.tasks.map((task) => [task.id, task]))
  const executionsById = new Map(input.executions.map((execution) => [execution.id, execution]))
  const awaitingSet = new Set(input.awaitingIntegrationTaskIds)
  const now = input.now ?? Date.now()

  return input.tasks.map((task) => {
    const awaitingIntegration = awaitingSet.has(task.id)
    const paused = pausedTaskUsageLimit(task, input.executions, input.usageLimits ?? {}, now)
    const column = kanbanColumnForTask(task, awaitingIntegration)
    // Ordem de criação registrada na tarefa; consulta e planejamento não mudam dono, andamento nem motivo da falha.
    const taskExecutions = task.executionIds
      .map((id) => executionsById.get(id))
      .filter((execution): execution is Execution => execution !== undefined && execution.kind !== 'consultation' && execution.kind !== 'planning')
    const activeExec = taskExecutions.find((execution) => ['queued', 'starting', 'running'].includes(execution.status))
    const latestExec = taskExecutions.at(-1)
    const ownerId = activeExec?.agentId ?? task.assigneeId
    const agent = agentsById.get(ownerId)
    const pendingDependencies = task.dependencyIds.filter((depId) => tasksById.get(depId)?.status !== 'completed').length
    const isBlockedByDeps = pendingDependencies > 0 && (task.status === 'queued' || task.status === 'draft')
    const hasPendingApproval = input.approvals.some((approval) => approval.taskId === task.id && approval.status === 'pending')

    let liveActivity = activeExec ? formatAgentLiveActivity(agent) : undefined
    const activityCode = activeExec ? agentActivityCode(agent) : undefined
    if (!liveActivity) {
      if (task.status === 'failed' && latestExec?.error) liveActivity = latestExec.error
      else if (awaitingIntegration) liveActivity = 'Aprovada · pronta para integrar na branch local'
      else if (hasPendingApproval) liveActivity = `Entrega pronta, ${stageInSentence('needsYou')}`
      else if (isBlockedByDeps) liveActivity = `Aguardando ${pendingDependencies} dependência(s)`
    }

    let actionKind: KanbanCardActionKind = 'open_session'
    let actionLabel = 'Abrir sessão'
    if (column === 'backlog') {
      actionKind = 'start'
      actionLabel = 'Começar'
    } else if (column === 'needs_you') {
      if (task.status === 'failed') {
        actionKind = 'retry'
        actionLabel = 'Tentar de novo'
      } else {
        actionKind = 'review'
        actionLabel = awaitingIntegration ? 'Integrar' : 'Revisar'
      }
    } else if (column === 'done') {
      actionKind = 'review'
      actionLabel = 'Ver entrega'
    }

    return {
      task,
      column,
      statusLabel: paused ? `Pausada · ${paused.toolName}` : taskStatusLabel(task.status, awaitingIntegration),
      agentId: ownerId,
      agentName: agent?.name ?? ownerId,
      agentRole: agent?.role,
      agentSprite: input.spritesByAgentId?.get(ownerId),
      liveActivity,
      ...(activityCode ? { activityCode } : {}),
      isRunning: Boolean(activeExec),
      isBlockedByDeps,
      pendingDependencies,
      awaitingIntegration,
      hasPendingApproval,
      actionKind,
      actionLabel,
      ...(paused ? { paused } : {})
    }
  })
}

/** Tarefas que `Começar todas` envia: na fila e sem dependência pendente. Falhas são retomadas card a card. */
export function dispatchableTasks(cards: readonly KanbanCard[]): Task[] {
  return cards.filter((card) => card.task.status === 'queued' && !card.isBlockedByDeps && !card.paused).map((card) => card.task)
}

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim()

export function filterKanbanCards(cards: readonly KanbanCard[], filter: KanbanFilterState): KanbanCard[] {
  const needle = normalize(filter.query)
  return cards.filter((card) => {
    if (filter.agentId && card.agentId !== filter.agentId) return false
    if (filter.quick === 'needs_you' && card.column !== 'needs_you') return false
    if (filter.quick === 'active' && card.column !== 'developing' && card.column !== 'reviewing') return false
    if (filter.quick === 'blocked' && !card.isBlockedByDeps && card.task.status !== 'failed') return false
    if (needle) {
      const hay = normalize([card.task.title, card.task.objective, card.agentName, card.liveActivity ?? ''].join(' '))
      if (!hay.includes(needle)) return false
    }
    return true
  })
}
