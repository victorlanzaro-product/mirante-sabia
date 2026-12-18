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
    expect(html).toContain('Revisão devolvida')
    expect(html).toContain('1. Validar entrada vazia sem lançar exceção.')
    expect(html).toContain('2. Preservar o histórico anterior ao salvar.')
    expect(html).toContain('O que Dev vai receber')
    expect(html).toContain('Manter compatibilidade com dados antigos.')
  })

  describe('devoluções repetidas', () => {
    const T = (n: number) => `2026-12-15T11:${String(n).padStart(2, '0')}:00.000Z`
    const feedback = (id: string, at: string, content: string, executionId: string): DomainEvent =>
      ev(`ctx-${id}`, 'context.shared', 'rev', at, { context: { id, projectId: 'p1', taskId: 't1', sourceAgentId: 'rev', kind: 'review_feedback', content, audienceIds: ['dev'], executionId, evidenceIds: [], createdAt: at } })
    const returned = (id: string, at: string, notes: string, reviewExecutionId: string): DomainEvent =>
      ev(id, 'review.completed', 'rev', at, { taskId: 't1', reviewExecutionId, subjectExecutionId: 'run-dev', approved: false, notes, evidenceIds: [] })
    const devRun = (id: string, at: string): DomainEvent =>
      ev(`created-${id}`, 'execution.created', 'dev', at, { execution: { id, projectId: 'p1', taskId: 't1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'queued', attempt: 2 } })
    const base = buildEvents().slice(0, 7) // até task.started
    const returnsOnly = (): DomainEvent[] => [
      ...base,
      returned('r1', T(1), 'Parecer um.', 'run-rev-1'), feedback('fb1', T(1), 'Parecer um.', 'run-rev-1'),
      devRun('run-dev-2', T(2)),
      ev('ctx-late', 'context.shared', 'human', T(3), { context: { id: 'ctx-late', projectId: 'p1', taskId: 't1', sourceAgentId: 'human', kind: 'operator_instruction', content: 'Instrução criada depois da primeira devolução.', audienceIds: ['dev'], evidenceIds: [], createdAt: T(3) } }),
      returned('r2', T(4), 'Parecer dois.', 'run-rev-2'), feedback('fb2', T(4), 'Parecer dois.', 'run-rev-2')
    ]
    const timelineOf = (events: DomainEvent[], status?: 'completed') => {
      const state = projectEvents(events)
      return timelineFor('dev', {
        messages: Object.values(state.messages), executions: Object.values(state.executions), events,
        evidence: Object.values(state.evidence), contexts: Object.values(state.contexts), tasks: Object.values(state.tasks).map((task) => status ? { ...task, status } : task),
        agents: Object.values(state.agents), now: Date.parse('2026-12-15T12:00:00.000Z')
      }).flatMap((item) => item.kind === 'review_returned' ? [item] : [])
    }

    it('a devolução antiga só lista o que existia nela e diz "recebeu"; a última pendente inclui o que chegou depois', () => {
      const [first, second] = timelineOf(returnsOnly())
      expect(first.devStatus).toBe('received')
      expect(first.devWillReceive.join('\n')).toContain('Parecer um.')
      expect(first.devWillReceive.join('\n')).not.toContain('Parecer dois.')
      expect(first.devWillReceive.join('\n')).not.toContain('Instrução criada depois')
      expect(first.devWillReceive.filter((line) => line.includes('Parecer um.'))).toHaveLength(1)
      expect(second.devStatus).toBe('will_receive')
      expect(second.devWillReceive.filter((line) => line.includes('Parecer dois.'))).toHaveLength(1)
      expect(second.devWillReceive.join('\n')).toContain('Instrução criada depois')
    })

    it('instrução e mensagem posteriores entram na devolução pendente', () => {
      const events = [...returnsOnly(), ev('m-late', 'message.sent', 'human', T(5), { from: 'human', to: 'dev', taskId: 't1', threadId: 'task:t1', act: 'inform', body: 'Mensagem posterior ficticia.' })]
      const [, second] = timelineOf(events)
      expect(second.devWillReceive.join('\n')).toContain('Mensagem posterior ficticia.')
    })

    it('duas devoluções seguidas de aprovação: nenhuma diz "vai receber"', () => {
      const events = [
        ...returnsOnly(), devRun('run-dev-3', T(6)),
        ev('granted', 'approval.granted', 'human', T(7), { approvalId: 'a1', taskId: 't1', executionId: 'run-dev-3' })
      ]
      const items = timelineOf(events, 'completed')
      expect(items).toHaveLength(2)
      expect(items.map((item) => item.devStatus)).toEqual(['received', 'received'])
    })

    it('tarefa concluída nunca diz "vai receber", mesmo sem nova execução', () => {
      const items = timelineOf(returnsOnly(), 'completed')
      expect(items.map((item) => item.devStatus)).toEqual(['received', 'received'])
    })

    it('a tela mostra "recebeu" para a devolução já refeita e "vai receber" para a pendente', () => {
      const events = returnsOnly()
      const state = projectEvents(events)
      const now = Date.parse('2026-12-15T12:00:00.000Z')
      const cast = castFor(events, Object.values(state.agents), 'p1')
      const timeline = timelineFor('dev', {
        messages: Object.values(state.messages), executions: Object.values(state.executions), events,
        evidence: Object.values(state.evidence), contexts: Object.values(state.contexts), tasks: Object.values(state.tasks),
        agents: Object.values(state.agents), now
      })
      const props: WorkspaceProps = {
        mode: 'ade', demo: false,
        agents: cast.map((member) => ({ id: member.agentId, name: state.agents[member.agentId].name, state: 'idle', member, requests: [] })),
        selectedAgentId: 'dev', onSelectAgent: () => {}, onOpenSession: () => {}, onOpenOffice: () => {}, requests: [], onOpenRequest: () => {},
        nextRequestControl: null, timeline, files: [], terminal: null, projection: projectOperational(state, { now, projectId: 'p1' }),
        miranteMessages: [], draft: '', onDraft: () => {}, onSend: () => {}, canSend: false, busy: false, onMiranteSend: () => {}, onDrawer: () => {}, usage: []
      }
      const html = renderToStaticMarkup(createElement(Workspace, props))
      expect(html).toContain('O que Dev recebeu')
      expect(html).toContain('O que Dev vai receber')
      expect(html.indexOf('O que Dev recebeu')).toBeLessThan(html.indexOf('O que Dev vai receber'))
    })
  })
})
