import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { OperationalRequest, RequestKind } from '../../src/renderer/src/operational-projection'
import { CurrentRequest } from '../../src/renderer/src/cerrado/CurrentRequest'

const requestAction: Record<RequestKind, string> = { permission: 'Ver pedido', delivery_approval: 'Revisar entrega', delivery_integration: 'Integrar ou abrir PR', plan: 'Revisar plano', failure: 'Ver erro', block: 'Ver bloqueio', start_task: 'Executar Dev', ci_fix: 'Ver CI do PR', session: 'Abrir sessão' }
const request = (id: string, kind: RequestKind, agentId: string): OperationalRequest => ({ id, kind, reason: 'permission', agentId, since: '2026-12-21T00:00:00.000Z', target: { type: 'permission', requestId: id }, targetId: id, label: `Pedido ${id}`, detail: `Detalhe ${id}`, needsYou: { reason: 'permission', since: '2026-12-21T00:00:00.000Z', action: 'decide' } })
const agent = (id: string, state = 'idle') => ({ id, name: `Bicho ${id}`, sprite: `${id}.png`, state })
const render = (requests: OperationalRequest[], focus = agent('a'), workingCount = 0) => renderToStaticMarkup(createElement(CurrentRequest, { requests, focus, agents: [agent('a'), agent('b'), agent('c')], requestAction, workingCount, onOpenRequest: () => {} }))

describe('bloco do pedido atual', () => {
  it('mostra o pedido do agente em foco com uma só ação principal, mesmo com 6 pedidos', () => {
    const kinds: RequestKind[] = ['plan', 'failure', 'delivery_approval', 'start_task', 'block', 'ci_fix']
    const html = render(kinds.map((kind, index) => request(`r${index}`, kind, index === 2 ? 'a' : 'b')))
    expect(html.match(/is-primary/g)).toHaveLength(1)
    expect(html).toContain('A entrega está pronta para sua revisão.')
    expect(html).toContain('>Revisar entrega</button>')
    expect(html).toContain('Pedir ajustes')
    expect(html).toContain('role="status"')
    expect(html).toContain('id="ade-request-title" tabindex="-1"')
  })

  it('sem pedido do agente em foco, mostra o primeiro de outro agente e diz de quem é', () => {
    const html = render([request('r1', 'plan', 'b')])
    expect(html).toContain('Pedido de Bicho b')
    expect(html).toContain('Há um plano aguardando sua decisão.')
  })

  it('sem pedido nenhum, não tem ação principal e diz quantos seguem trabalhando', () => {
    const html = render([], agent('a'), 3)
    expect(html).toContain('Nada espera por você')
    expect(html).toContain('3 agentes seguem trabalhando. O Mirante avisa quando algo precisar de decisão.')
    expect(html).not.toContain('is-primary')
  })

  it('com só a permissão do agente em foco, não diz que nada espera: o cartão de permissão fica logo abaixo', () => {
    const html = render([request('r1', 'permission', 'a')], agent('a', 'needs_you'))
    expect(html).not.toContain('Nada espera por você')
    expect(html).not.toContain('is-primary')
    expect(html).toContain('role="status"')
  })

  it('com a permissão do agente em foco e outro pedido, mostra o outro pedido', () => {
    const html = render([request('r1', 'permission', 'a'), request('r2', 'plan', 'b')], agent('a', 'needs_you'))
    expect(html).toContain('Pedido de Bicho b')
    expect(html).toContain('>Revisar plano</button>')
  })

  it('com o agente em foco trabalhando, diz o que ele faz sem botão principal', () => {
    const html = render([], { ...agent('a', 'running'), activity: 'Editando login.ts' })
    expect(html).toContain('Bicho a está trabalhando')
    expect(html).toContain('Editando login.ts')
    expect(html).not.toContain('is-primary')
  })
})
