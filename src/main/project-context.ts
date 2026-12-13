import { randomUUID } from 'node:crypto'
import { projectEvents } from '../core/projector'
import { type DomainEvent, type EventType } from '../shared/domain'
import type { EventBus } from '../core/event-bus'
import { getActiveProjectId } from './active-project'

export function requestedProjectId(value?: unknown): string {
  if (value === undefined) return getActiveProjectId()
  if (typeof value !== 'string' || !value.trim()) throw new Error('projectId is required.')
  return value.trim()
}

export function projectScope(bus: EventBus, requestedId?: unknown, allowMissing = false) {
  const projectId = requestedProjectId(requestedId)
  const projection = async (_bus: EventBus) => {
    const state = projectEvents(await bus.list(projectId))
    if (!allowMissing && !state.projects[projectId]) throw new Error('Project does not exist.')
    return state
  }
  const emit = (_bus: EventBus, type: EventType, actorId: string, payload: Record<string, unknown>, correlationId = 'run-calculator') =>
    bus.publish({ id: randomUUID(), type, projectId, actorId, payload, correlationId, occurredAt: new Date().toISOString() } satisfies DomainEvent)
  return { projectId, projection, emit }
}
