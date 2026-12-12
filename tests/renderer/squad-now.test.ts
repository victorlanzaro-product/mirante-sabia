import { describe, expect, it } from 'vitest'
import { projectOfficeScene } from '../../src/renderer/src/office-scene-model'
import { projectSquadNow } from '../../src/renderer/src/squad-now'
import { projectAttention } from '../../src/renderer/src/project-attention'
import type { Agent, DomainEvent, Execution, Task } from '../../src/shared/domain'

const projectId = 'project-calculator'
const agent = (id: string, role: Agent['role'] = 'developer'): Agent => ({ id, projectId, name: id, role, runtime: 'codex-cli', status: 'waiting' })
const task: Task = {
  id: 'task-a', projectId, title: 'Autenticação', objective: 'Implementar login', acceptanceCriteria: ['Login pronto'],
  dependencyIds: [], assigneeId: 'dev', status: 'in_progress', artifactIds: [], executionIds: ['run-a'],
  currentExecutionId: 'run-a', createdAt: '2026-09-29T10:00:00Z', updatedAt: '2026-09-29T10:01:00Z'
}
const execution: Execution = { id: 'run-a', projectId, taskId: task.id, agentId: 'dev', kind: 'implementation', provider: 'codex-cli', status: 'running', attempt: 1 }
const event = (id: string, type: DomainEvent['type'], payload: Record<string, unknown>, occurredAt: string, actorId = 'system'): DomainEvent => ({
  id, type, payload, projectId, actorId, correlationId: id, occurredAt
})

describe('Squad agora projection', () => {
  it('uses the same agent and task as the office and the latest relevant persisted activity', () => {
    const agents = [agent('maestro', 'maestro'), { ...agent('dev'), activityCount: 4, currentActivity: { kind: 'tool_started', tool: 'read', target: 'src/app.ts', since: '2026-09-29T10:03:00Z', executionId: 'run-a' } }]
    const scene = projectOfficeScene({ agents, tasks: [task], executions: [execution] })
    const rows = projectSquadNow(scene, [
      event('new-unrelated', 'project.configured', { name: 'Projeto', goal: 'Entrega' }, '2026-09-29T10:05:00Z'),
      event('started', 'execution.started', { executionId: execution.id, taskId: task.id }, '2026-09-29T10:02:00Z'),
      event('instruction', 'agent.instruction.issued', { agentId: 'dev', taskId: task.id, body: 'Revise', impactSummary: [] }, '2026-09-29T10:03:00Z')
    ], [execution], [task])
    const dev = rows.find((row) => row.agent.id === 'dev')!
    expect(dev.agent).toBe(scene.agents.find((item) => item.id === 'dev'))
    expect(dev.agent.taskId).toBe(task.id)
    expect(dev.activity).toBe('Instrução recebida')
    expect(dev.activityAt).toBe('2026-09-29T10:03:00Z')
    expect(dev).toMatchObject({ currentActivity: { tool: 'read', target: 'src/app.ts' }, activityCount: 4 })
    expect(rows.find((row) => row.agent.id === 'maestro')?.activity).toBe('Sem atividade registrada')
  })

  it('keeps taskless agents visible without borrowing another agent task or streamed output', () => {
    const scene = projectOfficeScene({ agents: [agent('reviewer', 'reviewer'), agent('dev')], tasks: [task], executions: [execution] })
    const rows = projectSquadNow(scene, [
      event('stream', 'message.sent', { from: 'reviewer', to: 'maestro', stream: 'stdout', body: 'log' }, '2026-09-29T10:06:00Z'),
      event('request', 'review.requested', { reviewerId: 'reviewer', taskId: task.id }, '2026-09-29T10:04:00Z')
    ], [execution], [task])
    expect(rows.find((row) => row.agent.id === 'reviewer')).toMatchObject({
      agent: { taskId: undefined }, activity: 'Revisão solicitada', activityAt: '2026-09-29T10:04:00Z'
    })
  })

  it('shows an attention state instead of Pronto when Precisa de você is present', () => {
    const events = [
      event('task-created', 'task.created', { task }, '2026-09-29T10:00:00Z'),
      event('approval', 'approval.requested', { approval: {
        id: 'approval-a', projectId, taskId: task.id, executionId: 'run-a', status: 'pending', requestedBy: 'maestro', requestedAt: '2026-09-29T10:04:00Z'
      }, summary: 'Aprovação pendente' }, '2026-09-29T10:04:00Z')
    ]
    const attention = projectAttention(events)
    const scene = projectOfficeScene({ agents: [agent('dev')], tasks: [task], executions: [], approvals: [], attention })
    const row = projectSquadNow(scene, events, [], [task], attention).find((item) => item.agent.id === 'dev')!

    expect(row.needsYou).toMatchObject({ reason: 'gate' })
    expect(row.agent.readableState).toBe('aguardando você')
  })
})
