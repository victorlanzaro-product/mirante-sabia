import { describe, expect, it } from 'vitest'
import { projectError } from '../../src/renderer/src/ProjectPicker'
import { useAppStore } from '../../src/renderer/src/store'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../src/shared/domain'

describe('Projetos locais fictícios', () => {
  it.each([
    ['project rejected: há execuções em andamento neste projeto', 'execução'],
    ['project rejected: o projeto inicial não sai da lista', 'inicial'],
    ['EACCES', 'Sem acesso'],
    ['git repository', 'raiz'],
    ['missing HEAD', 'commit'],
    ['project path rejected', 'pasta existe']
  ])('orienta sem exibir detalhes internos de %s', (error, expected) => {
    const text = projectError(new Error(error + ' /dados/ficticios'))
    expect(text).toContain(expected)
    expect(text).not.toContain('/dados')
  })

  it('a nova projeção substitui agentes e tarefas da origem', () => {
    const event = (id: string, type: DomainEvent['type'], payload: DomainEvent['payload']): DomainEvent => ({
      id, type, projectId: LEGACY_PROJECT_ID, actorId: 'human', occurredAt: '2026-01-01T00:00:00Z', correlationId: 'fixture', payload
    })
    const { hydrate } = useAppStore.getState()
    hydrate([
      event('p', 'project.created', { project: { id: LEGACY_PROJECT_ID } }),
      event('a', 'agent.created', { agent: { id: 'dev' } }),
      event('t', 'task.created', { task: { id: 't1' } })
    ])
    expect(useAppStore.getState().tasks).toHaveLength(1)
    expect(useAppStore.getState().agents).toHaveLength(1)
    hydrate([{ ...event('q', 'project.created', { project: { id: 'novo' } }), projectId: 'novo' }])
    expect(useAppStore.getState()).toMatchObject({ project: { id: 'novo' }, agents: [], tasks: [] })
    hydrate([])
  })
})
