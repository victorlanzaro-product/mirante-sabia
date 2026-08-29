import type { DomainEvent } from '../shared/domain'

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
  list(projectId: string) { return this.repository.list(projectId) }
  async publish(event: DomainEvent): Promise<boolean> {
    const appended = await this.repository.append(event)
    if (!appended) return false
    this.listeners.forEach((listener) => listener(event))
    return true
  }
}

export class MemoryEventRepository implements EventRepository {
  private events: DomainEvent[] = []
  async append(event: DomainEvent): Promise<boolean> {
    if (this.events.some((item) => item.id === event.id)) return false
    this.events.push(event)
    return true
  }
  async list(projectId: string) { return this.events.filter((event) => event.projectId === projectId) }
}
