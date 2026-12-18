import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject } from '../../src/main/command-service'
import { configurePolicy, enforceResourceLimits, evaluatePolicy, getResourceLimits } from '../../src/main/policy-service'
import type { DomainEvent, Execution } from '../../src/shared/domain'

const projectId = 'project-calculator'

describe('project policy engine', () => {
  it('keeps policy rules and limits scoped to the project on the command', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    for (const id of ['project-a', 'project-b']) await bus.publish({
      id: `created:${id}`, type: 'project.created', projectId: id, actorId: 'human', correlationId: id,
      occurredAt: '2026-08-27T10:00:00Z', payload: { project: { id, name: id, goal: '', status: 'active', createdAt: '2026-08-27T10:00:00Z' } }
    })
    await configurePolicy(bus, { implementation: 'deny' }, { maxConcurrentExecutions: 1 }, 'project-a')
    await configurePolicy(bus, { implementation: 'allow' }, { maxConcurrentExecutions: 2 }, 'project-b')

    await expect(evaluatePolicy(bus, { action: 'implementation', actorId: 'human' }, 'project-a')).rejects.toThrow('Negado')
    await expect(evaluatePolicy(bus, { action: 'implementation', actorId: 'human' }, 'project-b')).resolves.toMatchObject({ allowed: true })
    await expect(getResourceLimits(bus, 'project-a')).resolves.toMatchObject({ maxConcurrentExecutions: 1 })
    await expect(getResourceLimits(bus, 'project-b')).resolves.toMatchObject({ maxConcurrentExecutions: 2 })
    expect((await bus.list('project-a')).every((event) => event.projectId === 'project-a')).toBe(true)
    expect((await bus.list('project-b')).every((event) => event.projectId === 'project-b')).toBe(true)
  })

  it('enforces allow, ask and deny while persisting every decision', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const policy = await configurePolicy(bus, { implementation: 'deny', consultation: 'allow', integration: 'ask' })
    expect(policy.rules).toMatchObject({ implementation: 'deny', consultation: 'allow', integration: 'ask' })
    expect(policy.limits).toEqual({ timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 })
    await expect(evaluatePolicy(bus, { action: 'implementation', actorId: 'human', resourceId: 'task-a', humanConfirmed: true })).rejects.toThrow('Negado')
    await expect(evaluatePolicy(bus, { action: 'integration', actorId: 'system', resourceId: 'task-a' })).rejects.toThrow('Confirmação humana')
    await expect(evaluatePolicy(bus, { action: 'integration', actorId: 'human', resourceId: 'task-a', humanConfirmed: true })).resolves.toMatchObject({ allowed: true, effect: 'ask' })
    await expect(evaluatePolicy(bus, { action: 'consultation', actorId: 'maestro', resourceId: 'task-a' })).resolves.toMatchObject({ allowed: true, effect: 'allow' })
    const state = projectEvents(await bus.list(projectId))
    expect(Object.values(state.policyDecisions)).toHaveLength(4)
    expect(Object.values(state.policyDecisions).filter((decision) => !decision.allowed)).toHaveLength(2)
  })

  it('blocks excess concurrency and opens the breaker after consecutive failures', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await configurePolicy(bus, {}, { timeoutMinutes: 5, maxConcurrentExecutions: 1, consecutiveFailureLimit: 2 })
    const execution = (id: string, status: Execution['status'], finishedAt?: string): Execution => ({
      id, projectId, taskId: `task-${id}`, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status, attempt: 1, finishedAt
    })
    const publish = (event: DomainEvent) => bus.publish(event)
    await publish({ id: 'active', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'active', occurredAt: '2026-08-27T10:00:00Z', payload: { execution: execution('active', 'running') } })
    await expect(enforceResourceLimits(bus, { action: 'implementation', actorId: 'human' })).rejects.toThrow('execuções simultâneas')
    await publish({ id: 'active-done', type: 'execution.succeeded', projectId, actorId: 'dev', correlationId: 'active', occurredAt: '2026-08-27T10:01:00Z', payload: { executionId: 'active', taskId: 'task-active', summary: 'ok', evidenceIds: [], finishedAt: '2026-08-27T10:01:00Z' } })
    for (const [index, time] of ['2026-08-27T10:02:00Z', '2026-08-27T10:03:00Z'].entries()) {
      const id = `failed-${index}`
      await publish({ id: `${id}-created`, type: 'execution.created', projectId, actorId: 'dev', correlationId: id, occurredAt: time, payload: { execution: execution(id, 'running') } })
      await publish({ id: `${id}-failed`, type: 'execution.failed', projectId, actorId: 'dev', correlationId: id, occurredAt: time, payload: { executionId: id, taskId: `task-${id}`, reason: 'falhou', finishedAt: time } })
    }
    await expect(enforceResourceLimits(bus, { action: 'implementation', actorId: 'human' })).rejects.toThrow('Circuit breaker aberto')
    const decisions = Object.values(projectEvents(await bus.list(projectId)).policyDecisions)
    expect(decisions.filter((decision) => !decision.allowed).map((decision) => decision.reason)).toEqual(expect.arrayContaining([
      expect.stringContaining('execuções simultâneas'), expect.stringContaining('Circuit breaker')
    ]))
  })

  it('validates supported resource limits', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await expect(configurePolicy(bus, {}, { timeoutMinutes: 0 })).rejects.toThrow('Invalid resource limit')
    await expect(configurePolicy(bus, {}, { maxConcurrentExecutions: 21 })).rejects.toThrow('supported maximum')
  })
})
