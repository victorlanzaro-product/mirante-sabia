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
        title: `Pedido ${kind}`,
        primary: { label: requestAction[kind], requestId: `id-${kind}` }
      })
    }
  })

  it('puts the focused request first and exposes the other requests as secondary actions', () => {
    const first = request('first', 'permission', 'agent-a')
    const focused = request('focused', 'delivery_approval', 'agent-b')
    const later = request('later', 'session', 'agent-c')
    expect(requestView([first, focused, later], { focusAgentId: 'agent-b' })).toMatchObject({
      kind: 'request',
      primary: { label: 'Revisar entrega', requestId: 'focused' },
      secondary: [
        { label: 'Ver pedido', id: 'first' },
        { label: 'Abrir sessão', id: 'later' }
      ]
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

  it('limits the diff to 12 lines and records when more lines can be opened in review', () => {
    const diff = Array.from({ length: 14 }, (_, index) => ({ kind: 'ctx' as const, text: `linha ${index + 1}` }))
    const view = requestView([request('review', 'delivery_approval')], {
      review: { testSummary: 'Testes passaram', diff }
    })
    expect(view).toMatchObject({ kind: 'request', diff: diff.slice(0, 12), diffHasMore: true })
    if (view.kind === 'request') expect(view.diff).toHaveLength(12)
  })

  it('does not claim a truncated diff when it has at most 12 lines', () => {
    const diff = Array.from({ length: 12 }, (_, index) => ({ kind: 'add' as const, text: `linha ${index + 1}` }))
    expect(requestView([request('review', 'delivery_approval')], { review: { diff } })).toMatchObject({
      kind: 'request', diff, diffHasMore: false
    })
  })
})
