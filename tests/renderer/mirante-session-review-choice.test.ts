import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'
import type { Agent, DomainEvent } from '../../src/shared/domain'
import { projectEvents } from '../../src/core/projector'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { miranteLogScrollTop, ReviewPreferenceChoice, Workspace, type WorkAgent, type WorkspaceProps } from '../../src/renderer/src/cerrado/Workspace'
import type { UiState } from '../../src/renderer/src/ui'

const PROJECT_ID = 'projeto-revisao-ficticio'
const AT = '2026-12-16T10:00:00.000Z'
const noop = () => {}

const fixtureAgents: Agent[] = [
  { id: 'maestro', projectId: PROJECT_ID, name: 'Mirante', role: 'maestro', runtime: 'codex-cli', status: 'idle' }
]
const fixtureEvents: DomainEvent[] = [
  { id: 'ev-project', type: 'project.created', projectId: PROJECT_ID, actorId: 'human', correlationId: 'corr-1', occurredAt: AT, payload: { project: { id: PROJECT_ID, name: 'Cerrado (fictício)', goal: 'Fixture de revisão', status: 'active', createdAt: AT } } },
  { id: 'ev-agent-0', type: 'agent.created', projectId: PROJECT_ID, actorId: 'human', correlationId: 'corr-1', occurredAt: AT, payload: { agent: fixtureAgents[0] } }
]
const projection = projectOperational(projectEvents(fixtureEvents), { now: Date.parse(AT), projectId: PROJECT_ID })
const byId = new Map(projection.agents.map((item) => [item.id, item]))
const workAgents: WorkAgent[] = castFor(fixtureEvents, fixtureAgents, PROJECT_ID).flatMap((member) => {
  const item = byId.get(member.agentId)
  return item ? [{ id: item.id, name: item.name, state: item.state as UiState, reason: item.reason, member, requests: projection.requests.filter((request) => request.agentId === item.id) }] : []
})

const workspace = (overrides: Partial<WorkspaceProps> = {}) => renderToStaticMarkup(createElement(Workspace, {
  mode: 'ade', demo: false, agents: workAgents, selectedAgentId: 'maestro', onSelectAgent: noop, onOpenSession: noop,
  requests: [], onOpenRequest: noop, nextRequestControl: null, timeline: [], files: [], terminal: null, projection,
  miranteMessages: [], draft: 'pedido fictício', onDraft: noop, onSend: noop, canSend: true, busy: false, onMiranteSend: noop, onDrawer: noop, usage: [],
  reviewPreferenceRequired: true, onChooseReviewPreference: noop, ...overrides
}))

describe('Sessão do Mirante com a escolha de revisão pendente', () => {
  it('rola para o alto, onde está a pergunta, enquanto a escolha está pendente', () => {
    expect(miranteLogScrollTop({ reviewChoicePending: true, scrollHeight: 1052 })).toBe(0)
  })

  it('sem escolha pendente, continua indo para a última mensagem', () => {
    expect(miranteLogScrollTop({ reviewChoicePending: false, scrollHeight: 1052 })).toBe(1052)
  })

  it('pré-seleciona a opção recomendada e deixa fechar o aviso', () => {
    const html = renderToStaticMarkup(createElement(ReviewPreferenceChoice, { onChoose: noop, onDismiss: noop }))
    expect(html).toContain('Como você quer revisar as entregas?')
    expect(html).toMatch(/aria-pressed="true"[^>]*>Quando fizer sentido/)
    expect(html).toContain('Fechar aviso de revisão')
  })

  it('ao trocar de projeto, o aviso de revisão volta a aparecer', async () => {
    const doc = new MiniDocument()
    const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
    doc.defaultView = view
    vi.stubGlobal('window', view)
    vi.stubGlobal('document', doc)
    vi.stubGlobal('HTMLElement', class {})
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { createRoot } = await import('react-dom/client')
    const container = doc.createElement('div')
    doc.body.appendChild(container)
    const root = createRoot(container as unknown as Element)
    const props = {
      mode: 'ade' as const, demo: false, agents: workAgents, selectedAgentId: 'maestro', onSelectAgent: noop, onOpenSession: noop,
      requests: [], onOpenRequest: noop, nextRequestControl: null, timeline: [], files: [], terminal: null, projection,
      miranteMessages: [], draft: '', onDraft: noop, onSend: noop, canSend: true, busy: false, onMiranteSend: noop, onDrawer: noop, usage: [],
      reviewPreferenceRequired: true, onChooseReviewPreference: async () => true
    }
    try {
      act(() => root.render(createElement(Workspace, { ...props, key: 'projeto-a' })))
      const dismiss = [...container.querySelectorAll('button')].find((item: MiniElement) => item.getAttribute('aria-label') === 'Fechar aviso de revisão')!
      await act(async () => { dismiss.dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve() })
      expect(container.textContent).not.toContain('Como você quer revisar as entregas?')
      act(() => root.render(createElement(Workspace, { ...props, key: 'projeto-b' })))
      expect(container.textContent).toContain('Como você quer revisar as entregas?')
    } finally {
      act(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })

  it('se salvar a revisão falha, o aviso continua na tela', async () => {
    const doc = new MiniDocument()
    const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
    doc.defaultView = view
    vi.stubGlobal('window', view)
    vi.stubGlobal('document', doc)
    vi.stubGlobal('HTMLElement', class {})
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { createRoot } = await import('react-dom/client')
    const container = doc.createElement('div')
    doc.body.appendChild(container)
    const root = createRoot(container as unknown as Element)
    try {
      act(() => root.render(createElement(Workspace, {
        mode: 'ade', demo: false, agents: workAgents, selectedAgentId: 'maestro', onSelectAgent: noop, onOpenSession: noop,
        requests: [], onOpenRequest: noop, nextRequestControl: null, timeline: [], files: [], terminal: null, projection,
        miranteMessages: [], draft: '', onDraft: noop, onSend: noop, canSend: true, busy: false, onMiranteSend: noop, onDrawer: noop, usage: [],
        reviewPreferenceRequired: true, onChooseReviewPreference: async () => false
      })))
      const dismiss = [...container.querySelectorAll('button')].find((item: MiniElement) => item.getAttribute('aria-label') === 'Fechar aviso de revisão')!
      await act(async () => { dismiss.dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve() })
      expect(container.textContent).toContain('Como você quer revisar as entregas?')
    } finally {
      act(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })

  it('não trava o campo de mensagem com "Escolha a revisão acima"', () => {
    const html = workspace()
    expect(html).toContain('Como você quer revisar as entregas?')
    expect(html).not.toContain('Escolha a revisão acima')
    expect(html).toContain('id="agent-message"')
    expect(html).not.toMatch(/id="agent-message"[^>]*disabled/)
    expect(html).not.toMatch(/id="mirante-message"[^>]*disabled/)
  })
})
