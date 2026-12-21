import type { AgentConversationMode } from './app-preferences'
import type { Execution, Task } from '../../shared/domain'

export type AgentConversationTab = 'chat' | 'terminal'
const ACTIVE_EXECUTION_STATUSES = new Set<Execution['status']>(['queued', 'starting', 'running'])

type TaskTarget = Pick<Task, 'id' | 'assigneeId' | 'status'>
type ExecutionTarget = Pick<Execution, 'agentId' | 'taskId' | 'status'>

export function conversationTabForSelection(mode: AgentConversationMode, isMirante: boolean): AgentConversationTab {
  return isMirante ? 'chat' : mode
}

export function warnsBeforeSending(isMirante: boolean, agentWorking: boolean): boolean {
  // A pessoa pode abrir Chat manualmente mesmo quando Terminal é o padrão.
  return !isMirante && agentWorking
}

export function isTaskExecutionActive(agentId: string, taskId: string, executions: readonly ExecutionTarget[]): boolean {
  return executions.some((execution) => execution.agentId === agentId && execution.taskId === taskId && ACTIVE_EXECUTION_STATUSES.has(execution.status))
}

export function taskForAgentSelection(
  agentId: string,
  needsYouTaskId: string | undefined,
  tasks: readonly TaskTarget[],
  executions: readonly ExecutionTarget[]
): string {
  if (needsYouTaskId && tasks.some((task) => task.id === needsYouTaskId)) return needsYouTaskId
  const active = [...executions].reverse().find((execution) => execution.agentId === agentId && ACTIVE_EXECUTION_STATUSES.has(execution.status) && tasks.some((task) => task.id === execution.taskId))
  if (active) return active.taskId
  return tasks.find((task) => task.assigneeId === agentId && task.status !== 'completed')?.id ?? ''
}
