import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import type { DomainEvent, ProviderId, UsageLimitPause } from '../../src/shared/domain'
import { UsageLimitNotice } from '../../src/renderer/src/UsageLimitNotice'
import { pausedTaskReviewText, pausedTaskUsageLimit, usageLimitView } from '../../src/renderer/src/usage-limit-model'
import { projectOperational } from '../../src/renderer/src/operational-projection'

const now = Date.parse('2026-12-20T15:00:00-03:00')
const pause = (resetsAt?: string): UsageLimitPause => ({ pausedAt: new Date(now).toISOString(), ...(resetsAt ? { resetsAt } : {}), message: 'limite de uso' })
const originalTimezone = process.env.TZ

describe('aviso de pausa por limite de uso', () => {
  beforeEach(() => { process.env.TZ = 'America/Sao_Paulo' })
  afterEach(() => {
    if (originalTimezone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimezone
  })

  it('mostra volta hoje, amanhã, em outro dia e sem horário inventado', () => {
    expect(usageLimitView({ 'claude-code': pause('2026-12-20T18:00:00-03:00') }, now)[0]).toMatchObject({
      provider: 'claude-code', toolName: 'Claude Code', title: 'Claude Code atingiu o limite de uso', detail: 'Volta às 18:00 de hoje. As tarefas esperam na fila.', canRetry: true
    })
    expect(usageLimitView({ 'codex-cli': pause('2026-12-21T02:00:00-03:00') }, now)[0].detail).toBe('Volta amanhã às 02:00. As tarefas esperam na fila.')
    expect(usageLimitView({ 'codex-cli': pause('2026-12-22T02:00:00-03:00') }, now)[0].detail).toBe('Volta dia 22 às 02:00. As tarefas esperam na fila.')
    expect(usageLimitView({ 'claude-code': pause() }, now)[0].detail).toBe('Ele não disse quando volta. Tente de novo quando quiser.')
  })

  it('some quando a pausa chegou ao horário informado', () => {
    expect(usageLimitView({ 'codex-cli': pause('2026-12-20T15:00:00-03:00') }, now)).toEqual([])
  })

  it('usa o fuso local para a hora e o dia de retorno', () => {
    process.env.TZ = 'UTC'
    const current = Date.parse('2026-12-20T23:30:00Z')
    const result = usageLimitView({ 'codex-cli': pause('2026-12-21T00:30:00Z') }, current)
    expect(result[0].detail).toBe('Volta amanhã às 00:30. As tarefas esperam na fila.')
  })

  it('liga o botão enquanto tenta e mostra erro no próprio aviso', () => {
    const item = usageLimitView({ 'codex-cli': pause() }, now)[0]
    const html = renderToStaticMarkup(createElement(UsageLimitNotice, { items: [item], busyProvider: 'codex-cli', error: 'A tentativa falhou.', errorProvider: 'codex-cli', onRetry: vi.fn() }))
    expect(html).toContain('role="status"')
    expect(html).toContain('disabled=""')
    expect(html).toContain('A tentativa falhou.')
  })

  it('mantém uma única ação principal quando há pausas em várias ferramentas', () => {
    const items = [
      ...usageLimitView({ 'codex-cli': pause(), 'claude-code': pause() }, now)
    ]
    const html = renderToStaticMarkup(createElement(UsageLimitNotice, { items, onRetry: vi.fn() }))
    expect([...html.matchAll(/<button\b[^>]*class="[^"]*\bis-primary\b/g)]).toHaveLength(1)
    expect(html.match(/Tentar agora/g)).toHaveLength(2)
  })

  it('não desenha uma faixa sem pausas', () => {
    expect(renderToStaticMarkup(createElement(UsageLimitNotice, { items: [], onRetry: vi.fn() }))).toBe('')
  })

  it('associa a pausa somente à tarefa enfileirada daquela ferramenta', () => {
    const provider: ProviderId = 'codex-cli'
    const task = { id: 't-ficticia', projectId: 'p-ficticio', status: 'queued' as const, executionIds: ['e-ficticia'] }
    const execution = { id: 'e-ficticia', projectId: 'p-ficticio', taskId: task.id, provider, kind: 'implementation' as const, status: 'cancelled' as const, error: 'Pausada: limite de uso' }
    expect(pausedTaskUsageLimit(task as never, [execution as never], { [provider]: pause('2026-12-20T18:00:00-03:00') }, now)).toEqual({ toolName: 'Codex', until: '2026-12-20T18:00:00-03:00' })
    expect(pausedTaskUsageLimit(task as never, [execution as never], {}, now)).toBeUndefined()
    expect(pausedTaskReviewText({ toolName: 'Claude Code', until: '2026-12-20T18:00:00-03:00' }, now)).toBe('Pausada porque o Claude Code atingiu o limite. Volta às 18:00 de hoje.')
  })

  it('a projeção não transforma tarefa pausada e enfileirada em pedido de ação', () => {
    const event = (id: string, type: DomainEvent['type'], payload: Record<string, unknown>): DomainEvent => ({
      id, type, projectId: 'p-ficticio', actorId: 'human', correlationId: 'c-ficticio', occurredAt: new Date(now).toISOString(), payload
    })
    const state = projectEvents([
      event('a', 'agent.created', { agent: { id: 'dev-ficticio', projectId: 'p-ficticio', name: 'Dev fictício', role: 'developer', runtime: 'codex-cli', status: 'idle' } }),
      event('t', 'task.created', { task: { id: 't-ficticia', projectId: 'p-ficticio', title: 'Tarefa fictícia', objective: 'Teste', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev-ficticio', status: 'in_progress', artifactIds: [], executionIds: [], createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() } }),
      event('e', 'execution.created', { execution: { id: 'e-ficticia', projectId: 'p-ficticio', taskId: 't-ficticia', kind: 'implementation', agentId: 'dev-ficticio', provider: 'codex-cli', status: 'cancelled', attempt: 1, error: 'Pausada: limite de uso' } }),
      event('q', 'task.queued', { taskId: 't-ficticia', reason: 'usage_limit' }),
      event('p', 'provider.usage_limit.paused', { provider: 'codex-cli', pausedAt: new Date(now).toISOString(), message: 'limite de uso' })
    ])
    const operational = projectOperational(state, { now, projectId: 'p-ficticio' })
    expect(state.tasks['t-ficticia'].status).toBe('queued')
    expect(state.executions['e-ficticia'].status).toBe('cancelled')
    expect(operational.counters.awaitingYou).toBe(0)
    expect(operational.requests.some((request) => request.taskId === 't-ficticia' && request.kind === 'failure')).toBe(false)
    expect(operational.board.find((column) => column.id === 'ideas')?.tasks.map((item) => item.id)).toContain('t-ficticia')
  })
})
