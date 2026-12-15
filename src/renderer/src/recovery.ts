import type { DomainEvent, Evidence, Execution, Task } from '../../shared/domain'
import { formatFailureReason } from './failure-message'

export interface RecoverySummary {
  execution?: Execution
  title: string
  reason: string
  detail: string
  preserved: string[]
  actionLabel: string
  canResume: boolean
}

export function getRecoverySummary(task: Task, executions: Execution[], evidence: Evidence[], hasWorkspace: boolean, events: DomainEvent[] = []): RecoverySummary | undefined {
  if (task.status !== 'failed') return undefined
  const taskExecutions = executions.filter((item) => item.taskId === task.id)
  const execution = [...taskExecutions].sort((a, b) => (b.finishedAt ?? b.startedAt ?? '').localeCompare(a.finishedAt ?? a.startedAt ?? '')).at(0)
  const executionEvidence = execution ? evidence.filter((item) => item.executionId === execution.id) : []
  const failedEvent = [...events].reverse().find((event) => event.type === 'task.failed' && (event.payload as { taskId?: string }).taskId === task.id)
  const eventReason = typeof (failedEvent?.payload as { reason?: unknown } | undefined)?.reason === 'string' ? (failedEvent!.payload as { reason: string }).reason : undefined
  const reason = formatFailureReason(execution?.error) ?? formatFailureReason(eventReason) ?? 'A execução foi encerrada antes de concluir a missão.'
  const attempt = execution?.attempt ?? (taskExecutions.length || 1)
  const preserved = [
    execution?.isolation === 'git_worktree' ? 'Worktree isolado preservado para rework' : hasWorkspace ? 'Workspace selecionado continua disponível' : undefined,
    executionEvidence.length ? `${executionEvidence.length} evidência${executionEvidence.length === 1 ? '' : 's'} preservada${executionEvidence.length === 1 ? '' : 's'}` : 'Histórico e contexto preservados no Event Log',
    `Tentativa ${attempt} registrada para auditoria`
  ].filter((item): item is string => Boolean(item))
  return {
    execution,
    title: execution?.status === 'timed_out' ? 'A execução excedeu o tempo' : execution?.status === 'cancelled' ? 'A execução foi cancelada' : 'A missão precisa de atenção',
    reason,
    detail: hasWorkspace ? 'Você pode ajustar o contexto e tentar novamente. O próximo Dev receberá a memória e os handoffs anteriores.' : 'Selecione um workspace antes de tentar novamente.',
    preserved,
    actionLabel: hasWorkspace ? (Boolean(execution?.providerThreadId) ? 'Retomar sessão' : 'Tentar missão novamente') : 'Escolher workspace',
    canResume: Boolean(execution?.providerThreadId)
  }
}
