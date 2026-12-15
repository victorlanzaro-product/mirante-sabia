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

describe('andamento durante execução longa', () => {
  const worktree = '/tmp/mirante-sabia-worktrees/demo/run-1'

  const buildRunningEvents = (): DomainEvent[] => [
    ev('e1', 'project.created', 'human', '2026-12-15T10:00:00.000Z', { project: { id: 'p1', name: 'Demo', goal: 'Teste', createdAt: '2026-12-15T10:00:00.000Z' } }),
    ev('e2', 'agent.created', 'maestro', '2026-12-15T10:00:01.000Z', { agent: { id: 'dev', projectId: 'p1', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working' } }),
    ev('e3', 'task.created', 'maestro', '2026-12-15T10:00:02.000Z', { task: { id: 't1', projectId: 'p1', title: 'Refatorar parser', objective: 'obj', acceptanceCriteria: ['ok'], assigneeId: 'dev', status: 'draft', dependencyIds: [], executionIds: [], createdAt: '2026-12-15T10:00:02.000Z' } }),
    ev('e4', 'task.queued', 'maestro', '2026-12-15T10:00:03.000Z', { taskId: 't1', reason: 'created' }),
    ev('e5', 'task.started', 'dev', '2026-12-15T10:00:04.000Z', { taskId: 't1' }),
    ev('e6', 'execution.created', 'dev', '2026-12-15T10:00:05.000Z', { execution: { id: 'run-1', projectId: 'p1', taskId: 't1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'queued', attempt: 1, workspacePath: worktree, baseWorkspacePath: '/Users/ficticio/demo', isolation: 'git_worktree' } }),
    ev('e7', 'execution.started', 'dev', '2026-12-15T10:00:06.000Z', { executionId: 'run-1', taskId: 't1', startedAt: '2026-12-15T10:00:06.000Z' }),
    ev('e8', 'execution.activity', 'dev', '2026-12-15T10:01:00.000Z', { executionId: 'run-1', agentId: 'dev', taskId: 't1', kind: 'tool_started', tool: 'read', target: `${worktree}/src/main/redaction.ts`, actionCount: 1 }),
    ev('e9', 'execution.activity', 'dev', '2026-12-15T10:02:00.000Z', { executionId: 'run-1', agentId: 'dev', taskId: 't1', kind: 'tool_started', tool: 'edit', target: `${worktree}/src/main/evidence-service.ts`, actionCount: 2 })
  ]

  it('mostra a última ação real com caminho relativo e há quanto tempo, sem porcentagem nem previsão', () => {
    const events = buildRunningEvents()
    const state = projectEvents(events)
    const now = Date.parse('2026-12-15T10:05:00.000Z')
    const timeline = timelineFor('dev', {
      messages: Object.values(state.messages),
      executions: Object.values(state.executions),
      events,
      evidence: Object.values(state.evidence),
      now
    })

    const work = timeline.find((item) => item.kind === 'work')
    expect(work?.kind).toBe('work')
    if (work?.kind === 'work') {
      expect(work.running).toBe(true)
      expect(work.lastAction).toEqual({
        label: 'Editando src/main/evidence-service.ts',
        since: '2026-12-15T10:02:00.000Z',
        ago: '3 min'
      })
      expect(work.lastAction?.label).not.toContain(worktree)
      expect(work.lastAction?.label).not.toMatch(/%|previs|restante|ETA/i)
    }
  })

  it('renderiza a última ação real e o tempo decorrido na conversa durante execução longa', () => {
    const events = buildRunningEvents()
    const state = projectEvents(events)
    const now = Date.parse('2026-12-15T10:05:00.000Z')
    const projection = projectOperational(state, { now, projectId: 'p1' })
    const cast = castFor(events, Object.values(state.agents), 'p1')
    const timeline = timelineFor('dev', {
      messages: Object.values(state.messages),
      executions: Object.values(state.executions),
      events,
      evidence: Object.values(state.evidence),
      now
    })
    const props: WorkspaceProps = {
      mode: 'ade',
      demo: false,
      agents: [{ id: 'dev', name: 'Dev', state: 'running', reason: projection.agents[0].reason, member: cast[0], requests: [] }],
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
    expect(html).toContain('Última ação')
    expect(html).toContain('Editando src/main/evidence-service.ts')
    expect(html).toContain('há 3 min')
    expect(html).not.toContain(worktree)
    expect(html).not.toMatch(/\d+\s*%/)
  })
})
