import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createAgent, createTask, sendOperatorMessage, shareTaskContext } from '../../src/main/command-service'
import { compactTaskMemory, shouldCompactTaskMemory } from '../../src/main/memory-service'

const projectId = 'project-calculator'
const taskId = 'task-calculator'

describe('operational memory', () => {
  it('writes task memory only to the project supplied by the command', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    for (const id of ['project-a', 'project-b']) await bus.publish({
      id: `created:${id}`, type: 'project.created', projectId: id, actorId: 'human', correlationId: id,
      occurredAt: '2026-08-27T10:00:00Z', payload: { project: { id, name: id, goal: '', status: 'active', createdAt: '2026-08-27T10:00:00Z' } }
    })
    const developer = await createAgent(bus, { projectId: 'project-a', name: 'Dev', role: 'developer', mission: 'Executar A.' })
    const task = await createTask(bus, { projectId: 'project-a', title: 'A task', objective: 'A objective', acceptanceCriteria: ['A accepted'], assigneeId: developer.agentId })
    const memory = await compactTaskMemory(bus, task.taskId, 'project-a')

    expect(memory.projectId).toBe('project-a')
    expect(Object.values(projectEvents(await bus.list('project-a')).contexts)).toContainEqual(expect.objectContaining({ id: memory.id }))
    expect(Object.values(projectEvents(await bus.list('project-b')).contexts).some((context) => context.kind === 'memory_summary')).toBe(false)
  })

  it('condenses long task history into one idempotent, audience-scoped Context Pack', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    for (let index = 0; index < 7; index += 1) {
      await shareTaskContext(bus, { taskId, content: `Decisão ${index}`, audienceIds: ['dev', 'reviewer'] })
      await sendOperatorMessage(bus, { taskId, to: 'dev', act: 'request', body: `Solicitação ${index}` })
    }
    expect(await shouldCompactTaskMemory(bus, taskId, 'dev')).toBe(true)
    const first = await compactTaskMemory(bus, taskId)
    const second = await compactTaskMemory(bus, taskId)
    expect(second.id).toBe(first.id)
    expect(first).toMatchObject({ kind: 'memory_summary', sourceAgentId: 'maestro', audienceIds: ['dev', 'reviewer'] })
    expect(first.content).toContain('Decisão 6')
    expect(first.content).toContain('Solicitação 6')
    const memories = Object.values(projectEvents(await bus.list(projectId)).contexts).filter((context) => context.kind === 'memory_summary')
    expect(memories).toHaveLength(1)
    expect(await shouldCompactTaskMemory(bus, taskId, 'dev')).toBe(false)
  })
})
