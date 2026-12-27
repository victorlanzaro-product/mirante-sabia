// Testes de entrada da tela Trabalho (Melhoria 1): estado inicial do Mirante, deduplicação do composer e Explorador.
// Fixtures fictícias: projeto "Cerrado (fictício)", agentes "Mirante" e "Capivara".
import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, DomainEvent } from '../../src/shared/domain'
import { projectEvents } from '../../src/core/projector'
import { projectOperational, type OperationalRequest } from '../../src/renderer/src/operational-projection'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { Workspace, type WorkAgent, type WorkspaceProps } from '../../src/renderer/src/cerrado/Workspace'
import type { ChangedFile } from '../../src/renderer/src/cerrado/session-model'
import type { UiState } from '../../src/renderer/src/ui'
import { PrepareProjectCard } from '../../src/renderer/src/cerrado/PrepareProjectCard'

const PROJECT_ID = 'projeto-entrada-ficticio'
const AT = '2026-12-16T10:00:00.000Z'

const fixtureAgents: Agent[] = [
  { id: 'maestro', projectId: PROJECT_ID, name: 'Mirante', role: 'maestro', runtime: 'codex-cli', status: 'idle' },
  { id: 'capivara', projectId: PROJECT_ID, name: 'Capivara', role: 'developer', runtime: 'codex-cli', status: 'idle' }
]

const fixtureEvents: DomainEvent[] = [
  {
    id: 'ev-project',
    type: 'project.created',
    projectId: PROJECT_ID,
    actorId: 'human',
    correlationId: 'corr-1',
    occurredAt: AT,
    payload: { project: { id: PROJECT_ID, name: 'Cerrado (fictício)', goal: 'Fixture de usabilidade', status: 'active', createdAt: AT } }
  },
  ...fixtureAgents.map((agent, index): DomainEvent => ({
    id: `ev-agent-${index}`,
    type: 'agent.created',
    projectId: PROJECT_ID,
    actorId: 'human',
    correlationId: 'corr-1',
    occurredAt: AT,
    payload: { agent }
  }))
]

const state = projectEvents(fixtureEvents)
const projection = projectOperational(state, { now: Date.parse(AT), projectId: PROJECT_ID })
const cast = castFor(fixtureEvents, fixtureAgents, PROJECT_ID)
const byId = new Map(projection.agents.map((item) => [item.id, item]))
const workAgents: WorkAgent[] = cast.flatMap((member) => {
  const item = byId.get(member.agentId)
  return item ? [{ id: item.id, name: item.name, state: item.state as UiState, reason: item.reason, member, requests: projection.requests.filter((r) => r.agentId === item.id) }] : []
})

const noop = () => {}

function buildProps(overrides: Partial<WorkspaceProps> = {}): WorkspaceProps {
  return {
    mode: 'ade',
    demo: false,
    agents: workAgents,
    selectedAgentId: 'maestro',
    onSelectAgent: noop,
    onOpenSession: noop,
    onStartMiranteConversation: noop,
    requests: [],
    onOpenRequest: noop,
    nextRequestControl: null,
    timeline: [],
    files: [],
    terminal: null,
    projection,
    miranteMessages: [],
    draft: '',
    onDraft: noop,
    onSend: noop,
    canSend: true,
    busy: false,
    onMiranteSend: noop,
    onDrawer: noop,
    usage: [],
    ...overrides
  }
}

function expandWorkspace(props: WorkspaceProps, onStateSet: (initial: unknown, value: unknown) => void = () => {}): ReactElement<Record<string, unknown>>[] {
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const previous = internals.H
  internals.H = {
    useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, (value: unknown) => onStateSet(typeof init === 'function' ? (init as () => unknown)() : init, value)],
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

describe('ponto de entrada na tela Trabalho', () => {
  it('mantém só uma ação principal no cartão do Escritório com vários pedidos do mesmo agente', () => {
    const request = (id: string): OperationalRequest => ({
      id, kind: 'delivery_approval', reason: 'ready_to_run', agentId: 'capivara', taskId: id,
      since: AT, target: { type: 'approval', approvalId: id }, targetId: id, label: 'Revisar entrega', needsYou: 'delivery_ready'
    })
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({
      mode: 'office',
      selectedAgentId: 'capivara',
      agents: workAgents.map((agent) => agent.id === 'capivara' ? {
        ...agent,
        state: 'delivery_ready',
        requests: [request('pedido-1'), request('pedido-2')]
      } : agent)
    })))
    const card = html.match(/<aside class="cz-desk-session"[\s\S]*?<\/aside>/)?.[0] ?? ''
    const primaries = [...card.matchAll(/<button\b[^>]*class="[^"]*\bis-primary\b/g)]
    expect(primaries).toHaveLength(1)
    expect(card.match(/Revisar entrega/g)).toHaveLength(2)
  })

  it('exibe bloco de boas-vindas do Mirante, 3 sugestões clicáveis e placeholder convidativo quando a conversa está vazia', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({ selectedAgentId: 'maestro' })))
    expect(html).toContain('class="cz-start-here"')
    expect(html).toContain('Me diga o que você precisa')
    expect(html).toContain('Descreva o resultado esperado. O Mirante organiza o plano e coordena o time.')
    expect(html).toContain('placeholder="Me diga o que você precisa..."')
    expect(html).not.toContain('Nada registrado para Mirante ainda.')

    const onDraft = vi.fn()
    const elements = expandWorkspace(buildProps({ selectedAgentId: 'maestro', onDraft }))
    const chips = elements.filter((el) => el.type === 'button' && String(el.props.className ?? '').split(' ').includes('cz-chip'))
    expect(chips).toHaveLength(3)
    ;(chips[0].props.onClick as () => void)()
    expect(onDraft).toHaveBeenCalledWith('Explique a estrutura deste projeto')
  })

  it('mantém estado vazio simples para agentes comuns sem histórico', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({ selectedAgentId: 'capivara' })))
    expect(html).not.toContain('class="cz-start-here"')
    expect(html).toContain('Nada registrado para Capivara ainda.')
    expect(html).toContain('placeholder="Mensagem para Capivara..."')
  })

  it('abre a sessão de agente no Terminal quando essa é a preferência, sem enviar uma instrução', () => {
    const send = vi.fn()
    const select = vi.fn()
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({
      selectedAgentId: 'capivara',
      conversationMode: 'terminal',
      agentHasTask: true,
      agentWorking: true,
      draft: 'Mensagem fictícia preservada',
      onSend: send,
      onSelectAgent: select,
      terminal: createElement('p', null, 'Sessão fictícia do terminal')
    })))

    expect(html).toContain('Sessão fictícia do terminal')
    expect(html).not.toContain('Enviar uma orientação interrompe')
    expect(send).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
  })

  it('avisa antes do envio no Chat e oferece Terminal sem enviar ou cancelar a execução', () => {
    const send = vi.fn()
    const openSession = vi.fn()
    const stateChanges: unknown[] = []
    const props = buildProps({
      selectedAgentId: 'capivara',
      conversationMode: 'terminal',
      agentHasTask: true,
      agentWorking: true,
      onSend: send,
      onOpenSession: openSession
    })
    const html = renderToStaticMarkup(createElement(Workspace, { ...props, conversationMode: 'chat' }))
    expect(html).toContain('Enviar uma orientação interrompe a execução de “esta tarefa”.')
    expect(html).toContain('Abrir terminal')

    const elements = expandWorkspace({ ...props, conversationMode: 'chat' }, (_initial, value) => stateChanges.push(value))
    const terminalButton = elements.find((element) => element.type === 'button' && element.props.children === 'Abrir terminal')
    expect(terminalButton).toBeDefined()
    ;(terminalButton?.props.onClick as () => void)()
    expect(stateChanges).toContain('terminal')
    expect(send).not.toHaveBeenCalled()
    expect(openSession).not.toHaveBeenCalled()
  })

  it('mostra a tarefa destinatária e só avisa quando a execução dela será interrompida', () => {
    const activeTask = renderToStaticMarkup(createElement(Workspace, buildProps({
      selectedAgentId: 'capivara',
      agentHasTask: true,
      agentWorking: true,
      selectedTaskTitle: 'Atualizar a tela de entrada',
      conversationMode: 'chat'
    })))
    expect(activeTask).toContain('Mensagem destinada à tarefa:')
    expect(activeTask).toContain('Atualizar a tela de entrada')
    expect(activeTask).toContain('Enviar uma orientação interrompe a execução de “Atualizar a tela de entrada”.')

    const otherTask = renderToStaticMarkup(createElement(Workspace, buildProps({
      selectedAgentId: 'capivara',
      agentHasTask: true,
      agentWorking: false,
      selectedTaskTitle: 'Rever o texto de boas-vindas',
      conversationMode: 'chat'
    })))
    expect(otherTask).toContain('Mensagem destinada à tarefa:')
    expect(otherTask).toContain('Rever o texto de boas-vindas')
    expect(otherTask).not.toContain('Enviar uma orientação interrompe')
  })

  it('explica o estado sem tarefa e não mostra um campo de mensagem sem ação', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({
      selectedAgentId: 'capivara',
      agentHasTask: false,
      conversationMode: 'chat'
    })))
    expect(html).toContain('Este agente ainda não tem uma tarefa.')
    expect(html).toContain('Peça ao Mirante para criar ou atribuir uma')
    expect(html).toContain('Abrir terminal')
    expect(html).not.toContain('placeholder="Mensagem para Capivara..."')
  })

  it('explica a falta de tarefa mesmo quando a preferência abre o Terminal', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({
      selectedAgentId: 'capivara',
      agentHasTask: false,
      conversationMode: 'terminal',
      terminal: createElement('p', null, 'Sessão fictícia do terminal')
    })))
    expect(html).toContain('Sessão fictícia do terminal')
    expect(html).toContain('Este agente ainda não tem uma tarefa.')
    expect(html).toContain('Falar com o Mirante')
    expect(html).not.toContain('placeholder="Mensagem para Capivara..."')
  })

  it('oculta o painel duplicado Sessão do Mirante quando o Mirante já está selecionado no centro', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({ selectedAgentId: 'maestro' })))
    expect(html).not.toContain('Sessão do Mirante')
    expect(html).not.toContain('id="mirante-message"')
    expect(html).toContain('id="agent-message"')
  })

  it('mantém o painel Sessão do Mirante na coluna direita quando outro agente está selecionado', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({ selectedAgentId: 'capivara' })))
    expect(html).toContain('Sessão do Mirante')
    expect(html).toContain('id="mirante-message"')
    expect(html).toContain('id="agent-message"')
  })

  it('dá espaço às boas-vindas no centro quando a pessoa ainda não tem projeto nem agentes', () => {
    const html = renderToStaticMarkup(createElement(Workspace, buildProps({
      agents: [],
      selectedAgentId: '',
      firstRunWelcome: true,
      miranteIntro: () => createElement('p', null, 'Nenhum projeto está aberto. Escolha uma pasta Git.')
    })))
    expect(html).toContain('Nenhum projeto está aberto. Escolha uma pasta Git.')
    expect(html).not.toContain('Selecione um agente.')
    expect(html).not.toContain('Sessão do Mirante')
  })

  it('inicia o Explorador recolhido quando não há arquivos alterados e aberto quando há arquivos', () => {
    const emptyHtml = renderToStaticMarkup(createElement(Workspace, buildProps({ files: [] })))
    expect(emptyHtml).toContain('class="cz-explorer is-closed"')
    expect(emptyHtml).toContain('aria-expanded="false"')

    const changedFile: ChangedFile = {
      path: 'src/exemplo-ficticio.ts',
      added: 3,
      removed: 1,
      lines: [{ kind: 'added', text: '+export const exemplo = true' }]
    }
    const filledHtml = renderToStaticMarkup(createElement(Workspace, buildProps({ files: [changedFile] })))
    expect(filledHtml).not.toContain('class="cz-explorer is-closed"')
    expect(filledHtml).toContain('exemplo-ficticio.ts')
  })
})

describe('Preparar projeto na tela Trabalho (projeto novo)', () => {
  const card = createElement(PrepareProjectCard, { draft: { provider: 'codex-cli', model: '', verificationCommand: '', autonomy: 'approval' }, readyTools: ['codex-cli'], hasTestSuggestion: false, busy: false, onChange: noop, onSubmit: noop })
  const intro = () => createElement('p', { className: 'intro-ficticia' }, 'Boas-vindas fictícias')
  const unprepared = (overrides: Partial<WorkspaceProps> = {}) => buildProps({ unprepared: true, prepareCard: card, miranteIntro: intro, ...overrides })
  const render = (props: WorkspaceProps) => renderToStaticMarkup(createElement(Workspace, props))
  const cards = (html: string) => html.split('class="cz-welcome cz-prepare"').length - 1
  const buttons = (html: string) => html.split('class="cz-prepare-open"').length - 1
  const message = { id: 'm1', from: 'human' as const, body: 'Oi, Mirante', occurredAt: AT }

  it('projeto novo com o Mirante selecionado mostra o cartão no centro, uma vez, sem o bloco Me diga o que você precisa', () => {
    const html = render(unprepared())
    expect(cards(html)).toBe(1)
    expect(buttons(html)).toBe(0)
    expect(html).not.toContain('Me diga o que você precisa</h3>')
    expect(html).not.toContain('cz-start-here')
    const centerEnd = html.indexOf('<aside class="cz-right"')
    expect(html.indexOf('cz-prepare')).toBeLessThan(centerEnd)
    expect(html.indexOf('Boas-vindas fictícias')).toBeLessThan(html.indexOf('cz-prepare'))
    expect(html).toContain('id="agent-message"')
  })

  it('com conversa existente o cartão aparece antes das mensagens', () => {
    const html = render(unprepared({ timeline: [{ kind: 'message', id: 'm1', from: 'human', body: 'Oi, Mirante', occurredAt: AT } as WorkspaceProps['timeline'][number]] }))
    expect(cards(html)).toBe(1)
    expect(html.indexOf('cz-prepare')).toBeLessThan(html.indexOf('Oi, Mirante'))
    void message
  })

  it('Trabalho com outro agente selecionado: só o botão na coluna direita, sem o cartão', () => {
    const html = render(unprepared({ mode: 'ade', selectedAgentId: 'capivara' }))
    expect(cards(html)).toBe(0)
    expect(buttons(html)).toBe(1)
    expect(html.indexOf('cz-prepare-open')).toBeGreaterThan(html.indexOf('<aside class="cz-right"'))
  })

  it('o botão seleciona o Mirante e abre a conversa', () => {
    const onSelectAgent = vi.fn()
    const open = expandWorkspace(unprepared({ selectedAgentId: 'capivara', onSelectAgent })).find((el) => el.type === 'button' && el.props.className === 'cz-prepare-open')
    ;(open?.props.onClick as () => void)()
    expect(onSelectAgent).toHaveBeenCalledWith('maestro')
  })

  it('Escritório: o botão aparece na cena e leva à conversa do Mirante', () => {
    const onStartMiranteConversation = vi.fn()
    const props = unprepared({ mode: 'office', onStartMiranteConversation })
    const html = render(props)
    expect(buttons(html)).toBe(1)
    expect(cards(html)).toBe(0)
    const open = expandWorkspace(props).find((el) => el.type === 'button' && el.props.className === 'cz-prepare-open')
    ;(open?.props.onClick as () => void)()
    expect(onStartMiranteConversation).toHaveBeenCalledWith('maestro')
  })

  it('projeto preparado e demonstração não mostram cartão nem botão', () => {
    for (const props of [buildProps(), buildProps({ selectedAgentId: 'capivara' }), buildProps({ mode: 'office' }), unprepared({ demo: true })]) {
      const html = render(props)
      expect(cards(html)).toBe(0)
      expect(buttons(html)).toBe(0)
    }
  })

  it('atalhos no centro preenchem o campo do centro', () => {
    const onDraft = vi.fn()
    const fill = vi.fn()
    const props = unprepared({ onDraft, miranteIntro: (fillDraft) => { fill.mockImplementation(fillDraft); return intro() } })
    render(props)
    fill('texto')
    expect(onDraft).toHaveBeenCalledWith('texto')
  })
})
