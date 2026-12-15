import { describe, expect, it } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { officeRoster } from '../../src/renderer/src/office-roster'

// Fixtures fictícias.
const created = (id: string, role: string, runtime?: string, projectId = 'p-ficticio'): DomainEvent =>
  ({ id: `e-${id}`, type: 'agent.created', projectId, actorId: 'sistema', correlationId: id, occurredAt: '2026-12-13T10:00:00.000Z', payload: { agent: { id, name: `Agente ${id}`, role, ...(runtime ? { runtime } : {}) } } })
const log = (): DomainEvent[] => [created('voce', 'human', 'human'), created('maestro', 'maestro'), created('a', 'developer'), created('b', 'reviewer'), created('c', 'developer')]
const seats = (events: DomainEvent[]) => officeRoster(events).agents.map((a) => [a.agentId, a.seat])

describe('elenco estável do Escritório', () => {
  it('ordem = criação; humano e Maestro ficam fora da grade', () => {
    const roster = officeRoster(log())
    expect(roster.agents).toEqual([{ agentId: 'a', seat: 0, role: 'developer' }, { agentId: 'b', seat: 1, role: 'reviewer' }, { agentId: 'c', seat: 2, role: 'developer' }])
    expect(roster.maestroId).toBe('maestro')
    expect(roster.seatCount).toBe(3)
  })
  it('a fila de atenção não entra na conta: eventos de atenção/atividade não mexem nos lugares', () => {
    const noisy = log()
    noisy.splice(3, 0, { id: 'x', type: 'execution.activity', projectId: 'p-ficticio', actorId: 'c', correlationId: 'x', occurredAt: '2026-12-13T10:00:01.000Z', payload: { agentId: 'c', kind: 'thinking' } })
    expect(seats(noisy)).toEqual(seats(log()))
  })
  it('agente novo só acrescenta', () => {
    const before = officeRoster(log())
    const after = officeRoster([...log(), created('d', 'developer')])
    expect(after.agents.slice(0, 3)).toEqual(before.agents)
    expect(after.agents[3]).toEqual({ agentId: 'd', seat: 3, role: 'developer' })
  })
  it('replay do mesmo log (inclusive com evento duplicado) dá a mesma ordem', () => {
    expect(officeRoster(log())).toEqual(officeRoster(log()))
    expect(seats([...log(), created('a', 'developer')])).toEqual(seats(log()))
  })
  it('removido deixa a mesa vaga e ninguém se move; o número não é reaproveitado', () => {
    const roster = officeRoster([...log(), created('d', 'developer')], { removedIds: new Set(['b']) })
    expect(roster.agents.map((a) => [a.agentId, a.seat])).toEqual([['a', 0], ['c', 2], ['d', 3]])
    expect(roster.seatCount).toBe(4)
  })
  it('filtra por projeto', () => {
    const roster = officeRoster([...log(), created('z', 'developer', undefined, 'outro')], { projectId: 'p-ficticio' })
    expect(roster.agents.map((a) => a.agentId)).toEqual(['a', 'b', 'c'])
  })
})
