import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { getRecoverySummary, RecoveryPanel } from '../../src/renderer/src/recovery'
import type { Evidence, Execution, Task } from '../../src/shared/domain'

const task: Task = {
  id: 'task-1', projectId: 'project-calculator', title: 'Entrega', objective: 'Entregar', acceptanceCriteria: ['Passa'], dependencyIds: [], assigneeId: 'dev',
  status: 'failed', artifactIds: [], executionIds: ['run-1'], createdAt: '2026-08-27T10:00:00Z', updatedAt: '2026-08-27T10:01:00Z'
}
const execution: Execution = {
  id: 'run-1', projectId: task.projectId, taskId: task.id, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'failed', attempt: 2,
  error: 'Codex saiu com código 1', isolation: 'git_worktree', finishedAt: '2026-08-27T10:01:00Z'
}
const evidence: Evidence = { id: 'ev-1', projectId: task.projectId, taskId: task.id, executionId: execution.id, kind: 'log', label: 'Log', createdAt: '2026-08-27T10:01:00Z' }

describe('operational recovery summary', () => {
  it('explains the latest failure and what was preserved', () => {
    const recovery = getRecoverySummary(task, [execution], [evidence], true)!
    expect(recovery.reason).toBe('Codex saiu com código 1')
    expect(recovery.actionLabel).toBe('Tentar missão novamente')
    expect(recovery.canResume).toBe(false)
    expect(recovery.preserved).toContain('Worktree isolado preservado para rework')
    expect(recovery.preserved).toContain('1 evidência preservada')
    expect(recovery.preserved).toContain('Tentativa 2 registrada para auditoria')
  })

  it('offers provider resume when the failed execution has a session identity', () => {
    const recovery = getRecoverySummary(task, [{ ...execution, providerThreadId: 'thread-123' }], [], true)!
    expect(recovery.actionLabel).toBe('Retomar sessão')
    expect(recovery.canResume).toBe(true)
  })

  it('directs the operator to select a workspace when none is configured', () => {
    const recovery = getRecoverySummary(task, [execution], [], false)!
    expect(recovery.actionLabel).toBe('Escolher workspace')
    expect(recovery.detail).toContain('Selecione um workspace')
  })

  it('does not show recovery for a healthy task', () => {
    expect(getRecoverySummary({ ...task, status: 'queued' }, [execution], [], true)).toBeUndefined()
  })

  it('offers an explicit new attempt on the same task and shows the refusal reason after resume() is refused', () => {
    const refusedReason = 'Não é possível retomar a tarefa parada porque o worktree da execução anterior não existe mais. Inicie uma nova tentativa.'
    const recovery = getRecoverySummary(
      task,
      [{ ...execution, status: 'cancelled', providerThreadId: 'thread-123' }],
      [],
      true,
      [],
      refusedReason,
    )!
    expect(recovery.canResume).toBe(false)
    expect(recovery.refusalReason).toBe(refusedReason)
    expect(recovery.actionLabel).toBe('Iniciar nova tentativa')

    const html = renderToStaticMarkup(createElement(RecoveryPanel, {
      taskTitle: task.title,
      recovery,
      busy: false,
      hasWorkspace: true,
      consultationsRunning: false,
      onOpenNewTask: vi.fn(),
      onResume: vi.fn(),
      onStartNewAttempt: vi.fn(),
      onChooseWorkspace: vi.fn(),
    }))
    expect(html).toContain(refusedReason)
    expect(html).toContain('Iniciar nova tentativa')
    expect(html).not.toContain('Retomar sessão')
  })

  it('does not offer resume when the latest stopped execution is a review', () => {
    const reviewExec: Execution = {
      ...execution,
      id: 'run-review',
      kind: 'review',
      status: 'cancelled',
      providerThreadId: 'thread-rev',
      startedAt: undefined,
      finishedAt: undefined,
    }
    const recovery = getRecoverySummary(
      { ...task, executionIds: [execution.id, reviewExec.id] },
      [{ ...execution, status: 'succeeded', providerThreadId: 'thread-dev' }, reviewExec],
      [],
      true,
    )!
    expect(recovery.canResume).toBe(false)
    expect(recovery.actionLabel).toBe('Tentar missão novamente')
  })
})
