// P1 · Caracterização da ADE antes da extração do App.tsx: seleção de agente, F8 e ciclo do terminal.
// Só comportamento observável (funções puras, HTML renderizado, handlers reais, Main falso).
// Fixtures fictícias: projeto "Cerrado", agentes "Lia" e "Caio", caminhos /ficticio/*.
import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent, DomainEvent, Message } from '../../src/shared/domain'
import { adeAgentRows, adeSession } from '../../src/renderer/src/ade-model'
import { projectAttention, type NeedsYou } from '../../src/renderer/src/project-attention'
import { nextRequest, requestQueue, revalidatePending } from '../../src/renderer/src/next-request'
import { TerminalController, type KnownWorktree, type TerminalBridge, type TerminalPhase } from '../../src/renderer/src/terminal-controller'
import { projectEvents } from '../../src/core/projector'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { timelineFor } from '../../src/renderer/src/cerrado/session-model'
import { Workspace, type WorkAgent, type WorkspaceProps } from '../../src/renderer/src/cerrado/Workspace'
import type { UiState } from '../../src/renderer/src/ui'

const CERRADO = 'projeto-cerrado-ficticio'
const at = (s: number) => `2026-12-14T09:00:${String(s).padStart(2, '0')}.000Z`
const agent = (id: string, name: string, projectId = CERRADO): Agent => ({ id, projectId, name, role: 'developer', runtime: 'codex-cli', status: 'working' })
const activity = (id: string, agentId: string, target: string, s: number): DomainEvent =>
  ({ id, type: 'execution.activity', projectId: CERRADO, actorId: agentId, correlationId: id, occurredAt: at(s), payload: { executionId: `run-${agentId}`, agentId, taskId: 't', kind: 'tool_started', tool: 'shell', target } })
const message = (id: string, from: string, to: string, body: string): Message =>
  ({ id, projectId: CERRADO, taskId: 't', threadId: 't', from, to, act: 'inform', body, occurredAt: at(0) })
const gate = (since: string): NeedsYou => ({ reason: 'gate', since, action: 'decide', approvalId: `ap-${since}` })

/** Expande Workspace com um dispatcher mínimo de leitura para inspecionar e acionar handlers reais dos botões. */
function expandWorkspace(props: WorkspaceProps): ReactElement<Record<string, unknown>>[] {
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const previous = internals.H
  internals.H = {
    useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
    useRef: (init: unknown) => ({ current: init }),
    useMemo: (fn: () => unknown) => fn()
  }
  const collect = (node: ReactNode): ReactElement<Record<string, unknown>>[] => {
    if (Array.isArray(node)) return node.flatMap(collect)
    if (!isValidElement(node)) return []
    const element = node as ReactElement<Record<string, unknown>>
    if (typeof element.type === 'function') return collect((element.type as (p: unknown) => ReactNode)(element.props))
    const children = collect(element.props.children as ReactNode)
    return typeof element.type === 'string' ? [element, ...children] : children
  }
  try {
    return collect(createElement(Workspace, props))
  } finally {
    internals.H = previous
  }
}

function buildWorkspaceProps(agents: Agent[], selectedAgentId: string, events: DomainEvent[], messages: Message[], onSelectAgent: (id: string) => void = () => {}): WorkspaceProps {
  const allEvents: DomainEvent[] = [
    { id: 'p', type: 'project.created', projectId: CERRADO, actorId: 'h', correlationId: 'c', occurredAt: at(0), payload: { project: { id: CERRADO, name: 'Cerrado (fictício)', goal: 'Fixture', status: 'active', createdAt: at(0) } } },
    ...agents.map((item, i): DomainEvent => ({ id: `ac-${i}`, type: 'agent.created', projectId: CERRADO, actorId: 'h', correlationId: 'c', occurredAt: at(0), payload: { agent: item } })),
    ...events
  ]
  const state = projectEvents(allEvents)
  const projection = projectOperational(state, { now: Date.parse(at(10)), projectId: CERRADO })
  const byId = new Map(projection.agents.map((item) => [item.id, item]))
  const cast = castFor(allEvents, agents, CERRADO)
  const workAgents: WorkAgent[] = agents.flatMap((raw) => {
    const member = cast.find((item) => item.agentId === raw.id)
    const item = byId.get(raw.id)
    return member && item ? [{ id: item.id, name: item.name, state: item.state as UiState, reason: item.reason, member, requests: projection.requests.filter((r) => r.agentId === item.id) }] : []
  })
  return {
    mode: 'ade', demo: false, agents: workAgents, selectedAgentId, onSelectAgent, onOpenSession: () => {},
    requests: projection.requests, onOpenRequest: () => {}, nextRequestControl: null,
    timeline: timelineFor(selectedAgentId, { messages, executions: Object.values(state.executions), events: allEvents, evidence: [], tasks: Object.values(state.tasks), agents, now: Date.parse(at(10)) }),
    files: [], terminal: null, projection, miranteMessages: [], draft: '', onDraft: () => {}, onSend: () => {}, canSend: false, busy: false, onMiranteSend: () => {}, onDrawer: () => {}, usage: []
  }
}

const agentButtons = (props: WorkspaceProps) => expandWorkspace(props).filter((el) => el.type === 'button' && String(el.props.className ?? '').split(' ').includes('cz-agent'))

describe('P1 · seleção de agente', () => {
  const agents = [agent('lia', 'Lia'), agent('caio', 'Caio')]
  const events = [activity('e1', 'lia', 'npm test', 1), activity('e2', 'caio', 'git status', 2)]
  const messages = [message('m1', 'lia', 'human', 'pronta para revisão'), message('m2', 'human', 'caio', 'veja o log')]

  it('clicar num agente seleciona; ArrowUp e ArrowDown dão a volta na lista e movem foco', () => {
    const picked: string[] = []
    const focusSpies = [vi.fn(), vi.fn()]
    const props = buildWorkspaceProps(agents, 'lia', events, messages, (id) => picked.push(id))
    const buttons = agentButtons(props)
    expect(buttons).toHaveLength(2)
    ;(buttons[1].props.onClick as () => void)()
    const keyEvent = (key: string) => ({
      key,
      preventDefault: vi.fn(),
      currentTarget: { closest: () => ({ querySelectorAll: () => focusSpies.map((focus) => ({ focus })) }) }
    })
    ;(buttons[0].props.onKeyDown as (e: unknown) => void)(keyEvent('ArrowUp'))
    ;(buttons[1].props.onKeyDown as (e: unknown) => void)(keyEvent('ArrowDown'))
    expect(picked).toEqual(['caio', 'caio', 'lia'])
    expect(focusSpies[1]).toHaveBeenCalledTimes(1)
    expect(focusSpies[0]).toHaveBeenCalledTimes(1)
  })

  it('a seleção sobrevive a novo evento que reordena a lista: aria-current e .is-selected acompanham Lia', () => {
    const before = adeAgentRows(agents, {}, CERRADO)
    expect(before.map((row) => row.id)).toEqual(['lia', 'caio'])
    const sessionBefore = adeSession(before.find((row) => row.id === 'lia'), events, messages)
    // Novo fato: Caio passa a precisar de você e sobe para o topo; chega também atividade dele.
    const after = adeAgentRows(agents, { caio: gate(at(5)) }, CERRADO)
    const moreEvents = [...events, activity('e3', 'caio', 'npm run build', 6)]
    expect(after.map((row) => row.id)).toEqual(['caio', 'lia'])
    expect(adeSession(after.find((row) => row.id === 'lia'), moreEvents, messages)).toEqual(sessionBefore)

    const reorderedAgents = after.map((row) => agents.find((item) => item.id === row.id)!)
    const props = buildWorkspaceProps(reorderedAgents, 'lia', moreEvents, messages)
    const buttons = agentButtons(props)
    expect(buttons.map((b) => b.props['aria-current'])).toEqual([undefined, 'true'])
    expect(buttons.map((b) => String(b.props.className).includes('is-selected'))).toEqual([false, true])
    const html = renderToStaticMarkup(createElement(Workspace, props))
    expect(html).toContain('class="cz-agent is-selected" aria-current="true"')
    expect(html.match(/class="cz-agent is-selected"/g)).toHaveLength(1)
  })

  it('agente selecionado inexistente (removido ou de outro projeto): sem sessão, "Selecione um agente." e ninguém marcado', () => {
    const rows = adeAgentRows([...agents, agent('intruso', 'Intruso', 'projeto-outro-ficticio')], {}, CERRADO)
    expect(rows.map((row) => row.id)).toEqual(['lia', 'caio'])
    for (const missing of ['intruso', 'fantasma']) {
      expect(adeSession(rows.find((row) => row.id === missing), events, messages)).toBeUndefined()
      const props = buildWorkspaceProps(agents, missing, events, messages)
      const html = renderToStaticMarkup(createElement(Workspace, props))
      expect(html).toContain('<p class="cz-empty">Selecione um agente.</p>')
      expect(html).not.toContain('id="ade-session-title"')
      expect(agentButtons(props).every((b) => b.props['aria-current'] === undefined && !String(b.props.className).includes('is-selected'))).toBe(true)
    }
  })

  it('pedido de atenção de agente fora do roster não vira linha nem entra na fila do F8', () => {
    const rows = adeAgentRows(agents, { fantasma: gate(at(1)), lia: gate(at(2)) }, CERRADO)
    expect(rows.map((row) => row.id)).toEqual(['lia', 'caio'])
    expect(requestQueue(rows).map((item) => item.agentId)).toEqual(['lia'])
  })

  it('projectAttention a partir do log: aprovação decidida tira o agente da fila; a seleção não depende da fila', () => {
    const base: DomainEvent[] = [
      { id: 'p', type: 'project.created', projectId: CERRADO, actorId: 'h', correlationId: 'c', occurredAt: at(0), payload: { project: { id: CERRADO, name: 'Cerrado', goal: 'x', status: 'active', createdAt: at(0) } } },
      ...agents.map((a, i): DomainEvent => ({ id: `a${i}`, type: 'agent.created', projectId: CERRADO, actorId: 'h', correlationId: 'c', occurredAt: at(0), payload: { agent: a } })),
      { id: 't', type: 'task.created', projectId: CERRADO, actorId: 'h', correlationId: 'c', occurredAt: at(1), payload: { task: { id: 't-lia', projectId: CERRADO, title: 'T', objective: 'x', acceptanceCriteria: ['x'], dependencyIds: [], assigneeId: 'lia', status: 'in_review', artifactIds: [], executionIds: [], createdAt: at(1), updatedAt: at(1) } } },
      { id: 'x', type: 'execution.created', projectId: CERRADO, actorId: 'lia', correlationId: 'c', occurredAt: at(1), payload: { execution: { id: 'run-lia', projectId: CERRADO, taskId: 't-lia', kind: 'implementation', agentId: 'lia', provider: 'codex-cli', status: 'succeeded', attempt: 1 } } },
      { id: 'ap', type: 'approval.requested', projectId: CERRADO, actorId: 'maestro', correlationId: 'c', occurredAt: at(2), payload: { approval: { id: 'ap-lia', projectId: CERRADO, taskId: 't-lia', executionId: 'run-lia', status: 'pending', requestedBy: 'maestro', requestedAt: at(2) } } }
    ]
    const pending = adeAgentRows(agents, projectAttention(base), CERRADO)
    expect(requestQueue(pending).map((item) => [item.agentId, item.needsYou.approvalId])).toEqual([['lia', 'ap-lia']])
    const decided = [...base, { id: 'g', type: 'approval.granted', projectId: CERRADO, actorId: 'human', correlationId: 'c', occurredAt: at(3), payload: { approvalId: 'ap-lia', taskId: 't-lia', executionId: 'run-lia' } } as DomainEvent]
    const rows = adeAgentRows(agents, projectAttention(decided), CERRADO)
    expect(requestQueue(rows)).toEqual([])
    expect(rows.map((row) => row.id)).toContain('lia')
  })
})

describe('P1 · F8 só navega', () => {
  const deepFreeze = <T>(value: T): T => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value) } return value }

  it('percorrer e revalidar não altera linhas, fila nem pedidos (entradas congeladas, sem exceção)', () => {
    const rows = deepFreeze(adeAgentRows([agent('lia', 'Lia'), agent('caio', 'Caio')], { lia: gate(at(1)), caio: gate(at(2)) }, CERRADO))
    const snapshot = JSON.stringify(rows)
    const queue = deepFreeze(requestQueue(rows))
    let current: { key: string; order: string[] } | undefined
    const visited: string[] = []
    for (let i = 0; i < 4; i++) {
      const step = nextRequest(queue, false, current)
      if (step.kind !== 'item') throw new Error(step.kind)
      visited.push(step.item.agentId)
      current = { key: step.item.key, order: step.order }
    }
    expect(visited).toEqual(['lia', 'caio', 'lia', 'caio'])
    expect(revalidatePending(queue, current!)).toBeNull()
    expect(JSON.stringify(rows)).toBe(snapshot)
  })

  it('o passo devolvido é só navegação: agente, pedido e texto; a ação do pedido é apenas lida', () => {
    const queue = requestQueue(adeAgentRows([agent('lia', 'Lia')], { lia: gate(at(1)) }, CERRADO))
    const step = nextRequest(queue, false)
    expect(step.kind === 'item' && Object.keys(step).sort()).toEqual(['index', 'item', 'kind', 'only', 'order', 'text', 'total'])
    expect(step.kind === 'item' && step.item.needsYou).toEqual(gate(at(1)))
  })

  it('pedido some antes do foco e outro novo chega: segue ao sucessor da ordem vista, não ao recém-chegado', () => {
    const three = requestQueue(adeAgentRows([agent('a', 'Lia'), agent('b', 'Caio'), agent('c', 'Rui')], { a: gate(at(1)), b: gate(at(2)), c: gate(at(3)) }, CERRADO))
    const seen = { key: three[0].key, order: three.map((item) => item.key) }
    // Lia foi decidida antes do foco; um pedido novo (Bia, mais antigo) entrou no topo.
    const now = requestQueue(adeAgentRows([agent('b', 'Caio'), agent('c', 'Rui'), agent('n', 'Bia')], { b: gate(at(2)), c: gate(at(3)), n: gate(at(0)) }, CERRADO))
    expect(now.map((item) => item.agentId)).toEqual(['n', 'b', 'c'])
    expect(revalidatePending(now, seen)).toMatchObject({ kind: 'item', item: { agentId: 'b' }, index: 1, total: 3 })
  })
})

/** Main falso do terminal: uma sessão por worktree, conta assinaturas vivas e chamadas. */
function fakeMain(worktrees: KnownWorktree[]) {
  const calls: string[] = []
  const listeners = new Map<string, Set<(data: string) => void>>()
  const status = new Map<string, { state: 'running' } | { state: 'closed'; exitCode: number | null; message: string }>()
  let next = 1
  let release: (() => void) | undefined
  const bridge: TerminalBridge = {
    worktrees: async () => worktrees.map((w) => ({ ...w })),
    sessions: async () => [],
    open: async (input) => {
      const worktreeId = 'worktreeId' in input ? input.worktreeId : ''
      calls.push(`open:${worktreeId}`)
      if (release === undefined && hold) await new Promise<void>((resolve) => { release = resolve })
      const wt = worktrees.find((w) => w.id === worktreeId)
      if (!wt) return { error: 'worktree não encontrado' }
      if (wt.sessionId) return { sessionId: wt.sessionId, reused: true }
      wt.sessionId = `s${next++}`; status.set(wt.sessionId, { state: 'running' })
      return { sessionId: wt.sessionId, reused: false }
    },
    input: async () => { calls.push('input') },
    resize: async () => { calls.push('resize') },
    close: async (sessionId) => { calls.push(`close:${sessionId}`); status.set(sessionId, { state: 'closed', exitCode: 0, message: 'sessão encerrada (código 0)' }); for (const w of worktrees) if (w.sessionId === sessionId) w.sessionId = null },
    status: async (sessionId) => { calls.push(`status:${sessionId}`); return status.get(sessionId) ?? null },
    subscribe: (sessionId, listener) => {
      const set = listeners.get(sessionId) ?? new Set(); set.add(listener); listeners.set(sessionId, set)
      return () => set.delete(listener)
    }
  }
  let hold = false
  return {
    bridge, calls, listeners,
    live: (sessionId: string) => listeners.get(sessionId)?.size ?? 0,
    emit: (sessionId: string, data: string) => listeners.get(sessionId)?.forEach((listener) => listener(data)),
    holdOpen: () => { hold = true; release = undefined },
    releaseOpen: () => { hold = false; release?.() }
  }
}
const wts = (): KnownWorktree[] => [{ id: 'wt-cerrado', path: '/ficticio/cerrado', sessionId: null }, { id: 'wt-lia', path: '/ficticio/worktrees/lia', sessionId: null }]
const controller = (bridge: TerminalBridge, worktreeId: string, pollMs = 60_000) => {
  const out: string[] = []; const phases: TerminalPhase[] = []
  const ctl = new TerminalController(bridge, worktreeId, { write: (d) => out.push(d), clear: () => out.splice(0) }, (p) => phases.push(p), pollMs)
  return { ctl, out, phases }
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('P1 · ciclo do terminal (controlador sem DOM)', () => {
  it('abrir só por gesto: attach sem sessão viva não chama open; clique duplo enquanto abre cria um shell só', async () => {
    const main = fakeMain(wts())
    const { ctl, phases } = controller(main.bridge, 'wt-lia')
    await ctl.attach()
    expect(main.calls.filter((c) => c.startsWith('open'))).toEqual([])
    main.holdOpen()
    const first = ctl.open(); const second = ctl.open()
    expect(ctl.current).toEqual({ phase: 'opening' })
    main.releaseOpen(); await first; await second
    expect(main.calls.filter((c) => c.startsWith('open'))).toEqual(['open:wt-lia'])
    expect(phases.map((p) => p.phase)).toEqual(['opening', 'open'])
  })

  it('reusa a sessão viva do mesmo worktree: outro controlador (ou abrir de novo) liga no mesmo sessionId', async () => {
    const main = fakeMain(wts())
    const a = controller(main.bridge, 'wt-lia'); await a.ctl.open()
    await a.ctl.open()
    expect(main.calls.filter((c) => c.startsWith('open'))).toEqual(['open:wt-lia'])
    const b = controller(main.bridge, 'wt-lia'); await b.ctl.open()
    expect(b.ctl.current).toEqual({ phase: 'open', sessionId: 's1' })
    expect(main.calls.filter((c) => c.startsWith('open'))).toEqual(['open:wt-lia', 'open:wt-lia'])
  })

  it('trocar de agente e voltar não duplica assinatura: uma só por tela, a saída chega uma vez', async () => {
    const main = fakeMain(wts())
    const lia = controller(main.bridge, 'wt-lia'); await lia.ctl.open()
    expect(main.live('s1')).toBe(1)
    await lia.ctl.attach() // re-render com sessão viva: troca a assinatura, não soma
    expect(main.live('s1')).toBe(1)
    lia.ctl.detach() // selecionou Caio
    expect(main.live('s1')).toBe(0)
    const caio = controller(main.bridge, 'wt-cerrado'); await caio.ctl.attach()
    expect(main.live('s1')).toBe(0)
    caio.ctl.detach()
    const back = controller(main.bridge, 'wt-lia'); await back.ctl.attach() // voltou para Lia
    expect(main.live('s1')).toBe(1)
    main.emit('s1', 'UMA_VEZ')
    expect(back.out).toEqual(['UMA_VEZ'])
    expect(lia.out).toEqual([])
  })

  it('desmontar para a checagem periódica de status', async () => {
    vi.useFakeTimers()
    const main = fakeMain(wts())
    const { ctl } = controller(main.bridge, 'wt-lia', 1000)
    await ctl.open()
    await vi.advanceTimersByTimeAsync(1000)
    expect(main.calls.filter((c) => c.startsWith('status'))).toHaveLength(1)
    ctl.detach()
    await vi.advanceTimersByTimeAsync(5000)
    expect(main.calls.filter((c) => c.startsWith('status'))).toHaveLength(1)
  })

  it('fechar e "Abrir de novo": saída da sessão antiga não chega, teclas antes de reabrir não vão, a nova sessão recebe', async () => {
    const main = fakeMain(wts())
    const { ctl, out } = controller(main.bridge, 'wt-lia')
    await ctl.open(); await ctl.close()
    expect(ctl.current).toEqual({ phase: 'closed', message: 'sessão encerrada (código 0)' })
    expect(main.live('s1')).toBe(0)
    ctl.send('ls\r', 'key')
    expect(main.calls).not.toContain('input')
    await ctl.open()
    expect(ctl.current).toEqual({ phase: 'open', sessionId: 's2' })
    main.emit('s1', 'VELHA'); main.emit('s2', 'NOVA')
    expect(out).toEqual(['NOVA'])
  })

  it('erro ao abrir deixa tentar de novo; fechar fora de "open" não chama o Main', async () => {
    const list: KnownWorktree[] = []
    const main = fakeMain(list)
    const { ctl } = controller(main.bridge, 'wt-lia')
    await ctl.close()
    expect(main.calls).toEqual([])
    await ctl.open()
    expect(ctl.current).toEqual({ phase: 'error', message: 'worktree não encontrado' })
    list.push({ id: 'wt-lia', path: '/ficticio/worktrees/lia', sessionId: null })
    await ctl.open()
    expect(ctl.current).toEqual({ phase: 'open', sessionId: 's1' })
  })
})
