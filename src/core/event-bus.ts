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
  /** Arquivos antigos, fora do banco em uso, que ainda podem ter texto de qualquer projeto. */
  oldCopies(): string[]
  /** Apaga as sobras de gravação do próprio banco e devolve as cópias que ficaram. Nunca lança. */
  cleanOldCopies(): string[]
}
export type EventListener = (event: DomainEvent) => void

export class EventBus {
  private listeners = new Set<EventListener>()
  private working = new Map<string, number>()
  constructor(private repository: EventRepository) {}
  subscribe(listener: EventListener) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  async list(projectId: string) {
    return (await this.repository.list(projectId)).map(normalizeEventProjectId).filter((event) => event.projectId === projectId)
  }
  /**
   * Marca um trabalho que espera algo de fora (GitHub, Git, ferramenta de IA) e só depois grava no projeto.
   * Enquanto ele não termina, o histórico não pode ser apagado: a gravação atrasada traria o texto de volta.
   */
  track<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    const running = work()
    this.working.set(projectId, (this.working.get(projectId) ?? 0) + 1)
    const done = () => {
      const left = this.working.get(projectId)! - 1
      if (left) this.working.set(projectId, left)
      else this.working.delete(projectId)
    }
    running.then(done, done)
    // Devolve a mesma promessa: um passo a mais mudaria a ordem entre um início pedido e a fila automática.
    return running
  }
  isWorking(projectId: string): boolean { return this.working.has(projectId) }
  oldCopies(): string[] { return this.repository.oldCopies() }
  /** Apaga conversas, tarefas e auditoria do projeto; o projeto e a configuração ficam. Devolve as cópias antigas que restaram. */
  deleteHistory(projectId: string): string[] {
    this.repository.deleteEvents(projectId, KEPT_ON_HISTORY_DELETION)
    return this.repository.cleanOldCopies()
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
  deleteEvents(projectId: Id, keep: readonly string[]) {
    this.events = this.events.filter((event) => event.projectId !== projectId || keep.includes(event.type))
  }
  oldCopies(): string[] { return [] }
  cleanOldCopies(): string[] { return [] }
  async list(projectId: Id) { return this.events.map(normalizeEventProjectId).filter((event) => event.projectId === projectId) }
}
