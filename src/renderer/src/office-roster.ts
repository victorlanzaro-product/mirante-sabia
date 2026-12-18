import type { AgentRole, DomainEvent } from '../../shared/domain'

/** Papéis que ocupam mesa na grade. Mirante e humano ficam de fora. */
export type SeatRole = Extract<AgentRole, 'developer' | 'reviewer'>

export interface RosterEntry { agentId: string; seat: number; role: SeatRole }

export interface OfficeRoster {
  /** Agentes com mesa, por `seat` crescente. Mesa vaga não aparece aqui, mas o número dela continua reservado. */
  agents: RosterEntry[]
  /** Primeiro Mirante criado no log: vai para o posto próprio, nunca para a grade. */
  miranteId?: string
  /** Quantas mesas a planta precisa desenhar: maior `seat` usado + 1 (vagas no meio contam). */
  seatCount: number
}

export interface RosterOptions {
  /** Restringe a um projeto. */
  projectId?: string
  /**
   * Agentes que deixaram de existir. Regra de remoção: a mesa fica VAGA (buraco), o número do
   * lugar não é reaproveitado e ninguém se move. Não há evento de remoção hoje; quem o criar
   * passa os ids aqui.
   */
  removedIds?: ReadonlySet<string>
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value as Record<string, unknown> : {})
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

/** Mesma leitura do projetor: papel desconhecido vira Mirante; runtime `human` é o operador ("Você"). */
function classify(event: DomainEvent): { id: string; kind: SeatRole | 'mirante' | 'human' } | undefined {
  const payload = record(event.payload)
  const source = record(payload.agent)
  const id = text(source.id) ?? text(payload.agentId)
  if (!id) return undefined
  const role = source.role ?? payload.role
  if (role === 'human' || source.runtime === 'human' || payload.runtime === 'human') return { id, kind: 'human' }
  if (role === 'developer' || role === 'reviewer') return { id, kind: role }
  return { id, kind: 'mirante' }
}

/**
 * Elenco estável da cena. Depende só da ordem dos eventos `agent.created` no Event Log:
 * a fila de atenção, o status e o nome não entram, então ninguém troca de lugar quando a
 * atenção muda. A mesa é o índice de criação entre os agentes com mesa ("só acrescenta"):
 * um agente novo ganha o próximo lugar e o mesmo log sempre dá o mesmo elenco.
 * Um `agent.created` repetido do mesmo id é ignorado (replay idempotente).
 */
export function officeRoster(events: readonly DomainEvent[], options: RosterOptions = {}): OfficeRoster {
  const seen = new Set<string>()
  const agents: RosterEntry[] = []
  let miranteId: string | undefined
  let next = 0
  for (const event of events) {
    if (event.type !== 'agent.created') continue
    if (options.projectId && event.projectId !== options.projectId) continue
    const found = classify(event)
    if (!found || seen.has(found.id)) continue
    seen.add(found.id)
    if (found.kind === 'human') continue
    if (found.kind === 'mirante') { if (!miranteId && !options.removedIds?.has(found.id)) miranteId = found.id; continue }
    const seat = next++
    if (!options.removedIds?.has(found.id)) agents.push({ agentId: found.id, seat, role: found.kind })
  }
  return { agents, ...(miranteId ? { miranteId } : {}), seatCount: next }
}
