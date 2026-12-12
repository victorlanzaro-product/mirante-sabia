import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import type { Agent, DomainEvent, Execution, Task } from '../../src/shared/domain'
import { projectOfficeScene } from '../../src/renderer/src/office-scene-model'

const agent: Agent = { id: 'a', projectId: 'p', name: 'Agente fixture', role: 'developer', runtime: 'codex-cli', status: 'working' }
const task: Task = { id: 't', projectId: 'p', title: 'Fixture', objective: 'Fixture', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'a', status: 'in_progress', artifactIds: [], executionIds: ['r'], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }
const run: Execution = { id: 'r', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'running', attempt: 1, startedAt: '2026-01-01T00:00:00Z' }
const event = (id: string, type: DomainEvent['type'], payload: unknown, occurredAt: string): DomainEvent => ({ id, type, projectId: 'p', actorId: 'a', correlationId: 'c', payload: payload as Record<string, unknown>, occurredAt })

describe('readable office attention states', () => {
  it('labels an execution unknown only after two minutes without activity or messages', () => {
    const scene = projectOfficeScene({ agents: [agent], tasks: [task], executions: [run], now: '2026-01-01T00:02:01Z' })
    expect(scene.agents[0].readableState).toBe('desconhecido')
    expect(scene.agents[0].stateSince).toBe('2026-01-01T00:00:00Z')
  })

  it('treats activity inside two minutes as a live provider signal', () => {
    const scene = projectOfficeScene({ agents: [{ ...agent, currentActivity: { kind: 'thinking', tool: 'other', target: 'análise', since: '2026-01-01T00:01:30Z', executionId: 'r' } }], tasks: [task], executions: [run], now: '2026-01-01T00:02:01Z' })
    expect(scene.agents[0].readableState).toBe('trabalhando')
  })

  it('treats an old completed execution without execution.activity as ready, never unknown', () => {
    const log = [
      event('p', 'project.created', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: '2026-01-01T00:00:00Z' } }, '2026-01-01T00:00:00Z'),
      event('a', 'agent.created', { agent }, '2026-01-01T00:00:00Z'),
      event('t', 'task.created', { task }, '2026-01-01T00:00:00Z'),
      event('r', 'execution.created', { execution: { ...run, status: 'queued', startedAt: undefined } }, '2026-01-01T00:00:00Z'),
      event('s', 'execution.started', { executionId: 'r', taskId: 't' }, '2026-01-01T00:00:01Z'),
      event('done', 'execution.succeeded', { executionId: 'r', taskId: 't', summary: 'fixture' }, '2026-01-01T00:00:02Z')
    ]
    const projection = projectEvents(log)
    const scene = projectOfficeScene({ agents: Object.values(projection.agents), tasks: Object.values(projection.tasks).map((item) => ({ ...item, status: 'completed' })), executions: Object.values(projection.executions), events: log, now: '2026-01-01T01:00:00Z' })
    expect(scene.agents[0].readableState).toBe('pronto')
  })

  it('maps an unrecognized agent.status.changed value to idle without breaking replay', () => {
    const log = [event('a', 'agent.created', { agent }, '2026-01-01T00:00:00Z'), event('unknown', 'agent.status.changed', { agentId: 'a', status: 'future-status' }, '2026-01-01T00:01:00Z')]
    const projection = projectEvents(log)
    expect(projection.agents.a.status).toBe('idle')
    const idleScene = projectOfficeScene({ agents: [projection.agents.a], tasks: [], executions: [], events: log })
    expect(idleScene.agents[0].readableState).toBe('ocioso')
  })
})
