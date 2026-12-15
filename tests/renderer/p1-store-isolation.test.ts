// P1 · Caracterização: o store do renderer projeta o que recebe, sem filtro próprio de projeto.
// O filtro vive no Main (forwardProjectEvents) e em useEventStream. Fixtures fictícias.
import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../../src/renderer/src/store'
import type { DomainEvent } from '../../src/shared/domain'

const CERRADO = 'projeto-cerrado-ficticio'
const OUTRO = 'projeto-outro-ficticio'
const at = '2026-12-14T09:00:00.000Z'
const ev = (id: string, projectId: string, type: DomainEvent['type'], payload: Record<string, unknown>): DomainEvent =>
  ({ id, type, projectId, actorId: 'fixture', correlationId: 'fixture', occurredAt: at, payload })
const project = (id: string) => ev(`p:${id}`, id, 'project.created', { project: { id, name: id, goal: 'x', status: 'active', createdAt: at } })
const agent = (id: string, name: string, projectId: string) => ev(`a:${id}`, projectId, 'agent.created', { agent: { id, projectId, name, role: 'developer', runtime: 'codex-cli', status: 'idle' } })

afterEach(() => useAppStore.getState().hydrate([]))

describe('P1 · store do renderer e troca de projeto', () => {
  it('hidratar com o novo projeto descarta agentes, tarefas e aprovações do anterior', () => {
    const { hydrate } = useAppStore.getState()
    hydrate([project(CERRADO), agent('lia', 'Lia', CERRADO),
      ev('t1', CERRADO, 'task.created', { task: { id: 't1', projectId: CERRADO, title: 'T', objective: 'x', acceptanceCriteria: ['x'], dependencyIds: [], assigneeId: 'lia', status: 'in_review', artifactIds: [], executionIds: [], createdAt: at, updatedAt: at } }),
      ev('ap1', CERRADO, 'approval.requested', { approval: { id: 'ap1', projectId: CERRADO, taskId: 't1', executionId: 'r1', status: 'pending', requestedBy: 'maestro', requestedAt: at } })])
    expect(useAppStore.getState().approvals).toHaveLength(1)
    hydrate([project(OUTRO), agent('caio', 'Caio', OUTRO)])
    expect(useAppStore.getState()).toMatchObject({ project: { id: OUTRO }, agents: [{ name: 'Caio' }], tasks: [], approvals: [] })
  })

  it('evento repetido (mesmo id) não é aplicado duas vezes', () => {
    const { hydrate, apply } = useAppStore.getState()
    hydrate([project(CERRADO)])
    apply(agent('lia', 'Lia', CERRADO)); apply(agent('lia', 'Lia', CERRADO))
    expect(useAppStore.getState().events).toHaveLength(2)
    expect(useAppStore.getState().agents).toHaveLength(1)
  })

  it('ATUAL: apply não filtra por projeto; um evento de outro projeto que chegue ao store entra na projeção', () => {
    const { hydrate, apply } = useAppStore.getState()
    hydrate([project(CERRADO), agent('lia', 'Lia', CERRADO)])
    apply(agent('caio', 'Caio', OUTRO))
    expect(useAppStore.getState().agents.map((item) => item.name)).toEqual(['Lia', 'Caio'])
  })
})
