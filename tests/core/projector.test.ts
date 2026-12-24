import { describe, expect, it } from 'vitest'
import type { DomainEvent, Execution, Project, Task } from '../../src/shared/domain'
import { emptyProjection, findHumanStop, isTaskStoppedByHuman, projectEvents } from '../../src/core/projector'

const base = { projectId: 'project-a', actorId: 'maestro', correlationId: 'run-a', occurredAt: '2026-08-23T12:00:00.000Z' }
const event = (id: string, type: DomainEvent['type'], payload: Record<string, unknown>, actorId = base.actorId): DomainEvent => ({
  id, type, ...base, actorId, payload,
})

const project: Project = { id: 'project-a', name: 'Project A', goal: 'Ship A', status: 'active', createdAt: base.occurredAt }
const task: Task = {
  id: 'task-a', projectId: project.id, title: 'Implement A', objective: 'Implement A', acceptanceCriteria: ['tests pass'],
  dependencyIds: [], assigneeId: 'dev', status: 'draft', artifactIds: [], executionIds: [], createdAt: base.occurredAt, updatedAt: base.occurredAt,
}
const execution: Execution = {
  id: 'execution-a', projectId: project.id, taskId: task.id, kind: 'implementation', agentId: 'dev', provider: 'codex-cli',
  status: 'queued', attempt: 1,
}

describe('projectEvents', () => {
  it('projects entities and the implementation lifecycle', () => {
    const events = [
      event('project', 'project.created', { project }),
      event('agent', 'agent.created', { agent: { id: 'dev', projectId: project.id, name: 'Dev', role: 'developer', runtime: 'codex-cli', model: 'modelo-de-exemplo', status: 'idle' } }),
      event('task', 'task.created', { task }),
      event('queued', 'task.queued', { taskId: task.id }),
      event('execution-created', 'execution.created', { execution }),
      event('starting', 'execution.starting', { executionId: execution.id, taskId: task.id }),
      event('started', 'execution.started', { executionId: execution.id, taskId: task.id }),
      event('succeeded', 'execution.succeeded', { executionId: execution.id, taskId: task.id, summary: 'done', usage: { outputBytes: 2048, outputLines: 3, inputTokens: 120, cachedInputTokens: 20, outputTokens: 45, estimatedCostUsd: 0.0123 } }),
      event('completed', 'task.completed', { taskId: task.id }),
      event('review', 'review.requested', { taskId: task.id, reviewerId: 'reviewer' }),
    ]

    const projection = projectEvents(events)
    expect(projection.projects[project.id]).toEqual(project)
    expect(projection.tasks[task.id].status).toBe('in_review')
    expect(projection.tasks[task.id].executionIds).toEqual([execution.id])
    expect(projection.executions[execution.id]).toMatchObject({ status: 'succeeded', result: { summary: 'done' }, usage: { outputBytes: 2048, outputLines: 3, inputTokens: 120, cachedInputTokens: 20, outputTokens: 45, estimatedCostUsd: 0.0123 } })
    expect(projection.agents.dev.model).toBe('modelo-de-exemplo')
    expect(projection.events).toHaveLength(events.length)
  })

  it('replays current activity and action count, then clears current activity on execution end', () => {
    const initial = [
      event('agent', 'agent.created', { agent: { id: 'dev', projectId: project.id, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working' } }),
      event('task', 'task.created', { task }),
      event('execution', 'execution.created', { execution: { ...execution, status: 'running' } }),
      event('activity-1', 'execution.activity', { executionId: execution.id, agentId: 'dev', taskId: task.id, kind: 'tool_started', tool: 'shell', target: 'npm', actionCount: 1 }, 'dev'),
      event('activity-2', 'execution.activity', { executionId: execution.id, agentId: 'dev', taskId: task.id, kind: 'tool_finished', tool: 'shell', target: 'npm', actionCount: 0, status: 'ok' }, 'dev'),
      event('activity-3', 'execution.activity', { executionId: execution.id, agentId: 'dev', taskId: task.id, kind: 'tool_started', tool: 'read', target: 'README.md', actionCount: 2 }, 'dev')
    ]
    expect(projectEvents(initial).agents.dev).toMatchObject({ activityCount: 3, currentActivity: { tool: 'read', target: 'README.md', executionId: execution.id, since: base.occurredAt } })
    const ended = projectEvents([...initial, event('finished', 'execution.succeeded', { executionId: execution.id, taskId: task.id })])
    expect(ended.agents.dev.currentActivity).toBeUndefined()
    expect(ended.agents.dev.activityCount).toBe(3)
  })

  it('persists the selected workspace in the project projection', () => {
    const projection = projectEvents([
      event('project', 'project.created', { project }),
      event('workspace', 'project.workspace.selected', { workspacePath: '/workspace/example' }, 'human')
    ])
    expect(projection.projects[project.id].workspacePath).toBe('/workspace/example')
  })

  it('keeps a usage-limited task queued and projects pause and clear events', () => {
    const projection = projectEvents([
      event('task', 'task.created', { task: { ...task, status: 'in_progress' } }),
      event('execution', 'execution.created', { execution: { ...execution, status: 'running' } }),
      event('pause', 'provider.usage_limit.paused', { provider: 'codex-cli', pausedAt: '2026-12-20T12:00:00.000Z', resetsAt: '2026-12-20T13:00:00.000Z', message: 'limite de uso' }),
      event('cancel', 'execution.cancelled', { executionId: execution.id, taskId: task.id, reason: 'Pausada: limite de uso', usageLimit: { provider: 'codex-cli', resetsAt: '2026-12-20T13:00:00.000Z' } }),
      event('queued', 'task.queued', { taskId: task.id, reason: 'usage_limit' })
    ])
    expect(projection.usageLimits['codex-cli']).toEqual({ pausedAt: '2026-12-20T12:00:00.000Z', resetsAt: '2026-12-20T13:00:00.000Z', message: 'limite de uso' })
    expect(projection.tasks[task.id].status).toBe('queued')
    expect(projection.executions[execution.id].status).toBe('cancelled')
    const cleared = projectEvents([...projection.events, event('clear', 'provider.usage_limit.cleared', { provider: 'codex-cli', clearedAt: '2026-12-20T13:00:00.000Z', by: 'time' })])
    expect(cleared.usageLimits['codex-cli']).toBeUndefined()
  })

  it('projects terminal activity by session and clears waiting when the session closes', () => {
    const projection = projectEvents([
      event('opened', 'terminal.opened', { sessionId: 'session-a', worktreeId: 'worktree-a', openedAt: base.occurredAt, agent: 'claude-code' }),
      event('waiting', 'terminal.activity.changed', { sessionId: 'session-a', worktreeId: 'worktree-a', state: 'waiting', kind: 'question', at: '2026-08-23T12:01:00.000Z' }),
    ])
    expect(projection.terminalSessions['session-a']).toEqual({
      projectId: project.id, worktreeId: 'worktree-a', opened: true, state: 'waiting', kind: 'question', since: '2026-08-23T12:01:00.000Z', agent: 'claude-code'
    })
    expect(projectEvents([...projection.events, event('closed', 'terminal.closed', { sessionId: 'session-a', worktreeId: 'worktree-a', closedAt: '2026-08-23T12:02:00.000Z', exitCode: 0, reason: 'exited' })]).terminalSessions['session-a']).toMatchObject({ state: 'closed', projectId: project.id })
    expect(projectEvents([
      ...projection.events,
      event('closed', 'terminal.closed', { sessionId: 'session-a', worktreeId: 'worktree-a', closedAt: '2026-08-23T12:02:00.000Z', exitCode: 0, reason: 'exited' }),
      event('late-wait', 'terminal.activity.changed', { sessionId: 'session-a', worktreeId: 'worktree-a', state: 'waiting', kind: 'question', at: '2026-08-23T12:03:00.000Z' })
    ]).terminalSessions['session-a']).toMatchObject({ state: 'closed' })
  })

  it('projects provider profiles, reads legacy profile events, and keeps execution providers immutable', () => {
    const initial = projectEvents([
      event('project', 'project.created', { project }),
      event('workspace', 'project.workspace.selected', { workspacePath: '/workspace/example' }, 'human'),
      event('legacy-profile', 'project.runtime.profile.selected', { profile: 'codex-personal', workspacePath: '/workspace/example' }, 'human'),
      event('agent', 'agent.created', { agent: { id: 'dev', projectId: project.id, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle' } }),
      event('execution', 'execution.created', { execution: { ...execution, id: 'old', status: 'running' } }),
      event('runtime', 'agent.runtime.changed', { agentId: 'dev', provider: 'claude-code', model: 'modelo-ficticio' }, 'human'),
      event('claude-profile', 'project.runtime.profile.selected', { provider: 'claude-code', profile: 'claude-personal', workspacePath: '/workspace/example' }, 'human')
    ])
    expect(initial.projects[project.id]).toMatchObject({ runtimeProfile: 'codex-personal', runtimeProfiles: { 'codex-cli': 'codex-personal', 'claude-code': 'claude-personal' } })
    expect(initial.agents.dev).toMatchObject({ runtime: 'claude-code', model: 'modelo-ficticio' })
    expect(initial.executions.old.provider).toBe('codex-cli')
  })

  it('maps unknown activity kind and tool to safe values', () => {
    const projection = projectEvents([
      event('agent', 'agent.created', { agent: { id: 'dev', projectId: project.id, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working' } }),
      event('activity', 'execution.activity', { executionId: 'r', agentId: 'dev', taskId: 't', kind: 'secret_kind', tool: 'secret_tool', target: 'safe', actionCount: 1 })
    ])
    expect(projection.agents.dev.currentActivity).toMatchObject({ kind: 'message', tool: 'other' })
  })

  it('applies operator project configuration', () => {
    const projection = projectEvents([
      event('project', 'project.created', { project }),
      event('configured', 'project.configured', { name: 'Projeto real', goal: 'Entregar valor real' }, 'human')
    ])
    expect(projection.projects[project.id]).toMatchObject({ name: 'Projeto real', goal: 'Entregar valor real' })
  })

  it('trata o objetivo de exemplo das versões antigas como vazio e aceita salvar sem objetivo', () => {
    const old = event('project', 'project.created', { project: { ...project, goal: 'Configure o projeto e crie sua primeira missão' } })
    expect(projectEvents([old]).projects[project.id].goal).toBe('')
    const cleared = projectEvents([event('project', 'project.created', { project }), event('configured', 'project.configured', { name: 'Projeto real', goal: '' }, 'human')])
    expect(cleared.projects[project.id]).toMatchObject({ name: 'Projeto real', goal: '' })
  })

  it('replays every declared connection kind without collapsing its semantics', () => {
    const connections = [
      { id: 'delegates:maestro:dev', projectId: project.id, sourceId: 'maestro', targetId: 'dev', kind: 'delegates' as const },
      { id: 'review-route:dev', projectId: project.id, sourceId: 'dev', targetId: 'reviewer', kind: 'reviews' as const },
      { id: 'approves:reviewer:human', projectId: project.id, sourceId: 'reviewer', targetId: 'human', kind: 'approves' as const }
    ]
    const projection = projectEvents([
      event('delegation', 'connection.created', { connection: connections[0] }),
      event('review-route', 'connection.created', { connection: connections[1] }),
      event('approval-route', 'connection.created', { connection: connections[2] })
    ])
    expect(Object.values(projection.connections)).toEqual(expect.arrayContaining(connections))
  })

  it('replays versioned specialist definitions and agent references', () => {
    const specialist = { id: 'specialist:dev', projectId: project.id, version: '1.2.0', name: 'Dev', role: 'developer' as const, mission: 'Implementar com evidências.', provider: 'codex-cli' as const, model: 'modelo-de-exemplo', createdAt: base.occurredAt }
    const projection = projectEvents([
      event('specialist', 'specialist.registered', { specialist }),
      event('agent', 'agent.created', { agent: { id: 'dev', projectId: project.id, name: 'Dev', role: 'developer', runtime: 'codex-cli', specialistId: specialist.id, specialistVersion: specialist.version, status: 'idle' } })
    ])
    expect(projection.specialists[specialist.id]).toEqual(specialist)
    expect(projection.agents.dev).toMatchObject({ specialistId: specialist.id, specialistVersion: '1.2.0' })
  })

  it('deduplicates event IDs during replay', () => {
    const created = event('task', 'task.created', { task })
    const projection = projectEvents([created, created])
    expect(projection.events).toHaveLength(1)
    expect(Object.keys(projection.tasks)).toEqual([task.id])
  })

  it('ignores malformed entity payloads without crashing replay', () => {
    const projection = projectEvents([
      event('bad-task', 'task.created', {}),
      event('bad-execution', 'execution.created', { execution: { id: 'only-id' } }),
      event('bad-message', 'message.sent', { from: 'dev' }),
    ])
    expect(projection.events).toHaveLength(3)
    expect(projection.seenEventIds).toEqual({ 'bad-task': true, 'bad-execution': true, 'bad-message': true })
    expect(projection.tasks).toEqual({})
    expect(projection.executions).toEqual({})
    expect(projection.messages).toEqual({})
  })

  it('records evidence on its execution result', () => {
    const projection = projectEvents([
      event('task', 'task.created', { task }),
      event('execution-created', 'execution.created', { execution }),
      event('evidence', 'evidence.recorded', {
        evidence: { id: 'evidence-a', projectId: project.id, taskId: task.id, executionId: execution.id, kind: 'test', label: 'unit tests', command: 'npm test', createdAt: base.occurredAt },
      }),
    ])
    expect(projection.evidence['evidence-a']).toBeDefined()
    expect(projection.executions[execution.id].result?.evidenceIds).toEqual(['evidence-a'])
  })

  it('reads rich evidence fields and still reads old evidence without them', () => {
    const projection = projectEvents([
      event('task', 'task.created', { task }),
      event('execution-created', 'execution.created', { execution }),
      event('evidence-old', 'evidence.recorded', { evidence: { id: 'evidence-old', taskId: task.id, executionId: execution.id, kind: 'file', label: 'Diff Git · 1 arquivo(s)', content: 'diff', createdAt: base.occurredAt } }),
      event('evidence-new', 'evidence.recorded', { evidence: {
        id: 'evidence-new', taskId: task.id, executionId: execution.id, kind: 'file', label: 'Diff Git · 2 arquivo(s)', createdAt: base.occurredAt,
        files: [{ path: 'src/demo.ts', status: 'modified', additions: 18, deletions: 4 }, { path: 'img.bin', status: 'added' }, { path: 'x', status: 'renamed' }, { status: 'added' }],
        status: 'ok', exitCode: 0
      } })
    ])
    expect(projection.evidence['evidence-old']).not.toHaveProperty('files')
    expect(projection.evidence['evidence-new'].files).toEqual([{ path: 'src/demo.ts', status: 'modified', additions: 18, deletions: 4 }, { path: 'img.bin', status: 'added' }])
    expect(projection.evidence['evidence-new']).toMatchObject({ status: 'ok', exitCode: 0 })
  })

  it('replays a contextual envelope with causal metadata', () => {
    const projection = projectEvents([event('context', 'context.shared', { context: {
      id: 'context-a', projectId: project.id, taskId: task.id, sourceAgentId: 'human', kind: 'operator_instruction',
      content: 'Preserve a API pública.', audienceIds: ['dev', 'reviewer'], evidenceIds: [], createdAt: base.occurredAt
    } })])
    expect(projection.contexts['context-a']).toMatchObject({ taskId: task.id, sourceAgentId: 'human', kind: 'operator_instruction' })
  })

  it('projects an addressed threaded agent message', () => {
    const projection = projectEvents([event('message', 'message.sent', {
      taskId: task.id, threadId: 'thread-a', from: 'human', to: 'dev', act: 'request', body: 'Revise o contrato.'
    }, 'human')])
    expect(projection.messages.message).toMatchObject({ taskId: task.id, threadId: 'thread-a', from: 'human', to: 'dev', act: 'request' })
  })

  it('associates evidence that was recorded before its execution event', () => {
    const projection = projectEvents([
      event('task', 'task.created', { task }),
      event('evidence', 'evidence.recorded', {
        evidence: { id: 'evidence-a', projectId: project.id, taskId: task.id, executionId: execution.id, kind: 'test', label: 'unit tests', createdAt: base.occurredAt },
      }),
      event('execution-created', 'execution.created', { execution }),
    ])
    expect(projection.executions[execution.id].result?.evidenceIds).toEqual(['evidence-a'])
  })

  it('does not complete a task without a pending approval', () => {
    const awaitingTask = { ...task, status: 'awaiting_human' as const }
    const projection = projectEvents([
      event('task', 'task.created', { task: awaitingTask }),
      event('grant', 'approval.granted', { approvalId: 'missing', taskId: task.id }),
    ])
    expect(projection.tasks[task.id].status).toBe('awaiting_human')
  })

  it('updates the task timestamp when a transition is applied', () => {
    const later = '2026-08-23T13:00:00.000Z'
    const projection = projectEvents([
      event('task', 'task.created', { task }),
      { ...event('queued', 'task.queued', { taskId: task.id }), occurredAt: later },
    ])
    expect(projection.tasks[task.id].updatedAt).toBe(later)
  })

  it('replays repeated failure facts without crashing startup', () => {
    const queuedTask = { ...task, status: 'queued' as const }
    const projection = projectEvents([
      event('task', 'task.created', { task: queuedTask }),
      event('failed-runtime', 'task.failed', { taskId: task.id, reason: 'runtime failed' }),
      event('failed-compat', 'task.failed', { taskId: task.id, reason: 'same failure' }),
    ])
    expect(projection.tasks[task.id].status).toBe('failed')
    expect(projection.events).toHaveLength(3)
  })

  it('keeps replaying after an impossible legacy transition', () => {
    const failedTask = { ...task, status: 'failed' as const }
    const projection = projectEvents([
      event('task', 'task.created', { task: failedTask }),
      event('legacy-start', 'task.started', { taskId: task.id }),
      event('message', 'message.sent', { from: 'dev', to: 'maestro', body: 'still replayed' }),
    ])
    expect(projection.tasks[task.id].status).toBe('failed')
    expect(Object.values(projection.messages)[0].body).toBe('still replayed')
    expect(projection.events).toHaveLength(3)
  })

  it('derives human stop from the event log across implementation, review, consultations, restarts and legacy logs', () => {
    const humanCancelled = projectEvents([
      event('task', 'task.created', { task }),
      event('queued', 'task.queued', { taskId: task.id }),
      event('exec', 'execution.created', { execution }),
      event('starting', 'execution.starting', { executionId: execution.id, taskId: task.id }),
      event('started', 'execution.started', { executionId: execution.id, taskId: task.id }),
      event('cancelled', 'execution.cancelled', { executionId: execution.id, taskId: task.id, reason: 'Execução cancelada.' }, 'human'),
      event('failed', 'task.failed', { executionId: execution.id, taskId: task.id, reason: 'Execução cancelada.' }, 'human'),
      event('consult', 'execution.created', { execution: { ...execution, id: 'consult-1', kind: 'consultation', agentId: 'reviewer' } }),
      event('consult-done', 'execution.succeeded', { executionId: 'consult-1', taskId: task.id }),
    ])
    expect(isTaskStoppedByHuman(humanCancelled, task.id)).toBe(true)
    expect(findHumanStop(humanCancelled, task.id)?.execution?.id).toBe(execution.id)

    const shutdownCancelled = projectEvents([
      event('task', 'task.created', { task }),
      event('queued', 'task.queued', { taskId: task.id }),
      event('exec', 'execution.created', { execution }),
      event('starting', 'execution.starting', { executionId: execution.id, taskId: task.id }),
      event('started', 'execution.started', { executionId: execution.id, taskId: task.id }),
      event('cancelled', 'execution.cancelled', { executionId: execution.id, taskId: task.id, reason: 'Execução cancelada.' }, 'dev'),
      event('failed', 'task.failed', { executionId: execution.id, taskId: task.id, reason: 'Execução cancelada.' }, 'dev'),
    ])
    expect(isTaskStoppedByHuman(shutdownCancelled, task.id)).toBe(false)

    const restartedAfterStop = projectEvents([
      ...humanCancelled.events,
      event('requeue', 'task.queued', { taskId: task.id, reason: 'rework' }),
      event('exec2', 'execution.created', { execution: { ...execution, id: 'exec-2', attempt: 2 } }),
      event('starting2', 'execution.starting', { executionId: 'exec-2', taskId: task.id }),
      event('started2', 'execution.started', { executionId: 'exec-2', taskId: task.id }),
      event('failed2', 'execution.failed', { executionId: 'exec-2', taskId: task.id, reason: 'erro comum' }, 'dev'),
      event('task-failed2', 'task.failed', { executionId: 'exec-2', taskId: task.id, reason: 'erro comum' }, 'dev'),
    ])
    expect(isTaskStoppedByHuman(restartedAfterStop, task.id)).toBe(false)

    const withSecondTaskFailedNoExecId = projectEvents([
      ...humanCancelled.events,
      event('second-failed', 'task.failed', { taskId: task.id, reason: 'Erro secundário sem executionId.' }, 'system'),
    ])
    expect(isTaskStoppedByHuman(withSecondTaskFailedNoExecId, task.id)).toBe(true)
    expect(findHumanStop(withSecondTaskFailedNoExecId, task.id)?.execution?.id).toBe(execution.id)

    const ordinaryFailedWithSecond = projectEvents([
      event('task', 'task.created', { task }),
      event('queued', 'task.queued', { taskId: task.id }),
      event('exec', 'execution.created', { execution }),
      event('starting', 'execution.starting', { executionId: execution.id, taskId: task.id }),
      event('started', 'execution.started', { executionId: execution.id, taskId: task.id }),
      event('failed', 'execution.failed', { executionId: execution.id, taskId: task.id, reason: 'falha comum' }, 'dev'),
      event('task-failed', 'task.failed', { executionId: execution.id, taskId: task.id, reason: 'falha comum' }, 'dev'),
      event('second-failed', 'task.failed', { taskId: task.id, reason: 'falha secundária' }, 'system'),
    ])
    expect(isTaskStoppedByHuman(ordinaryFailedWithSecond, task.id)).toBe(false)
  })
})
