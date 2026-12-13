import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, BrowserWindow: { getAllWindows: () => [] } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { createAgent, createTask } from '../../src/main/command-service'
import type { DomainEvent } from '../../src/shared/domain'
import { forwardProjectEvents } from '../../src/main/event-service'

const project = (id: string): DomainEvent => ({ id: `created:${id}`, type: 'project.created', projectId: id, actorId: 'human', correlationId: id, occurredAt: '2026-08-27T10:00:00Z', payload: { project: { id, name: id, goal: '', status: 'active', createdAt: '2026-08-27T10:00:00Z' } } })

class PausedTaskRepository extends MemoryEventRepository {
  private projectToPause?: string
  private entered?: () => void
  private gate?: Promise<void>
  pauseNextTask(projectId: string) {
    let entered!: () => void, release!: () => void
    const waiting = new Promise<void>((resolve) => { entered = resolve })
    this.gate = new Promise<void>((resolve) => { release = resolve })
    this.projectToPause = projectId; this.entered = entered
    return { waiting, release }
  }
  async append(event: DomainEvent) {
    if (event.type === 'task.created' && event.projectId === this.projectToPause) {
      this.projectToPause = undefined
      this.entered?.(); await this.gate
    }
    return super.append(event)
  }
}

describe('project command isolation', () => {
  it('keeps a pending command on its source project while another project becomes active', async () => {
    const repository = new PausedTaskRepository(), bus = new EventBus(repository)
    await Promise.all(['project-a', 'project-b'].map((id) => bus.publish(project(id))))
    const agentA = await createAgent(bus, { projectId: 'project-a', name: 'Same name', role: 'developer', mission: 'A' })
    const agentB = await createAgent(bus, { projectId: 'project-b', name: 'Same name', role: 'developer', mission: 'B' })
    expect(agentA.agentId).not.toBe(agentB.agentId)

    const pause = repository.pauseNextTask('project-a')
    const pendingA = createTask(bus, { projectId: 'project-a', title: 'A', objective: 'A', acceptanceCriteria: ['A'] })
    await pause.waiting
    const taskB = await createTask(bus, { projectId: 'project-b', title: 'B', objective: 'B', acceptanceCriteria: ['B'] })
    pause.release()
    const taskA = await pendingA
    const eventsA = await bus.list('project-a'), eventsB = await bus.list('project-b')

    expect(eventsA.every((event) => event.projectId === 'project-a')).toBe(true)
    expect(eventsB.every((event) => event.projectId === 'project-b')).toBe(true)
    expect(eventsA.some((event) => event.type === 'task.queued' && event.payload.taskId === taskA.taskId)).toBe(true)
    expect(eventsB.some((event) => event.type === 'task.queued' && event.payload.taskId === taskB.taskId)).toBe(true)
    expect(eventsB.some((event) => event.type === 'task.created' && (event.payload as { task?: { title?: string } }).task?.title === 'A')).toBe(false)
  })

  it('only forwards events of the visible project to the renderer: project B never reaches the legacy view', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    const sent: DomainEvent[] = []
    forwardProjectEvents(bus, 'project-calculator', (event) => sent.push(event))
    await bus.publish(project('project-calculator'))
    await bus.publish(project('project-b'))
    await createAgent(bus, { projectId: 'project-b', name: 'Só em B', role: 'developer', mission: 'B' })
    await createAgent(bus, { projectId: 'project-calculator', name: 'Legado', role: 'developer', mission: 'L' })
    expect(sent.every((event) => event.projectId === 'project-calculator')).toBe(true)
    expect(sent.some((event) => event.type === 'agent.created')).toBe(true)
    expect(JSON.stringify(sent)).not.toContain('Só em B')
  })

  it('rejects a command that names a project which does not exist in Main', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await expect(createTask(bus, { projectId: 'missing-project', title: 'X', objective: 'X', acceptanceCriteria: ['X'] })).rejects.toThrow('Project does not exist.')
  })
})
