import { describe, expect, it, vi } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'

const event = (id: string, projectId = 'project-a'): DomainEvent => ({
  id,
  type: 'message.sent',
  projectId,
  actorId: 'agent-a',
  correlationId: 'run-a',
  occurredAt: '2026-08-23T12:00:00.000Z',
  payload: { body: id }
})

describe('EventBus', () => {
  it('persists before notifying subscribers and supports unsubscribe', async () => {
    const repository = new MemoryEventRepository()
    const bus = new EventBus(repository)
    const received: string[] = []
    const unsubscribe = bus.subscribe((item) => received.push(item.id))

    await expect(bus.publish(event('one'))).resolves.toBe(true)
    unsubscribe()
    await expect(bus.publish(event('two'))).resolves.toBe(true)

    expect(received).toEqual(['one'])
    await expect(repository.list('project-a')).resolves.toHaveLength(2)
  })

  it('does not broadcast duplicate event IDs', async () => {
    const repository = new MemoryEventRepository()
    const bus = new EventBus(repository)
    const listener = vi.fn()
    bus.subscribe(listener)

    await expect(bus.publish(event('same'))).resolves.toBe(true)
    await expect(bus.publish(event('same'))).resolves.toBe(false)

    expect(listener).toHaveBeenCalledTimes(1)
    await expect(repository.list('project-a')).resolves.toHaveLength(1)
  })
})
