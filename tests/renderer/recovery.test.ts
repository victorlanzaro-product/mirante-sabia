import { describe, expect, it } from 'vitest'
import { getRecoverySummary } from '../../src/renderer/src/recovery'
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
})
