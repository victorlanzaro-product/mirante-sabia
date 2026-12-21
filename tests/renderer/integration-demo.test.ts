import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createIntegrationDemoEvents } from '../../src/renderer/src/demo-ipe'
import { isDemoSearch } from '../../src/renderer/src/events'

describe('demonstração fictícia da integração', () => {
  it('tem uma entrega aprovada e commit isolado para abrir a revisão sem Electron', () => {
    const state = projectEvents(createIntegrationDemoEvents())
    expect(state.tasks['ipe-done-0']?.status).toBe('completed')
    expect(state.executions['ipe-run-done']).toMatchObject({
      status: 'succeeded',
      isolation: 'git_worktree',
      baseWorkspacePath: '/projetos/ipe-ficticio'
    })
    expect(Object.values(state.approvals)).toContainEqual(expect.objectContaining({
      taskId: 'ipe-done-0',
      executionId: 'ipe-run-done',
      status: 'granted'
    }))
  })

  it('ativa somente com o parâmetro explícito de demonstração', () => {
    expect(isDemoSearch('?demo=integracao')).toBe(true)
    expect(isDemoSearch('')).toBe(false)
  })
})
