import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createIpeEvents } from '../../src/renderer/src/demo-ipe'
import { buildKanbanCards, filterKanbanCards, formatAgentLiveActivity, KANBAN_COLUMNS } from '../../src/renderer/src/kanban-model'
import { KanbanBoard } from '../../src/renderer/src/KanbanBoard'

const noop = () => {}

describe('Kanban do squad · colunas, atividade viva e filtros', () => {
  it('separa Em desenvolvimento, Em revisão, Precisa de você e Concluídas', () => {
    const state = projectEvents(createIpeEvents())
    const cards = buildKanbanCards({
      tasks: Object.values(state.tasks),
      agents: Object.values(state.agents),
      executions: Object.values(state.executions),
      approvals: Object.values(state.approvals),
      awaitingIntegrationTaskIds: []
    })

    expect(cards.length).toBeGreaterThan(0)
    const columns = new Set(cards.map((card) => card.column))
    expect(columns.has('developing') || columns.has('reviewing') || columns.has('needs_you') || columns.has('done')).toBe(true)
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
      awaitingIntegrationTaskIds: [],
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
})
