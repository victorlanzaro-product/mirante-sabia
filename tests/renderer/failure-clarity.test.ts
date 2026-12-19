import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { projectEvents } from '../../src/core/projector'
import { formatFailureReason } from '../../src/renderer/src/failure-message'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { getRecoverySummary } from '../../src/renderer/src/recovery'
import { Workspace, type WorkspaceProps } from '../../src/renderer/src/cerrado/Workspace'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import type { DomainEvent, Execution, Task } from '../../src/shared/domain'

const ev = (id: string, type: DomainEvent['type'], actorId: string, occurredAt: string, payload: Record<string, unknown>): DomainEvent => ({
  id, type, projectId: 'p1', actorId, correlationId: 'c1', occurredAt, payload
})

describe('falha clara em português', () => {
  it('traduz mensagens técnicas em inglês preservando o contexto em português', () => {
    const wrapped = formatFailureReason('Não foi possível registrar o resultado da execução: Reviewer has no approval route to the human operator.')
    expect(wrapped).toContain('Não foi possível registrar o resultado da execução')
    expect(wrapped).not.toContain('Reviewer has no approval route')
    expect(wrapped).toContain('rota de aprovação')

    expect(formatFailureReason('Task is not awaiting review.')).toBe('A tarefa não está aguardando revisão.')
    expect(formatFailureReason('Implementation execution has not succeeded.')).toBe('A execução de implementação não foi concluída com sucesso.')
    expect(formatFailureReason('Task is not awaiting human approval.')).toBe('A tarefa não está aguardando sua aprovação.')
    expect(formatFailureReason('Review does not target this implementation.')).toBe('A revisão não corresponde a esta implementação.')
    expect(formatFailureReason('Approval is not pending.')).toBe('Esta aprovação não está mais pendente.')
    expect(formatFailureReason('Erro já em português.')).toBe('Erro já em português.')
  })

  it('remove o prefixo técnico do IPC e deixa só a frase em português', () => {
    const phrase = 'Falta preparar este projeto: confirme a conta do Claude Code em "Preparar projeto", na conversa com o Mirante.'
    expect(formatFailureReason(`Error invoking remote method 'codex:propose-plan': Error: ${phrase}`)).toBe(phrase)
    expect(formatFailureReason(`Error invoking remote method 'codex:propose-plan': ${phrase}`)).toBe(phrase)
  })

  it('coloca tarefa falhada por erro pós-execução (task.failed) em Precisa de você com motivo em português', () => {
    const events: DomainEvent[] = [
      ev('e1', 'project.created', 'human', '2026-12-15T10:00:00.000Z', { project: { id: 'p1', name: 'Demo', goal: 'Teste', createdAt: '2026-12-15T10:00:00.000Z' } }),
      ev('e2', 'agent.created', 'maestro', '2026-12-15T10:00:01.000Z', { agent: { id: 'dev', projectId: 'p1', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle' } }),
      ev('e3', 'agent.created', 'maestro', '2026-12-15T10:00:02.000Z', { agent: { id: 'rev', projectId: 'p1', name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle' } }),
      ev('e4', 'task.created', 'maestro', '2026-12-15T10:00:03.000Z', { task: { id: 't1', projectId: 'p1', title: 'Ajustar rota', objective: 'obj', acceptanceCriteria: ['ok'], assigneeId: 'dev', status: 'draft', dependencyIds: [], executionIds: [], createdAt: '2026-12-15T10:00:03.000Z' } }),
      ev('e5', 'task.queued', 'maestro', '2026-12-15T10:00:04.000Z', { taskId: 't1', reason: 'created' }),
      ev('e6', 'task.started', 'dev', '2026-12-15T10:00:05.000Z', { taskId: 't1' }),
      ev('e7', 'execution.created', 'rev', '2026-12-15T10:00:06.000Z', { execution: { id: 'run-rev', projectId: 'p1', taskId: 't1', kind: 'review', agentId: 'rev', provider: 'codex-cli', status: 'queued', attempt: 1 } }),
      ev('e8', 'execution.started', 'rev', '2026-12-15T10:00:07.000Z', { executionId: 'run-rev', taskId: 't1', startedAt: '2026-12-15T10:00:07.000Z' }),
      ev('e9', 'execution.succeeded', 'rev', '2026-12-15T10:00:08.000Z', { executionId: 'run-rev', taskId: 't1', summary: '{"approved":true,"notes":"ok"}', evidenceIds: [], finishedAt: '2026-12-15T10:00:08.000Z' }),
      ev('e10', 'task.failed', 'system', '2026-12-15T10:00:09.000Z', { executionId: 'run-rev', taskId: 't1', reason: 'Não foi possível registrar o resultado da execução: Reviewer has no approval route to the human operator.' }),
      ev('e11', 'agent.status.changed', 'system', '2026-12-15T10:00:09.000Z', { agentId: 'rev', status: 'blocked' })
    ]

    const state = projectEvents(events)
    const projection = projectOperational(state, { now: Date.parse('2026-12-15T10:01:00.000Z'), projectId: 'p1' })

    expect(projection.requests).toHaveLength(1)
    expect(projection.requests[0]).toMatchObject({
      kind: 'failure',
      reason: 'failed',
      agentId: 'rev',
      taskId: 't1'
    })
    expect(projection.requests[0].detail).toContain('Não foi possível registrar o resultado da execução')
    expect(projection.requests[0].detail).toContain('rota de aprovação')
    expect(projection.requests[0].detail).not.toContain('Reviewer has no approval route')

    const task = state.tasks.t1
    const recovery = getRecoverySummary(task, Object.values(state.executions), [], true, events)
    expect(recovery?.reason).toContain('Não foi possível registrar o resultado da execução')
    expect(recovery?.reason).toContain('rota de aprovação')
    expect(recovery?.reason).not.toContain('Reviewer has no approval route')
  })

  it('mostra o motivo registrado em português e UMA próxima ação na fila Precisa de você', () => {
    const events: DomainEvent[] = [
      ev('e1', 'project.created', 'human', '2026-12-15T10:00:00.000Z', { project: { id: 'p1', name: 'Demo', goal: 'Teste', createdAt: '2026-12-15T10:00:00.000Z' } }),
      ev('e2', 'agent.created', 'maestro', '2026-12-15T10:00:01.000Z', { agent: { id: 'rev', projectId: 'p1', name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle' } }),
      ev('e3', 'task.created', 'maestro', '2026-12-15T10:00:02.000Z', { task: { id: 't1', projectId: 'p1', title: 'Ajustar rota', objective: 'obj', acceptanceCriteria: ['ok'], assigneeId: 'rev', status: 'draft', dependencyIds: [], executionIds: [], createdAt: '2026-12-15T10:00:02.000Z' } }),
      ev('e4', 'task.queued', 'maestro', '2026-12-15T10:00:03.000Z', { taskId: 't1', reason: 'created' }),
      ev('e5', 'task.started', 'rev', '2026-12-15T10:00:04.000Z', { taskId: 't1' }),
      ev('e6', 'task.failed', 'system', '2026-12-15T10:00:05.000Z', { taskId: 't1', reason: 'Não foi possível registrar o resultado da execução: Reviewer has no approval route to the human operator.' })
    ]
    const state = projectEvents(events)
    const projection = projectOperational(state, { now: Date.parse('2026-12-15T10:01:00.000Z'), projectId: 'p1' })
    const cast = castFor(events, Object.values(state.agents), 'p1')
    const props: WorkspaceProps = {
      mode: 'ade',
      demo: false,
      agents: [{ id: 'rev', name: 'Reviewer', state: 'failed', reason: projection.agents[0].reason, member: cast[0], requests: projection.requests }],
      selectedAgentId: 'rev',
      onSelectAgent: () => {},
      onOpenSession: () => {},
      onOpenOffice: () => {},
      requests: projection.requests,
      onOpenRequest: () => {},
      nextRequestControl: null,
      timeline: [],
      files: [],
      terminal: null,
      projection,
      miranteMessages: [],
      draft: '',
      onDraft: () => {},
      onSend: () => {},
      canSend: false,
      busy: false,
      onMiranteSend: () => {},
      onDrawer: () => {},
      usage: []
    }

    const html = renderToStaticMarkup(createElement(Workspace, props))
    const queueSection = html.slice(html.indexOf('id="cz-queue-title"'), html.indexOf('id="cz-board-title"'))
    expect(queueSection).toContain('Não foi possível registrar o resultado da execução')
    expect(queueSection).toContain('rota de aprovação')
    expect(queueSection).not.toContain('Reviewer has no approval route')
    const actionButtons = queueSection.match(/class="cz-outline"/g) ?? []
    expect(actionButtons).toHaveLength(1)
    // Atalhos da fila nunca recebem o preenchimento menta: ele é só da ação principal do pedido em foco.
    expect(queueSection).not.toContain('cz-primary')
    expect(html).toMatch(/class="cz-panel cz-queue( is-unfocused)?"/)
  })
})
