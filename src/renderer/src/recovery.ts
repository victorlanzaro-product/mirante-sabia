import { createElement } from 'react'
import type { DomainEvent, Evidence, Execution, Task } from '../../shared/domain'
import { formatFailureReason } from './failure-message'

export interface RecoverySummary {
  execution?: Execution
  title: string
  reason: string
  refusalReason?: string
  detail: string
  preserved: string[]
  actionLabel: string
  canResume: boolean
}

export function getRecoverySummary(
  task: Task,
  executions: Execution[],
  evidence: Evidence[],
  hasWorkspace: boolean,
  events: DomainEvent[] = [],
  refusalReason?: string,
): RecoverySummary | undefined {
  if (task.status !== 'failed') return undefined
  const taskExecutions = executions.filter((item) => item.taskId === task.id)
  const executionOrder = new Map(task.executionIds.map((id, index) => [id, index]))
  const execution = [...taskExecutions]
    .sort((a, b) => {
      const orderA = executionOrder.get(a.id)
      const orderB = executionOrder.get(b.id)
      if (orderA !== undefined && orderB !== undefined && orderA !== orderB) return orderB - orderA
      return (b.finishedAt ?? b.startedAt ?? '').localeCompare(a.finishedAt ?? a.startedAt ?? '')
    })
    .at(0)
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
  const canResume = Boolean(!refusalReason && execution?.kind === 'implementation' && execution?.providerThreadId)
  return {
    execution,
    title: execution?.status === 'timed_out' ? 'A execução excedeu o tempo' : execution?.status === 'cancelled' ? 'A execução foi cancelada' : 'A missão precisa de atenção',
    reason,
    ...(refusalReason ? { refusalReason } : {}),
    detail: hasWorkspace ? 'Você pode ajustar o contexto e tentar novamente. O próximo Dev receberá a memória e os handoffs anteriores.' : 'Selecione um workspace antes de tentar novamente.',
    preserved,
    actionLabel: !hasWorkspace ? 'Escolher workspace' : refusalReason ? 'Iniciar nova tentativa' : canResume ? 'Retomar sessão' : 'Tentar missão novamente',
    canResume
  }
}

export interface RecoveryPanelProps {
  taskTitle?: string
  recovery: RecoverySummary
  busy: boolean
  hasWorkspace: boolean
  consultationsRunning: boolean
  onOpenNewTask: () => void
  onResume: () => void
  onStartNewAttempt: () => void
  onChooseWorkspace: () => void
}

export function RecoveryPanel({
  taskTitle, recovery, busy, hasWorkspace, consultationsRunning,
  onOpenNewTask, onResume, onStartNewAttempt, onChooseWorkspace
}: RecoveryPanelProps) {
  return createElement('section', { className: 'recovery-center panel', 'aria-label': 'Retomada operacional' },
    createElement('div', { className: 'recovery-signal' },
      createElement('span', null, 'Retomada operacional'),
      createElement('strong', null, recovery.title),
      createElement('small', null, taskTitle)
    ),
    createElement('div', { className: 'recovery-explanation' },
      createElement('p', null, recovery.reason),
      recovery.refusalReason ? createElement('p', { role: 'alert' }, recovery.refusalReason) : null,
      createElement('small', null, recovery.detail),
      createElement('ul', null, recovery.preserved.map((item) => createElement('li', { key: item }, item)))
    ),
    createElement('div', { className: 'recovery-actions' },
      createElement('button', { disabled: busy, onClick: onOpenNewTask }, 'Abrir nova missão'),
      createElement('button', {
        className: 'is-primary',
        disabled: busy || consultationsRunning,
        onClick: () => (hasWorkspace ? (recovery.canResume ? onResume() : onStartNewAttempt()) : onChooseWorkspace())
      }, recovery.actionLabel)
    )
  )
}
