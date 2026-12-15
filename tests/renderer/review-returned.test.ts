import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { projectEvents } from '../../src/core/projector'
import { timelineFor } from '../../src/renderer/src/cerrado/session-model'
import { Workspace, type WorkspaceProps } from '../../src/renderer/src/cerrado/Workspace'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import type { DomainEvent } from '../../src/shared/domain'

const ev = (id: string, type: DomainEvent['type'], actorId: string, occurredAt: string, payload: Record<string, unknown>): DomainEvent => ({
  id, type, projectId: 'p1', actorId, correlationId: 'c1', occurredAt, payload
})

describe('Reviewer que devolve', () => {
  const fullNotes = [
    'Faltou cobrir dois cenários antes de aprovar:',
    '1. Validar entrada vazia sem lançar exceção.',
    '2. Preservar o histórico anterior ao salvar.'
  ].join('\n')

  const buildEvents = (): DomainEvent[] => [
    ev('e1', 'project.created', 'human', '2026-12-15T10:00:00.000Z', { project: { id: 'p1', name: 'Demo', goal: 'Teste', createdAt: '2026-12-15T10:00:00.000Z' } }),
    ev('e2', 'agent.created', 'maestro', '2026-12-15T10:00:01.000Z', { agent: { id: 'dev', projectId: 'p1', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle' } }),
    ev('e3', 'agent.created', 'maestro', '2026-12-15T10:00:02.000Z', { agent: { id: 'rev', projectId: 'p1', name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle' } }),
    ev('e4', 'task.created', 'maestro', '2026-12-15T10:00:03.000Z', { task: { id: 't1', projectId: 'p1', title: 'Validar formulário', objective: 'obj', acceptanceCriteria: ['ok'], assigneeId: 'dev', status: 'draft', dependencyIds: [], executionIds: [], createdAt: '2026-12-15T10:00:03.000Z' } }),
    ev('e5', 'task.queued', 'maestro', '2026-12-15T10:00:04.000Z', { taskId: 't1', reason: 'created' }),
    ev('e6', 'context.shared', 'human', '2026-12-15T10:00:05.000Z', {
      context: { id: 'ctx-op', projectId: 'p1', taskId: 't1', sourceAgentId: 'human', kind: 'operator_instruction', content: 'Manter compatibilidade com dados antigos.', audienceIds: ['dev'], evidenceIds: [], createdAt: '2026-12-15T10:00:05.000Z' }
    }),
    ev('e7', 'task.started', 'dev', '2026-12-15T10:00:06.000Z', { taskId: 't1' }),
    ev('e8', 'execution.created', 'rev', '2026-12-15T10:00:07.000Z', { execution: { id: 'run-rev', projectId: 'p1', taskId: 't1', kind: 'review', agentId: 'rev', provider: 'codex-cli', status: 'queued', attempt: 1 } }),
    ev('e9', 'execution.started', 'rev', '2026-12-15T10:00:08.000Z', { executionId: 'run-rev', taskId: 't1', startedAt: '2026-12-15T10:00:08.000Z' }),
    ev('e10', 'execution.succeeded', 'rev', '2026-12-15T10:00:09.000Z', { executionId: 'run-rev', taskId: 't1', summary: fullNotes, evidenceIds: [], finishedAt: '2026-12-15T10:00:09.000Z' }),
    ev('e11', 'review.completed', 'rev', '2026-12-15T10:00:10.000Z', { taskId: 't1', reviewExecutionId: 'run-rev', subjectExecutionId: 'run-dev', approved: false, notes: fullNotes, evidenceIds: [] }),
    ev('e12', 'message.sent', 'rev', '2026-12-15T10:00:10.000Z', { from: 'rev', to: 'dev', taskId: 't1', threadId: 'task:t1', act: 'propose', body: fullNotes, executionId: 'run-rev' }),
    ev('e13', 'context.shared', 'rev', '2026-12-15T10:00:10.000Z', {
      context: { id: 'ctx-rev', projectId: 'p1', taskId: 't1', sourceAgentId: 'rev', kind: 'review_feedback', content: fullNotes, audienceIds: ['dev'], executionId: 'run-rev', evidenceIds: [], createdAt: '2026-12-15T10:00:10.000Z' }
    })
  ]

  it('mostra o parecer completo e o que o Dev vai receber na timeline do Dev e do Reviewer', () => {
    const events = buildEvents()
    const state = projectEvents(events)
    const input = {
      messages: Object.values(state.messages),
      executions: Object.values(state.executions),
      events,
      evidence: Object.values(state.evidence),
      contexts: Object.values(state.contexts),
      tasks: Object.values(state.tasks),
      agents: Object.values(state.agents),
      now: Date.parse('2026-12-15T10:01:00.000Z')
    }

    const devTimeline = timelineFor('dev', input)
    const returned = devTimeline.find((item) => item.kind === 'review_returned')
    expect(returned).toBeDefined()
    if (returned?.kind === 'review_returned') {
      expect(returned.notes).toBe(fullNotes)
      expect(returned.devName).toBe('Dev')
      expect(returned.reviewerName).toBe('Reviewer')
      expect(returned.devWillReceive.some((line) => line.includes('Manter compatibilidade com dados antigos.'))).toBe(true)
      expect(returned.devWillReceive.some((line) => line.includes('Validar entrada vazia sem lançar exceção.'))).toBe(true)
    }
    // Não duplica a mensagem do parecer como fala comum
    expect(devTimeline.filter((item) => item.kind === 'message' && item.body === fullNotes)).toHaveLength(0)

    const revTimeline = timelineFor('rev', input)
    expect(revTimeline.some((item) => item.kind === 'review_returned')).toBe(true)
  })

  it('renderiza na conversa do Workspace o parecer completo e o que o Dev vai receber, sem abrir outra tela', () => {
    const events = buildEvents()
    const state = projectEvents(events)
    const now = Date.parse('2026-12-15T10:01:00.000Z')
    const projection = projectOperational(state, { now, projectId: 'p1' })
    const cast = castFor(events, Object.values(state.agents), 'p1')
    const timeline = timelineFor('dev', {
      messages: Object.values(state.messages),
      executions: Object.values(state.executions),
      events,
      evidence: Object.values(state.evidence),
      contexts: Object.values(state.contexts),
      tasks: Object.values(state.tasks),
      agents: Object.values(state.agents),
      now
    })
    const props: WorkspaceProps = {
      mode: 'ade',
      demo: false,
      agents: cast.map((member) => ({ id: member.agentId, name: state.agents[member.agentId].name, state: 'idle', member, requests: [] })),
      selectedAgentId: 'dev',
      onSelectAgent: () => {},
      onOpenSession: () => {},
      onOpenOffice: () => {},
      requests: [],
      onOpenRequest: () => {},
      nextRequestControl: null,
      timeline,
      files: [],
      terminal: null,
      projection,
      maestroMessages: [],
      draft: '',
      onDraft: () => {},
      onSend: () => {},
      canSend: false,
      busy: false,
      onMaestroSend: () => {},
      onDrawer: () => {},
      usage: []
    }

    const html = renderToStaticMarkup(createElement(Workspace, props))
    expect(html).toContain('Revisão devolvida')
    expect(html).toContain('1. Validar entrada vazia sem lançar exceção.')
    expect(html).toContain('2. Preservar o histórico anterior ao salvar.')
    expect(html).toContain('O que Dev vai receber')
    expect(html).toContain('Manter compatibilidade com dados antigos.')
  })
})
