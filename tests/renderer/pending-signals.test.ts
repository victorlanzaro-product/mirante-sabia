import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import type { DomainEvent } from '../../src/shared/domain'
import { KanbanBoard } from '../../src/renderer/src/KanbanBoard'
import { Operations } from '../../src/renderer/src/Operations'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { taskReview } from '../../src/renderer/src/task-review-model'
import { requestNoticeSurvives } from '../../src/renderer/src/next-request'

// Fixtures fictícias: projeto "p-ficticio", agente "lia", uma tarefa na fila no modo de aprovação (sem política = pergunta).
const P = 'p-ficticio'
const at = '2026-12-14T10:00:00.000Z'
const ev = (type: DomainEvent['type'], payload: unknown): DomainEvent => ({ id: `ev-${type}`, type, actorId: 'human', payload: payload as Record<string, unknown>, projectId: P, correlationId: 'c', occurredAt: at })
const agentEvent = ev('agent.created', { agent: { id: 'lia', projectId: P, name: 'Lia', role: 'developer', runtime: 'codex-cli', status: 'idle' } })
const taskEvent = ev('task.created', { task: { id: 't', projectId: P, title: 'Tarefa t', objective: 't', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'lia', status: 'queued', artifactIds: [], executionIds: [], createdAt: at, updatedAt: at } })

const stateWith = (events: DomainEvent[]) => projectEvents(events)
const tasksOf = (state: ReturnType<typeof stateWith>) => ({ tasks: Object.values(state.tasks), agents: Object.values(state.agents), executions: Object.values(state.executions), approvals: Object.values(state.approvals) })

let store = tasksOf(stateWith([]))
vi.mock('../../src/renderer/src/store', () => ({
  useAppStore: () => ({ ...store, contexts: [], messages: [], policy: undefined })
}))

const noop = () => {}
const board = (state: ReturnType<typeof stateWith>, awaitingYou: number) => renderToStaticMarkup(createElement(KanbanBoard, {
  ...tasksOf(state), awaitingIntegrationTaskIds: [], awaitingYou, workspaceReady: true,
  onSelectTask: noop, onOpenAgentSession: noop, onStartTask: noop, onReviewTask: noop
}))
const activity = (state: ReturnType<typeof stateWith>, awaitingYou: number) => {
  store = tasksOf(state)
  return renderToStaticMarkup(createElement(Operations, { onSelectTask: noop, awaitingYou }))
}
const text = (html: string) => html.replace(/<[^>]+>/g, '')

describe('sinais iguais: a contagem de pedidos vem só da projeção operacional', () => {
  it('uma tarefa na fila, sem aprovação pendente: Quadro, Atividade e sino dizem 1', () => {
    const state = stateWith([agentEvent, taskEvent])
    const operational = projectOperational(state, { now: Date.parse(at), projectId: P })
    expect(operational.counters.awaitingYou).toBe(1)
    expect(operational.requests).toHaveLength(1)
    expect(Object.values(state.approvals)).toHaveLength(0)
    expect(text(board(state, operational.counters.awaitingYou))).toContain('1 esperando você')
    expect(text(activity(state, operational.counters.awaitingYou))).toContain('Esperando você1')
  })

  it('sem pedidos, os dois mostram 0 e o texto antigo some', () => {
    const state = stateWith([agentEvent])
    const operational = projectOperational(state, { now: Date.parse(at), projectId: P })
    expect(operational.counters.awaitingYou).toBe(0)
    expect(text(board(state, 0))).toContain('0 esperando você')
    const html = activity(state, 0)
    expect(text(html)).toContain('Esperando você0')
    expect(html).not.toContain('Gates pendentes')
  })
})

describe('aviso "Pedido não está mais pendente"', () => {
  const notice = { projectId: 'a', keys: ['k1', 'k2'] }
  it('some quando entra um pedido que não estava na fila', () => {
    expect(requestNoticeSurvives(notice, 'a', ['k1', 'k2', 'k3'])).toBe(false)
    expect(requestNoticeSurvives({ projectId: 'a', keys: [] }, 'a', ['k9'])).toBe(false)
  })
  it('some quando a pessoa troca de projeto', () => {
    expect(requestNoticeSurvives(notice, 'b', ['k1'])).toBe(false)
    expect(requestNoticeSurvives(notice, undefined, [])).toBe(false)
  })
  it('fica quando a fila só encolhe ou continua igual', () => {
    expect(requestNoticeSurvives(notice, 'a', ['k1'])).toBe(true)
    expect(requestNoticeSurvives(notice, 'a', [])).toBe(true)
    expect(requestNoticeSurvives(notice, 'a', ['k2', 'k1'])).toBe(true)
  })
})

describe('custo da tarefa nas telas', () => {
  const dev = { id: 'r1', projectId: P, taskId: 't', kind: 'implementation' as const, agentId: 'lia', provider: 'codex-cli' as const, attempt: 1, status: 'failed' as const, usage: { outputBytes: 0, outputLines: 0, estimatedCostUsd: 0.01 } }
  const reviewer = { ...dev, id: 'r2', kind: 'review' as const, status: 'succeeded' as const, usage: { outputBytes: 0, outputLines: 0, estimatedCostUsd: 0.0054 } }
  it('cartão do Quadro mostra o custo somado, sem apagar o resto do cartão', () => {
    const state = stateWith([agentEvent, taskEvent])
    const html = renderToStaticMarkup(createElement(KanbanBoard, {
      tasks: Object.values(state.tasks), agents: Object.values(state.agents), executions: [dev, reviewer], approvals: [], awaitingIntegrationTaskIds: [], awaitingYou: 1,
      workspaceReady: true, onSelectTask: noop, onOpenAgentSession: noop, onStartTask: noop, onReviewTask: noop
    }))
    expect(html).toContain('<p class="kanban-card-cost" title="Custo da tarefa">US$ 0,02</p>')
    expect(html).toContain(`aria-label="${state.tasks.t.title}: Escolher tarefa"`)
  })
  it('dados da revisão trazem Custo da tarefa', () => {
    const state = stateWith([agentEvent, taskEvent])
    const task = state.tasks.t
    const review = taskReview({ projectId: P, task, executions: [dev, reviewer], evidence: [], agents: Object.values(state.agents) })
    expect(review?.costLabel).toBe('US$ 0,02')
    expect(taskReview({ projectId: P, task, executions: [], evidence: [], agents: [] })?.costLabel).toBeUndefined()
  })
})
