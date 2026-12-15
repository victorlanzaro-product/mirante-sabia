import type { Approval, Context, Execution, Message, PolicyConfig, Task } from '../../shared/domain'

export type OperationsLane = 'backlog' | 'active' | 'gate' | 'attention' | 'done'
export interface OperationsTask { task: Task; lane: OperationsLane; activeExecutions: number; contextCount: number; handoffCount: number; pendingGate: boolean }
export interface OperationsProjection {
  tasks: OperationsTask[]
  lanes: Record<OperationsLane, OperationsTask[]>
  activeExecutions: number
  maxConcurrentExecutions: number
  pendingGates: number
  contextCount: number
  handoffCount: number
  outputBytes: number
  outputLines: number
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
  /** Algum provider informou tokens de entrada ou saída; sem isso o total 0 seria inventado. */
  tokensKnown: boolean
  estimatedCostUsd: number
  costKnown: boolean
  breakerOpen: boolean
}

const laneFor = (task: Task, awaitingIntegration: boolean): OperationsLane => task.status === 'completed' ? (awaitingIntegration ? 'gate' : 'done')
  : task.status === 'failed' ? 'attention'
    : task.status === 'awaiting_human' ? 'gate'
      : task.status === 'in_progress' || task.status === 'in_review' ? 'active'
        : 'backlog'

export function projectOperations(tasks: Task[], executions: Execution[], approvals: Approval[], contexts: Context[], messages: Message[], policy?: PolicyConfig, awaitingIntegration: ReadonlySet<string> = new Set()): OperationsProjection {
  const activeStatuses = new Set(['queued', 'starting', 'running'])
  const operationalTasks = tasks.map((task): OperationsTask => ({
    task, lane: laneFor(task, awaitingIntegration.has(task.id)),
    activeExecutions: executions.filter((execution) => execution.taskId === task.id && activeStatuses.has(execution.status)).length,
    contextCount: contexts.filter((context) => context.taskId === task.id).length,
    handoffCount: messages.filter((message) => message.taskId === task.id && ['request', 'query', 'propose', 'done'].includes(message.act)).length,
    pendingGate: approvals.some((approval) => approval.taskId === task.id && approval.status === 'pending')
  }))
  const lanes = Object.fromEntries((['backlog', 'active', 'gate', 'attention', 'done'] as OperationsLane[]).map((lane) => [lane, operationalTasks.filter((item) => item.lane === lane)])) as Record<OperationsLane, OperationsTask[]>
  const limit = policy?.limits?.consecutiveFailureLimit ?? 3
  const terminalImplementations = executions.filter((execution) => execution.kind === 'implementation' && ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(execution.status)).sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
  const last = terminalImplementations.slice(0, limit)
  const costs = executions.map((execution) => execution.usage?.estimatedCostUsd).filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
  return {
    tasks: operationalTasks, lanes,
    activeExecutions: executions.filter((execution) => activeStatuses.has(execution.status)).length,
    maxConcurrentExecutions: policy?.limits?.maxConcurrentExecutions ?? 4,
    pendingGates: approvals.filter((approval) => approval.status === 'pending').length,
    contextCount: contexts.length,
    handoffCount: messages.filter((message) => ['request', 'query', 'propose', 'done'].includes(message.act)).length,
    outputBytes: executions.reduce((sum, execution) => sum + (execution.usage?.outputBytes ?? 0), 0),
    outputLines: executions.reduce((sum, execution) => sum + (execution.usage?.outputLines ?? 0), 0),
    inputTokens: executions.reduce((sum, execution) => sum + (execution.usage?.inputTokens ?? 0), 0),
    cachedInputTokens: executions.reduce((sum, execution) => sum + (execution.usage?.cachedInputTokens ?? 0), 0),
    outputTokens: executions.reduce((sum, execution) => sum + (execution.usage?.outputTokens ?? 0), 0),
    tokensKnown: executions.some((execution) => execution.usage?.inputTokens !== undefined || execution.usage?.outputTokens !== undefined),
    estimatedCostUsd: costs.reduce((sum, value) => sum + value, 0),
    costKnown: costs.length > 0,
    breakerOpen: last.length === limit && last.every((execution) => execution.status !== 'succeeded')
  }
}
