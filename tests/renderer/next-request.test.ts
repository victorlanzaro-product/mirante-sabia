import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent } from '../../src/shared/domain'
import { adeAgentRows } from '../../src/renderer/src/ade-model'
import { projectAttention, type NeedsYou } from '../../src/renderer/src/project-attention'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents, DEMO_NOW } from '../../src/renderer/src/demo-office'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { Workspace, type WorkAgent } from '../../src/renderer/src/cerrado/Workspace'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import type { UiState } from '../../src/renderer/src/ui'
import { contrastRatio, palette } from '../../src/renderer/src/palette'
import { EMPTY_TEXT, focusAllowsShortcut, focusTargetFor, isNextRequestKey, LOADING_TEXT, nextRequest, requestQueue, revalidatePending, shortcutViews, type RequestItem } from '../../src/renderer/src/next-request'

const P = 'p1'
const agent = (id: string, name = id, runtime: Agent['runtime'] = 'codex-cli'): Agent => ({ id, projectId: P, name, role: 'developer', runtime, status: 'working' })
const need = (reason: NeedsYou['reason'], since: string, extra: Partial<NeedsYou> = {}): NeedsYou => ({ reason, since, action: reason === 'gate' ? 'decide' : reason === 'plan' ? 'review_plan' : reason === 'blocked' ? 'view_block' : reason === 'failed' || reason === 'timed_out' ? 'view_error' : 'open_settings', ...extra })
const queueOf = (agents: Agent[], attention: Record<string, NeedsYou>) => requestQueue(adeAgentRows(agents, attention, P))
const walk = (queue: RequestItem[], steps: number) => {
  const seen: string[] = []
  let current: { key: string; order: string[] } | undefined
  for (let i = 0; i < steps; i++) {
    const step = nextRequest(queue, false, current)
    if (step.kind !== 'item') throw new Error(step.kind)
    seen.push(step.item.agentId)
    current = { key: step.item.key, order: step.order }
  }
  return seen
}

describe('G5 · fila: a mesma da lista lateral, derivada dos eventos', () => {
  it('demo 12: a fila do F8 é exatamente a ordem dos agentes com pedido na lista lateral, sem humano', () => {
    const events = createDemoOfficeEvents(12)
    const agents = Object.values(projectEvents(events).agents)
    const projectId = projectEvents(events).project?.id ?? Object.values(projectEvents(events).projects)[0]?.id
    const rows = adeAgentRows(agents, projectAttention(events), projectId)
    const queue = requestQueue(rows)
    expect(queue.map((item) => item.agentId)).toEqual(rows.filter((row) => row.needsYou).map((row) => row.id))
    expect(queue.length).toBeGreaterThan(3)
    expect(queue.every((item) => agents.find((a) => a.id === item.agentId)?.runtime !== 'human')).toBe(true)
  })

  it('entre agentes: mais antigo primeiro; empate de since desempata por agentId', () => {
    const queue = queueOf([agent('b'), agent('a'), agent('c')], { c: need('gate', '2026-12-13T09:00:00Z'), b: need('failed', '2026-12-13T09:00:00Z'), a: need('blocked', '2026-12-13T09:00:00Z', { detail: 'x' }) })
    expect(queue.map((item) => item.agentId)).toEqual(['a', 'b', 'c'])
  })

  it('exemplo fictício: falha de Lia às 9h vem antes da aprovação de Rui às 9h05', () => {
    const queue = queueOf([agent('rui', 'Rui'), agent('lia', 'Lia')], { rui: need('gate', '2026-12-13T09:05:00Z'), lia: need('failed', '2026-12-13T09:00:00Z') })
    expect(queue.map((item) => item.agentName)).toEqual(['Lia', 'Rui'])
  })

  it('por agente vale a prioridade já usada: um item por agente, o mesmo escolhido por projectAttention', () => {
    const events = createDemoOfficeEvents(12)
    const attention = projectAttention(events)
    const queue = requestQueue(adeAgentRows(Object.values(projectEvents(events).agents), attention))
    expect(new Set(queue.map((item) => item.agentId)).size).toBe(queue.length)
    for (const item of queue) expect(item.needsYou).toBe(attention[item.agentId])
  })

  it('bloqueio sem motivo não entra; humano não entra; agente de outro projeto não entra', () => {
    const events = createDemoOfficeEvents(6)
    const attention = projectAttention(events)
    expect(Object.values(attention).some((item) => item.reason === 'blocked' && !item.detail)).toBe(false)
    const human = agent('h', 'Victor', 'human')
    const other = { ...agent('o'), projectId: 'outro' }
    const queue = requestQueue(adeAgentRows([human, other, agent('a')], { h: need('gate', '1'), o: need('gate', '1'), a: need('gate', '2') }, P))
    expect(queue.map((item) => item.agentId)).toEqual(['a'])
  })

  it('agentes homônimos continuam distintos pela identidade, não pelo nome', () => {
    const queue = queueOf([agent('x1', 'Ana'), agent('x2', 'Ana')], { x1: need('plan', '1', { planId: 'pl1' }), x2: need('failed', '2', { taskId: 't2' }) })
    expect(new Set(queue.map((item) => item.key)).size).toBe(2)
    expect(queue.map((item) => [item.agentId, item.needsYou.planId, item.needsYou.taskId])).toEqual([['x1', 'pl1', undefined], ['x2', undefined, 't2']])
  })
})

describe('G5 · percurso: volta ao início, sem duplicar nem pular', () => {
  const queue = queueOf([agent('a'), agent('b'), agent('c')], { a: need('gate', '1'), b: need('gate', '2'), c: need('gate', '3') })

  it('primeira chamada parte do primeiro item; duas voltas completas na ordem', () => {
    expect(walk(queue, 6)).toEqual(['a', 'b', 'c', 'a', 'b', 'c'])
  })

  it('anuncia agente, motivo e posição', () => {
    const step = nextRequest(queue, false)
    expect(step).toMatchObject({ kind: 'item', index: 0, total: 3, only: false, text: 'a · aprovação de entrega pendente · pedido 1 de 3' })
  })

  it('remover o atual entre chamadas leva ao sucessor ainda válido, sem repetição', () => {
    const first = nextRequest(queue, false, undefined)
    const second = nextRequest(queue, false, first.kind === 'item' ? { key: first.item.key, order: first.order } : undefined)
    if (second.kind !== 'item') throw new Error()
    const without = queue.filter((item) => item.agentId !== 'b')
    const third = nextRequest(without, false, { key: second.item.key, order: second.order })
    expect(third).toMatchObject({ kind: 'item', item: { agentId: 'c' }, index: 1, total: 2 })
  })

  it('o atual e o sucessor somem: segue ao próximo que existe, dando a volta', () => {
    const order = queue.map((item) => item.key)
    const step = nextRequest(queue.filter((item) => item.agentId === 'a'), false, { key: order[1], order })
    expect(step).toMatchObject({ kind: 'item', item: { agentId: 'a' } })
  })

  describe('regressão Helena #26: pedido some entre a escolha e o foco', () => {
    const chosen = () => {
      const step = nextRequest(queue, false, { key: queue[0].key, order: queue.map((item) => item.key) })
      if (step.kind !== 'item') throw new Error()
      return { key: step.item.key, order: step.order }
    }
    it('ainda na fila: nada muda, o foco segue para ele', () => {
      expect(revalidatePending(queue, chosen())).toBeNull()
    })
    it('sumiu: revalida e direciona ao próximo pedido válido, nunca ao item antigo', () => {
      const pending = chosen()
      const step = revalidatePending(queue.filter((item) => item.key !== pending.key), pending)
      expect(step).toMatchObject({ kind: 'item', item: { agentId: 'c' }, index: 1, total: 2, text: 'c · aprovação de entrega pendente · pedido 2 de 2' })
    })
    it('fila esvaziou: anuncia vazio, sem item', () => {
      expect(revalidatePending([], chosen())).toEqual({ kind: 'empty', text: EMPTY_TEXT })
    })
    it('o App revalida antes de focar e quando a fila muda com foco pendente', () => {
      const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
      expect(app).toMatch(/revalidatePending\(requestItemsRef\.current, pending\)/)
      expect(app).toMatch(/revalidatePending\(requestItems, pending\)/)
      expect(app).not.toMatch(/Use F8 para o próximo/)
    })
  })

  it('referência desconhecida recomeça do primeiro', () => {
    expect(nextRequest(queue, false, { key: 'sumiu', order: [] })).toMatchObject({ kind: 'item', index: 0 })
  })

  it('um único pedido: a segunda chamada mantém o item e anuncia “Único pedido”', () => {
    const one = queue.slice(0, 1)
    const first = nextRequest(one, false)
    expect(first).toMatchObject({ only: false })
    if (first.kind !== 'item') throw new Error()
    const again = nextRequest(one, false, { key: first.item.key, order: first.order })
    expect(again).toMatchObject({ kind: 'item', only: true, item: { agentId: 'a' } })
    expect(again.text.startsWith('Único pedido')).toBe(true)
  })

  it('fila vazia e projeto carregando têm texto exato e nenhum item', () => {
    expect(nextRequest([], false)).toEqual({ kind: 'empty', text: EMPTY_TEXT })
    expect(EMPTY_TEXT).toBe('Nenhum pedido neste projeto')
    expect(nextRequest(queue, true)).toEqual({ kind: 'loading', text: LOADING_TEXT })
  })

  it('plano abre a proposta só se o planId for o plano pendente; o resto foca o título do pedido', () => {
    expect(focusTargetFor(need('plan', '1', { planId: 'p1' }), 'p1')).toBe('plan')
    expect(focusTargetFor(need('plan', '1', { planId: 'p1' }), 'p2')).toBe('request')
    expect(focusTargetFor(need('plan', '1'), undefined)).toBe('request')
    expect(focusTargetFor(need('gate', '1', { approvalId: 'a' }), 'p1')).toBe('request')
  })
})

describe('G5 · teclado: só F8 puro, fora de campos, terminal e modal', () => {
  const base = { type: 'keydown', key: 'F8', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false }
  it('F8 continua habilitado nas duas áreas de trabalho', () => {
    expect(shortcutViews).toEqual(['ade', 'office'])
  })
  it('F8 sem modificadores conta; modificador, repetição, composição, keyup ou evento já tratado não', () => {
    expect(isNextRequestKey(base)).toBe(true)
    for (const extra of [{ ctrlKey: true }, { altKey: true }, { shiftKey: true }, { metaKey: true }, { repeat: true }, { isComposing: true }, { keyCode: 229 }, { type: 'keyup' }, { defaultPrevented: true }, { key: 'F7' }]) {
      expect(isNextRequestKey({ ...base, ...extra }), JSON.stringify(extra)).toBe(false)
    }
  })

  const fake = (matches: string[]) => ({ closest: (selector: string) => selector.split(',').map((part) => part.trim()).some((part) => matches.includes(part)) ? {} : null }) as unknown as Element
  it('campo, área de texto, seletor, editável, terminal e xterm ficam com a tecla', () => {
    for (const protectedSelector of ['input', 'textarea', 'select', '[contenteditable]:not([contenteditable="false"])', '[role="textbox"]', '[role="combobox"]', '.ade-terminal', '.xterm']) {
      expect(focusAllowsShortcut({ target: fake([protectedSelector]), modalOpen: false }), protectedSelector).toBe(false)
    }
    expect(focusAllowsShortcut({ target: fake([]), modalOpen: false })).toBe(true)
    expect(focusAllowsShortcut({ target: null, modalOpen: false })).toBe(true)
  })
  it('com diálogo modal aberto (G2), a tecla não é tratada', () => {
    expect(focusAllowsShortcut({ target: fake([]), modalOpen: true })).toBe(false)
  })
})

describe('G5 · sem efeitos fora da navegação', () => {
  const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
  const model = readFileSync('src/renderer/src/next-request.ts', 'utf8')
  const g5 = app.slice(app.indexOf('const requestItems'), app.indexOf('const visitPosition'))
  it('o modelo não importa store, bridge nem IPC', () => {
    expect(model).not.toMatch(/mirante|ipc|bridge|store|localStorage/i)
  })
  it('o caminho do F8/botão/Esc não chama comando, decisão, aprovação nem persistência', () => {
    expect(g5.length).toBeGreaterThan(500)
    expect(g5).not.toMatch(/window\.mirante|decide|execute\(|localStorage|sendMessage|setDrafts|configurePolicy/)
  })
  it('o atalho é registrado sem captura, para campos e terminal tratarem antes', () => {
    expect(g5).toMatch(/window\.addEventListener\('keydown', onKey\)\n/)
  })
})

describe('G5 · botão, cabeçalhos de foco no Workspace e contraste', () => {
  const events = createDemoOfficeEvents(12)
  const state = projectEvents(events)
  const projectId = state.project?.id ?? Object.values(state.projects)[0]?.id
  const operational = projectOperational(state, { now: Date.parse(DEMO_NOW), projectId })
  const byId = new Map(operational.agents.map((item) => [item.id, item]))
  const workAgents: WorkAgent[] = castFor(events, Object.values(state.agents), projectId).flatMap((member) => {
    const item = byId.get(member.agentId)
    return item ? [{ id: item.id, name: item.name, state: item.state as UiState, reason: item.reason, member, requests: operational.requests.filter((request) => request.agentId === item.id) }] : []
  })
  const agentWithRequest = workAgents.find((item) => item.requests.length > 0)!
  const renderWorkspace = (requestPosition?: string) => renderToStaticMarkup(createElement(Workspace, {
    mode: 'ade', demo: true, agents: workAgents, selectedAgentId: agentWithRequest.id,
    onSelectAgent: () => {}, onOpenSession: () => {},
    requests: operational.requests, requestPosition, onOpenRequest: () => {},
    nextRequestControl: null, timeline: [], files: [], terminal: null, projection: operational,
    miranteMessages: [], draft: '', onDraft: () => {}, onSend: () => {}, canSend: false, busy: false,
    onMiranteSend: () => {}, onDrawer: () => {}, usage: []
  }))

  it('Workspace expõe #ade-request-title e #ade-session-title com tabindex="-1", e mostra "Pedido {pos}" só quando requestPosition existe', () => {
    const visited = renderWorkspace('1 de 7')
    expect(visited).toMatch(/<h2 id="ade-session-title" tabindex="-1">/)
    expect(visited).toMatch(/<h3 id="ade-request-title" tabindex="-1">[^<]*<small> Pedido 1 de 7<\/small><\/h3>/)

    const unvisited = renderWorkspace()
    expect(unvisited).toMatch(/<h2 id="ade-session-title" tabindex="-1">/)
    expect(unvisited).toMatch(/<h3 id="ade-request-title" tabindex="-1">/)
    expect(unvisited).not.toContain('Pedido ')
  })

  it('App.tsx foca #ade-request-title e #ade-session-title na navegação F8 e ao fechar a revisão', () => {
    const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
    const closeReview = app.slice(app.indexOf('const closeReview ='), app.indexOf('useEffect(() => {\n    if (reviewTarget'))
    const f8Focus = app.slice(app.indexOf('if (!requestFocus) return'), app.indexOf('const redirectPending ='))
    expect(closeReview).toContain("document.getElementById('ade-request-title')")
    expect(closeReview).toContain("document.getElementById('ade-session-title')")
    expect(closeReview).toContain('?.focus()')
    expect(f8Focus).toContain("document.getElementById('ade-request-title')")
    expect(f8Focus).toContain("document.getElementById('ade-session-title')")
    expect(f8Focus).toContain('?.focus()')
  })

  it('botão acessível com atalho configurável (F8 por padrão) e aviso em região de status', () => {
    const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(app).toContain('aria-label="Próximo pedido" aria-keyshortcuts={appPreferences.nextRequestShortcut} onClick={goNextRequest}>{appPreferences.nextRequestShortcut}</button>')
    expect(app).toContain('<p className="sr-only" role="status">{requestStatus}</p>')
  })
  it('foco amarelo sobre a superfície escura tem contraste ≥ 3:1 e o botão ≥ 4.5:1', () => {
    expect(contrastRatio(palette.focus, palette.surface)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(palette.onPrimary, palette.primary)).toBeGreaterThanOrEqual(4.5)
    const css = readFileSync('src/renderer/src/ade.css', 'utf8')
    expect(css).toMatch(/\.next-request-bar \{[^}]*background: var\(--ade-surface\)/)
    // 5b: o painel da proposta deixou de ser branco; o contorno passa a ser o anel âmbar, medido sobre o painel e o elevado.
    expect(css).toMatch(/\.plan-proposal-title:focus \{ outline: 3px solid var\(--color-focus\)/)
    for (const ground of [palette.surface, palette.surfaceRaised]) expect(contrastRatio(palette.focus, ground)).toBeGreaterThanOrEqual(3)
  })
})
