import { normalizeEventProjectId, type DomainEvent, type Id } from '../shared/domain'
import { KEPT_ON_HISTORY_DELETION } from './history'

/**
 * Appends an event and reports whether it was inserted.
 *
 * The boolean is part of the repository contract so the bus can make
 * idempotency observable: replaying an event must not notify consumers a
 * second time.
 */
export interface EventRepository {
  append(event: DomainEvent): Promise<boolean>
  list(projectId: string): Promise<DomainEvent[]>
  /** Remove de fato os eventos do projeto, menos os tipos em `keep`. Síncrono: ou tudo muda, ou nada. */
  deleteEvents(projectId: string, keep: readonly string[]): void
}
export type EventListener = (event: DomainEvent) => void

export class EventBus {
  private listeners = new Set<EventListener>()
  constructor(private repository: EventRepository) {}
  subscribe(listener: EventListener) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  async list(projectId: string) {
    return (await this.repository.list(projectId)).map(normalizeEventProjectId).filter((event) => event.projectId === projectId)
  }
  /** Apaga conversas, tarefas e auditoria do projeto; o projeto e a configuração ficam. */
  deleteHistory(projectId: string): void { this.repository.deleteEvents(projectId, KEPT_ON_HISTORY_DELETION) }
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
  deleteEvents(projectId: Id, keep: readonly string[]) {
    this.events = this.events.filter((event) => event.projectId !== projectId || keep.includes(event.type))
  }
  async list(projectId: Id) { return this.events.map(normalizeEventProjectId).filter((event) => event.projectId === projectId) }
}
