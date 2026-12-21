import { describe, expect, it } from 'vitest'
import type { OperationalRequest, RequestKind } from '../../src/renderer/src/operational-projection'
import { currentRequestView } from '../../src/renderer/src/current-request-model'

const requestAction: Record<RequestKind, string> = {
  permission: 'Ver pedido',
  delivery_approval: 'Revisar entrega',
  delivery_integration: 'Integrar ou abrir PR',
  plan: 'Revisar plano',
  failure: 'Ver erro',
  block: 'Ver bloqueio',
  start_task: 'Executar Dev',
  ci_fix: 'Ver CI do PR',
  session: 'Abrir sessão'
}

const request = (id: string, kind: RequestKind, agentId = `agent-${id}`): OperationalRequest => ({
  id,
  kind,
  reason: 'permission',
  agentId,
  since: '2026-12-21T00:00:00.000Z',
  target: { type: 'permission', requestId: id },
  targetId: id,
  label: `Pedido ${kind}`,
  detail: 'Precisa de uma decisão',
  needsYou: { reason: 'permission', since: '2026-12-21T00:00:00.000Z', action: 'decide' }
})

const requestView = (requests: OperationalRequest[], extra: Partial<Parameters<typeof currentRequestView>[0]> = {}) =>
  currentRequestView({ requests, requestAction, ...extra })

describe('currentRequestView', () => {
  it('uses the existing requestAction label for every request kind', () => {
    for (const kind of Object.keys(requestAction) as RequestKind[]) {
      const view = requestView([request(`id-${kind}`, kind)], { focusAgentId: `agent-id-${kind}` })
      expect(view).toMatchObject({
        kind: 'request',
        agentId: `agent-id-${kind}`,
        title: `Pedido ${kind}`,
        primary: { label: requestAction[kind], requestId: `id-${kind}` }
      })
    }
  })

  it('keeps other requests out of this model and offers the neutral adjustment action for the selected approval', () => {
    const first = request('first', 'permission', 'agent-a')
    const focused = request('focused', 'delivery_approval', 'agent-b')
    const later = request('later', 'session', 'agent-c')
    expect(requestView([first, focused, later], { focusAgentId: 'agent-b' })).toMatchObject({
      kind: 'request',
      agentId: 'agent-b',
      primary: { label: 'Revisar entrega', requestId: 'focused' },
      secondary: [
        { action: 'request_adjustments', label: 'Pedir ajustes', requestId: 'focused' }
      ]
    })
  })

  it('does not add a secondary action for a request without an existing neutral action', () => {
    expect(requestView([request('plan', 'plan', 'agent-a')])).toMatchObject({
      kind: 'request', agentId: 'agent-a', secondary: []
    })
  })

  it.each([
    ['running', 'Agente A está trabalhando'],
    ['reviewing', 'Agente A está revisando']
  ] as const)('shows the selected agent %s without a pending request', (state, title) => {
    expect(requestView([], {
      focusAgentId: 'agent-a',
      workingAgentCount: 1,
      activeAgent: { id: 'agent-a', name: 'Agente A', state, liveActivity: 'Lendo src/renderer/src/App.tsx' }
    })).toEqual({
      kind: 'active',
      title,
      detail: 'Lendo src/renderer/src/App.tsx',
      stop: { label: 'Parar', agentId: 'agent-a' }
    })
  })

  it('shows an idle state with the number of agents still working and no action', () => {
    expect(requestView([], { workingAgentCount: 3 })).toEqual({
      kind: 'idle',
      title: 'Nada espera por você',
      detail: '3 agentes seguem trabalhando. O Mirante avisa quando algo precisar de decisão.'
    })
  })

  it('ignores review evidence for a different request', () => {
    const diff = Array.from({ length: 14 }, (_, index) => ({ kind: 'ctx' as const, text: `linha ${index + 1}` }))
    const view = requestView([request('review', 'delivery_approval')], {
      review: { requestId: 'id-do-pedido-errado', testSummary: 'Testes passaram', diff }
    })
    expect(view).toMatchObject({ kind: 'request', agentId: 'agent-review', facts: [], diff: [], diffHasMore: false })
  })

  it('uses only review evidence that belongs to the selected request', () => {
    const diff = [{ kind: 'add' as const, text: 'linha da entrega selecionada' }]
    const selected = request('selected', 'delivery_approval', 'agent-selected')
    expect(requestView([selected, request('other', 'delivery_approval', 'agent-other')], {
      review: { requestId: selected.id, testSummary: 'Testes da entrega selecionada', diff }
    })).toMatchObject({
      kind: 'request', agentId: 'agent-selected', facts: [{ text: 'Testes da entrega selecionada', tone: 'neutral' }], diff
    })
  })

  it('limits a matching diff to 12 lines and marks the rest as available in review', () => {
    const diff = Array.from({ length: 14 }, (_, index) => ({ kind: 'ctx' as const, text: `linha ${index + 1}` }))
    const selected = request('review', 'delivery_approval')
    const view = requestView([selected], { review: { requestId: selected.id, testSummary: 'Testes passaram', diff } })
    expect(view).toMatchObject({ kind: 'request', agentId: selected.agentId, facts: [{ text: 'Testes passaram', tone: 'neutral' }], diff: diff.slice(0, 12), diffHasMore: true })
    if (view.kind === 'request') expect(view.diff).toHaveLength(12)
  })

  it('does not claim a truncated diff when it has at most 12 lines', () => {
    const diff = Array.from({ length: 12 }, (_, index) => ({ kind: 'add' as const, text: `linha ${index + 1}` }))
    expect(requestView([request('review', 'delivery_approval')], { review: { requestId: 'review', diff } })).toMatchObject({
      kind: 'request', diff, diffHasMore: false
    })
  })
})
