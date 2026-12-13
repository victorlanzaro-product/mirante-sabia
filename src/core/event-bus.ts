import { normalizeEventProjectId, type DomainEvent, type Id } from '../shared/domain'

/**
 * Appends an event and reports whether it was inserted.
 *
 * The boolean is part of the repository contract so the bus can make
 * idempotency observable: replaying an event must not notify consumers a
 * second time.
 */
export interface EventRepository { append(event: DomainEvent): Promise<boolean>; list(projectId: string): Promise<DomainEvent[]> }
export type EventListener = (event: DomainEvent) => void

export class EventBus {
  private listeners = new Set<EventListener>()
  constructor(private repository: EventRepository) {}
  subscribe(listener: EventListener) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  async list(projectId: string) {
    return (await this.repository.list(projectId)).map(normalizeEventProjectId).filter((event) => event.projectId === projectId)
  }
  async publish(event: DomainEvent): Promise<boolean> {
    const normalized = normalizeEventProjectId(event)
    const appended = await this.repository.append(normalized)
    if (!appended) return false
    this.listeners.forEach((listener) => listener(normalized))
    return true
  }
}

export class MemoryEventRepository implements EventRepository {
  private events: DomainEvent[] = []
  async append(event: DomainEvent): Promise<boolean> {
    if (this.events.some((item) => item.id === event.id)) return false
    this.events.push(normalizeEventProjectId(event))
    return true
  }
  async list(projectId: Id) { return this.events.map(normalizeEventProjectId).filter((event) => event.projectId === projectId) }
}
