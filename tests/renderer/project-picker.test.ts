import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Root } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { projectError } from '../../src/renderer/src/ProjectPicker'
import { ProjectPicker } from '../../src/renderer/src/ProjectPicker'
import { useAppStore } from '../../src/renderer/src/store'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../src/shared/domain'
import { GIT_MISSING_REASON } from '../../src/shared/git-missing'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'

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

  it('mantém Abrir pasta como principal e oferece Baixar do GitHub ao lado', () => {
    vi.stubGlobal('window', { mirante: { projects: { list: async () => ({ recent: [] }) } } })
    const html = renderToStaticMarkup(createElement(ProjectPicker, { activeId: 'ativo', busy: false }))
    expect(html).toContain('Abrir pasta')
    expect(html).toContain('Baixar do GitHub')
    expect(html).toContain('aria-expanded="false"')
    vi.unstubAllGlobals()
  })

  it('após recusar uma pasta sem Git, Conferir de novo abre novamente o seletor', async () => {
    const choose = vi.fn().mockRejectedValueOnce(new Error('project path rejected: pasta sem repositório Git')).mockResolvedValueOnce(null)
    const doc = new MiniDocument()
    const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
    doc.defaultView = view
    vi.stubGlobal('window', { ...view, mirante: { projects: { list: async () => ({ recent: [] }), choose } } })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { createRoot } = await import('react-dom/client')
    const container = doc.createElement('div')
    doc.body.appendChild(container)
    const root = createRoot(container as unknown as Element)
    const button = (label: string) => container.querySelectorAll('button').find((item: MiniElement) => item.textContent === label)!
    try {
      act(() => root.render(createElement(ProjectPicker, { activeId: 'ativo', busy: false })))
      await act(async () => { button('Abrir pasta').dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve(); await Promise.resolve() })
      expect(button('Conferir de novo')).toBeTruthy()
      await act(async () => { button('Conferir de novo').dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve(); await Promise.resolve() })
      expect(choose).toHaveBeenCalledTimes(2)
      expect(button('Abrir pasta')).toBeTruthy()
    } finally {
      act(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })

  it('sem o Git no computador, mostra o comando e Conferir de novo reconhece quando ele chega', async () => {
    // O erro chega embrulhado pela ponte, como no app.
    const previousPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    const choose = vi.fn().mockRejectedValue(new Error(`Error invoking remote method 'mirante:projects:choose': Error: ${GIT_MISSING_REASON}`))
    const inspect = vi.fn().mockResolvedValueOnce({ hasGit: false, gitMissing: true }).mockResolvedValueOnce({ hasGit: false })
    const doc = new MiniDocument()
    const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
    doc.defaultView = view
    vi.stubGlobal('window', { ...view, mirante: { projects: { list: async () => ({ recent: [] }), choose, inspect } } })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { createRoot } = await import('react-dom/client')
    const container = doc.createElement('div')
    doc.body.appendChild(container)
    const root = createRoot(container as unknown as Element)
    const click = (label: string) => act(async () => {
      container.querySelectorAll('button').find((item: MiniElement) => item.textContent === label)!.dispatchEvent(new MiniEvent('click', { button: 0 }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    try {
      act(() => root.render(createElement(ProjectPicker, { activeId: 'ativo', busy: false })))
      await click('Abrir pasta')
      expect(container.textContent).toContain('xcode-select --install')
      expect(container.textContent).not.toContain('Escolha a raiz')
      await click('Conferir de novo')
      expect(container.textContent).toContain('Ainda não encontrei o Git')
      await click('Conferir de novo')
      expect(container.textContent).not.toContain('xcode-select')
      expect(choose).toHaveBeenCalledTimes(1)
    } finally {
      act(() => root.unmount())
      Object.defineProperty(process, 'platform', { value: previousPlatform })
      vi.unstubAllGlobals()
    }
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
