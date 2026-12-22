import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import type { Agent, Execution, PolicyConfig, Task, UsageLimitPause } from '../../src/shared/domain'
import { createIpeEvents } from '../../src/renderer/src/demo-ipe'
import { buildKanbanCards, dispatchableTasks, filterKanbanCards, formatAgentLiveActivity, KANBAN_COLUMNS } from '../../src/renderer/src/kanban-model'
import { KanbanBoard, type KanbanBoardProps } from '../../src/renderer/src/KanbanBoard'

const noop = () => {}

// Guarda as props dos botões renderizados para acionar o clique sem DOM.
const buttons = vi.hoisted(() => [] as Array<{ children?: unknown; onClick?: () => void }>)
vi.mock('../../src/renderer/src/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/renderer/src/ui')>()
  return {
    ...original,
    Button: (props: Parameters<typeof original.Button>[0]) => {
      buttons.push(props as (typeof buttons)[number])
      return createElement(original.Button, props)
    }
  }
})
beforeEach(() => { buttons.length = 0 })

// Fixtures fictícias.
const at = '2026-12-17T10:00:00Z'
const agents: Agent[] = [
  { id: 'dev', projectId: 'p', name: 'Dev Fictício', role: 'developer', runtime: 'codex-cli', status: 'idle' },
  { id: 'consultor', projectId: 'p', name: 'Consultor Fictício', role: 'reviewer', runtime: 'codex-cli', status: 'idle' }
]
const fakeTask = (id: string, status: Task['status'], extra: Partial<Task> = {}): Task => ({
  id, projectId: 'p', title: `Tarefa ${id}`, objective: 'Fictícia', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev',
  status, artifactIds: [], executionIds: [], createdAt: at, updatedAt: at, ...extra
})
const fakeExecution = (id: string, kind: Execution['kind'], status: Execution['status'], extra: Partial<Execution> = {}): Execution => ({
  id, projectId: 'p', taskId: 't', agentId: 'dev', kind, provider: 'codex-cli', attempt: 1, status, ...extra
})
const cardsFor = (tasks: Task[], executions: Execution[] = [], awaitingIntegrationTaskIds: string[] = [], usageLimits?: Partial<Record<Agent['runtime'], UsageLimitPause>>) =>
  buildKanbanCards({ tasks, agents, executions, approvals: [], awaitingIntegrationTaskIds, usageLimits, now: Date.parse(at) })

describe('Kanban do squad · colunas, atividade viva e filtros', () => {
  it('mantém tarefa pausada na Fila, sem ação própria de retomar nem despacho em lote', () => {
    const task = fakeTask('t', 'queued', { executionIds: ['e-limit'] })
    const cancelled = fakeExecution('e-limit', 'implementation', 'cancelled', { error: 'Pausada: limite de uso' })
    const card = cardsFor([task], [cancelled], [], { 'codex-cli': { pausedAt: at, message: 'limite de uso' } })[0]
    expect(card).toMatchObject({ column: 'backlog', paused: { toolName: 'Codex' }, statusLabel: 'Pausada · Codex' })
    expect(card.actionLabel).not.toMatch(/Tentar/)
    expect(dispatchableTasks([card])).toEqual([])
  })

  it.each([
    { status: 'draft', awaiting: false, column: 'backlog', actionKind: 'start', actionLabel: 'Começar' },
    { status: 'queued', awaiting: false, column: 'backlog', actionKind: 'start', actionLabel: 'Começar' },
    { status: 'in_progress', awaiting: false, column: 'developing', actionKind: 'open_session', actionLabel: 'Abrir sessão' },
    { status: 'in_review', awaiting: false, column: 'reviewing', actionKind: 'open_session', actionLabel: 'Abrir sessão' },
    { status: 'awaiting_human', awaiting: false, column: 'needs_you', actionKind: 'review', actionLabel: 'Revisar' },
    { status: 'failed', awaiting: false, column: 'needs_you', actionKind: 'retry', actionLabel: 'Tentar de novo' },
    { status: 'completed', awaiting: true, column: 'needs_you', actionKind: 'review', actionLabel: 'Integrar' },
    { status: 'completed', awaiting: false, column: 'done', actionKind: 'review', actionLabel: 'Ver entrega' }
  ] as const)('$status (aguardando integração: $awaiting) fica em $column com a ação $actionLabel', ({ status, awaiting, column, actionKind, actionLabel }) => {
    const [card] = cardsFor([fakeTask('t', status)], [], awaiting ? ['t'] : [])
    expect(card).toMatchObject({ column, actionKind, actionLabel, awaitingIntegration: awaiting, isBlockedByDeps: false })
  })

  it('marca como bloqueada só a tarefa da fila com dependência não concluída', () => {
    const cards = cardsFor([
      fakeTask('base', 'in_progress'),
      fakeTask('pronta', 'completed'),
      fakeTask('bloqueada', 'queued', { dependencyIds: ['base', 'pronta'] }),
      fakeTask('rascunho', 'draft', { dependencyIds: ['base'] }),
      fakeTask('liberada', 'queued', { dependencyIds: ['pronta'] }),
      fakeTask('falhou', 'failed')
    ])
    expect(cards.filter((card) => card.isBlockedByDeps).map((card) => card.task.id)).toEqual(['bloqueada', 'rascunho'])
    expect(cards.find((card) => card.task.id === 'bloqueada')).toMatchObject({
      column: 'backlog', pendingDependencies: 1, liveActivity: 'Aguardando 1 dependência(s)'
    })
    expect(filterKanbanCards(cards, { quick: 'blocked', agentId: '', query: '' }).map((card) => card.task.id)).toEqual(['bloqueada', 'rascunho', 'falhou'])
  })

  it('mantém o motivo da falha quando uma consulta ou um planejamento vem depois', () => {
    const task = fakeTask('t', 'failed', { executionIds: ['impl', 'consulta', 'plano'] })
    const failed = fakeExecution('impl', 'implementation', 'failed', { error: 'Compilação quebrou' })
    const finished = [failed, fakeExecution('consulta', 'consultation', 'succeeded', { agentId: 'consultor' }), fakeExecution('plano', 'planning', 'failed', { error: 'Plano recusado' })]
    expect(cardsFor([task], finished)[0].liveActivity).toBe('Compilação quebrou')

    const consulting = [failed, fakeExecution('consulta', 'consultation', 'running', { agentId: 'consultor' })]
    expect(cardsFor([task], consulting)[0]).toMatchObject({ liveActivity: 'Compilação quebrou', agentId: 'dev', isRunning: false })
  })

  it('escolhe a última execução pela ordem de task.executionIds, não pela ordem da lista', () => {
    const task = fakeTask('t', 'failed', { executionIds: ['primeira', 'segunda'] })
    const [card] = cardsFor([task], [
      fakeExecution('segunda', 'implementation', 'failed', { error: 'Erro atual' }),
      fakeExecution('primeira', 'implementation', 'failed', { error: 'Erro antigo' })
    ])
    expect(card.liveActivity).toBe('Erro atual')
  })

  const renderBoard = (tasks: Task[], onDispatchBatch: (tasks: Task[]) => void, extra: Partial<KanbanBoardProps> = {}) => renderToStaticMarkup(createElement(KanbanBoard, {
    tasks, agents, executions: [], approvals: [], awaitingIntegrationTaskIds: [], awaitingYou: 0, workspaceReady: true,
    onSelectTask: noop, onOpenAgentSession: noop, onStartTask: noop, onReviewTask: noop, onDispatchBatch, ...extra
  }))

  // Marcação de cada cartão, pelo título da tarefa.
  const cardHtml = (html: string, id: string) => (html.match(/<article[\s\S]*?<\/article>/g) ?? []).find((card) => card.includes(`>Tarefa ${id} `))!
  const footButtons = (card: string) => [...card.matchAll(/<button[^>]*ui-button[^>]*>([\s\S]*?)<\/button>/g)].map((match) => match[1])

  it('só o cartão que espera a pessoa tem botão; os outros abrem pelo cartão inteiro', () => {
    const html = renderBoard([
      fakeTask('fila', 'queued'), fakeTask('fazendo', 'in_progress'), fakeTask('lendo', 'in_review'),
      fakeTask('pronta', 'awaiting_human'), fakeTask('falhou', 'failed'), fakeTask('fim', 'completed')
    ], noop)
    expect(['fila', 'fazendo', 'lendo', 'pronta', 'falhou', 'fim'].map((id) => footButtons(cardHtml(html, id))))
      .toEqual([[], [], [], ['Revisar'], ['Tentar de novo'], []])
    for (const [id, verb] of [['fila', 'Escolher tarefa'], ['fazendo', 'Abrir sessão'], ['lendo', 'Abrir sessão'], ['pronta', 'Abrir revisão'], ['falhou', 'Abrir sessão'], ['fim', 'Ver entrega']])
      expect(cardHtml(html, id)).toContain(`aria-label="Tarefa ${id}: ${verb}"`)
  })

  it('Começar aparece só no cartão da fila escolhido', () => {
    const html = renderBoard([fakeTask('a', 'queued'), fakeTask('b', 'queued')], noop, { selectedTaskId: 'b' })
    expect([footButtons(cardHtml(html, 'a')), footButtons(cardHtml(html, 'b'))]).toEqual([[], ['Começar']])
  })

  it('a ação principal é uma só: o primeiro cartão que espera você ou, sem ele, Nova tarefa', () => {
    const primaries = (html: string) => [...html.matchAll(/<button[^>]*(?:ui-button--primary|is-primary)[^>]*>([\s\S]*?)<\/button>/g)].map((match) => match[1])
    expect(primaries(renderBoard([fakeTask('a', 'awaiting_human'), fakeTask('b', 'failed')], noop, { onToggleNewTask: noop }))).toEqual(['Revisar'])
    expect(primaries(renderBoard([fakeTask('a', 'queued')], noop, { onToggleNewTask: noop, selectedTaskId: 'a' }))).toEqual(['+ Nova tarefa'])
  })

  it('fonte de código só no comando ou caminho, nunca no título nem na frase', () => {
    const working: Agent = { ...agents[0], status: 'working', currentActivity: { kind: 'tool_started', tool: 'shell', target: '', command: 'npm test', since: at, executionId: 'e' } }
    const html = renderToStaticMarkup(createElement(KanbanBoard, {
      tasks: [fakeTask('t', 'in_progress', { executionIds: ['e'] })], agents: [working], executions: [fakeExecution('e', 'implementation', 'running')],
      approvals: [], awaitingIntegrationTaskIds: [], awaitingYou: 0,
      onSelectTask: noop, onOpenAgentSession: noop, onStartTask: noop, onReviewTask: noop
    }))
    expect(html).toContain('Executando <code>npm test</code>')
    const css = readFileSync('src/renderer/src/kanban.css', 'utf8')
    expect([...css.matchAll(/([^{}]+)\{[^{}]*--font-mono[^{}]*\}/g)].map((match) => match[1].trim())).toEqual(['.kanban-card-activity code'])
  })

  it('o cartão tem uma superfície só, sem borda junto do fundo', () => {
    const css = readFileSync('src/renderer/src/kanban.css', 'utf8')
    const rule = (selector: string) => css.match(new RegExp(`\\n${selector.replace('.', '\\.')} \\{([^}]*)\\}`))![1]
    expect(rule('.kanban-card')).toMatch(/background:/)
    for (const selector of ['.kanban-card', '.kanban-card-foot', '.kanban-column']) expect(rule(selector)).not.toMatch(/border(-top|-bottom)?:/)
    for (const selector of ['.kanban-column', '.kanban-card-activity']) expect(rule(selector)).not.toMatch(/background:/)
  })

  it('conta e despacha só as tarefas da fila sem bloqueio nem falha', () => {
    const onDispatchBatch = vi.fn()
    const html = renderBoard([
      fakeTask('a', 'queued'),
      fakeTask('b', 'queued'),
      fakeTask('bloqueada', 'queued', { dependencyIds: ['a'] }),
      fakeTask('rascunho', 'draft'),
      fakeTask('falhou', 'failed')
    ], onDispatchBatch)
    expect(html).toContain('Começar todas (2)')

    buttons.find((button) => [button.children].flat().join('').startsWith('Começar todas'))?.onClick?.()
    expect(onDispatchBatch).toHaveBeenCalledTimes(1)
    expect(onDispatchBatch.mock.calls[0][0].map((task: Task) => task.id)).toEqual(['a', 'b'])
  })

  it('não oferece o lote quando só uma tarefa está pronta de fato', () => {
    expect(renderBoard([
      fakeTask('a', 'queued'),
      fakeTask('bloqueada', 'queued', { dependencyIds: ['a'] }),
      fakeTask('falhou', 'failed')
    ], noop)).not.toContain('Começar todas')
  })

  it('conta na pílula toda execução que ocupa vaga no limite, inclusive consulta e planejamento', () => {
    const html = renderToStaticMarkup(createElement(KanbanBoard, {
      tasks: [fakeTask('t', 'in_progress', { executionIds: ['impl', 'consulta-1', 'consulta-2', 'antiga'] })],
      agents,
      executions: [
        fakeExecution('impl', 'implementation', 'running'),
        fakeExecution('consulta-1', 'consultation', 'starting', { agentId: 'consultor' }),
        fakeExecution('consulta-2', 'consultation', 'queued', { agentId: 'consultor' }),
        fakeExecution('plano', 'planning', 'running', { taskId: 'sem-card' }),
        fakeExecution('antiga', 'implementation', 'failed')
      ],
      approvals: [], awaitingIntegrationTaskIds: [], awaitingYou: 0,
      policy: { id: 'policy:p', projectId: 'p', rules: {} as PolicyConfig['rules'], limits: { timeoutMinutes: 30, maxConcurrentExecutions: 6, consecutiveFailureLimit: 3 }, updatedAt: at },
      onSelectTask: noop, onOpenAgentSession: noop, onStartTask: noop, onReviewTask: noop
    }))
    expect(html).toContain('Execuções ativas <strong>4</strong>')
    expect(html).toContain('limite configurado <strong>6</strong>')
    expect(html).not.toContain('4/6')
  })

  it('formata atividade viva do agente em linguagem legível de operação', () => {
    expect(formatAgentLiveActivity({
      id: 'dev', projectId: 'p', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working',
      currentActivity: { kind: 'tool_started', tool: 'edit', target: 'src/App.tsx', since: '2026-12-17T10:00:00Z', executionId: 'e1' }
    })).toBe('Editando src/App.tsx')

    expect(formatAgentLiveActivity({
      id: 'dev', projectId: 'p', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working',
      currentActivity: { kind: 'thinking', tool: 'other', target: '', since: '2026-12-17T10:00:00Z', executionId: 'e1' }
    })).toBe('Analisando o próximo passo…')
  })

  it('filtra cards por estado rápido, agente e busca textual sem depender de acento', () => {
    const state = projectEvents(createIpeEvents())
    const cards = buildKanbanCards({
      tasks: Object.values(state.tasks),
      agents: Object.values(state.agents),
      executions: Object.values(state.executions),
      approvals: Object.values(state.approvals),
      awaitingIntegrationTaskIds: []
    })

    const onlyNeedsYou = filterKanbanCards(cards, { quick: 'needs_you', agentId: '', query: '' })
    expect(onlyNeedsYou.every((card) => card.column === 'needs_you')).toBe(true)

    const firstAgentId = cards[0].agentId
    const byAgent = filterKanbanCards(cards, { quick: 'all', agentId: firstAgentId, query: '' })
    expect(byAgent.length).toBeGreaterThan(0)
    expect(byAgent.every((card) => card.agentId === firstAgentId)).toBe(true)

    expect(filterKanbanCards(cards, { quick: 'all', agentId: '', query: 'termo-inexistente-xyz' })).toEqual([])
  })

  it('renderiza as 5 colunas claras, resumo compacto e controles de filtro', () => {
    const state = projectEvents(createIpeEvents())
    const html = renderToStaticMarkup(createElement(KanbanBoard, {
      tasks: Object.values(state.tasks),
      agents: Object.values(state.agents),
      executions: Object.values(state.executions),
      approvals: Object.values(state.approvals),
      awaitingIntegrationTaskIds: [], awaitingYou: 0,
      workspaceReady: true,
      onSelectTask: noop,
      onOpenAgentSession: noop,
      onStartTask: noop,
      onReviewTask: noop,
      onToggleNewTask: noop
    }))

    for (const column of KANBAN_COLUMNS) expect(html).toContain(column.title)
    expect(html).toContain('Todos os agentes')
    expect(html).toContain('Buscar tarefa ou atividade')
    expect(html).toContain('+ Nova tarefa')
  })

  it('mostra o resumo como texto nomeado e reserva botões para os filtros', () => {
    const state = projectEvents(createIpeEvents())
    const html = renderToStaticMarkup(createElement(KanbanBoard, {
      tasks: Object.values(state.tasks), agents: Object.values(state.agents), executions: Object.values(state.executions),
      approvals: Object.values(state.approvals), awaitingIntegrationTaskIds: [], awaitingYou: 0, workspaceReady: true,
      onSelectTask: noop, onOpenAgentSession: noop, onStartTask: noop, onReviewTask: noop
    }))
    expect(html).not.toContain('kanban-pill')
    expect(html).toContain('Execuções ativas')
    expect(html).toContain('limite configurado')
    expect(html).toContain('no total')
    // Só os quatro filtros rápidos têm estado selecionado; "Todas" começa marcado.
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3)
    expect(html).toMatch(/aria-pressed="true"[^>]*>Todas</)
    expect(html).not.toContain('Limpar filtros')
  })

  it('limpar os filtros devolve exatamente os resultados sem filtro', () => {
    const state = projectEvents(createIpeEvents())
    const cards = buildKanbanCards({
      tasks: Object.values(state.tasks), agents: Object.values(state.agents), executions: Object.values(state.executions),
      approvals: Object.values(state.approvals), awaitingIntegrationTaskIds: []
    })
    const cleared = { quick: 'all', agentId: '', query: '' } as const
    const ids = (list: typeof cards) => list.map((card) => card.task.id)
    expect(ids(filterKanbanCards(cards, cleared))).toEqual(ids(cards))
    for (const quick of ['needs_you', 'active', 'blocked'] as const) {
      const filtered = filterKanbanCards(cards, { quick, agentId: cards[0].agentId, query: 'a' })
      expect(filtered.length).toBeLessThanOrEqual(cards.length)
      expect(ids(filterKanbanCards(cards, cleared))).toEqual(ids(cards))
    }
    // Em andamento = desenvolvimento + revisão.
    expect(filterKanbanCards(cards, { ...cleared, quick: 'active' }).every((card) => card.column === 'developing' || card.column === 'reviewing')).toBe(true)
  })
})
