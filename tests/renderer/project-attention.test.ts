import { describe, expect, it } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { attentionQueue, projectAttention } from '../../src/renderer/src/project-attention'

const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`
const event = (n: number, type: DomainEvent['type'], actorId: string, payload: unknown): DomainEvent => ({ id: `e${n}`, type, actorId, payload: payload as Record<string, unknown>, projectId: 'p', correlationId: 'c', occurredAt: at(n) })
const agent = (id: string) => ({ ...event(1, 'agent.created', 'human', { agent: { id, projectId: 'p', name: id, role: 'developer', runtime: 'codex-cli', status: 'idle' } }), id: `agent:${id}` })
const task = (id: string, assigneeId: string) => ({ ...event(2, 'task.created', 'human', { task: { id, projectId: 'p', title: id, objective: id, acceptanceCriteria: [], dependencyIds: [], assigneeId, status: 'in_progress', artifactIds: [], executionIds: [], createdAt: at(2), updatedAt: at(2) } }), id: `task:${id}` })
const gate = (n: number, id: string, taskId: string) => ({ ...event(n, 'approval.requested', 'human', { approval: { id, projectId: 'p', taskId, executionId: 'r', status: 'pending', requestedBy: 'human', requestedAt: at(n) } }), id: `approval:${id}` })
const failed = (n: number, id: string, agentId: string, taskId: string, status: 'failed' | 'timed_out' = 'failed') => ({ ...event(n, 'execution.created', agentId, { execution: { id, projectId: 'p', taskId, kind: 'implementation', agentId, provider: 'codex-cli', status, attempt: 1, finishedAt: at(n), error: 'fixture fictícia' } }), id: `execution:${id}` })

describe('projectAttention replay projection', () => {
  it('keeps selected agent B reason and action independent from A', () => {
    const result = projectAttention([agent('A'), agent('B'), task('ta', 'A'), task('tb', 'B'), gate(3, 'ga', 'ta'), failed(4, 'rb', 'B', 'tb')])
    expect(result.A).toMatchObject({ reason: 'gate', action: 'decide' })
    expect(result.B).toMatchObject({ reason: 'failed', action: 'view_error', executionId: 'rb' })
    expect(result.B).not.toHaveProperty('approvalId')
  })

  it('uses the newest provider decision after a provider change and clears one resolved by configured profile', () => {
    const setup = event(0, 'project.created', 'human', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: at(0), workspacePath: '/tmp/fictitious', runtimeProfiles: { 'codex-cli': 'codex-personal' } } })
    const refusal = event(3, 'policy.evaluated', 'a', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'a', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(3) } })
    const changed = event(4, 'agent.runtime.changed', 'human', { agentId: 'a', provider: 'claude-code' })
    const hasClaudeProfile = event(5, 'project.runtime.profile.selected', 'human', { profile: 'claude-personal', provider: 'claude-code', workspacePath: '/tmp/fictitious' })
    expect(projectAttention([setup, agent('a'), refusal]).a.reason).toBe('provider_unavailable')
    expect(projectAttention([setup, agent('a'), refusal, changed, hasClaudeProfile])).not.toHaveProperty('a')
  })

  it('re-evaluates a changed provider without a profile as a fresh missing_profile reason', () => {
    const refusal = event(3, 'policy.evaluated', 'a', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'a', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(3) } })
    const changed = event(4, 'agent.runtime.changed', 'human', { agentId: 'a', provider: 'claude-code' })
    expect(projectAttention([agent('a'), refusal]).a).toMatchObject({ reason: 'provider_unavailable', since: at(3) })
    expect(projectAttention([agent('a'), refusal, changed]).a).toMatchObject({ reason: 'missing_profile', action: 'open_settings', since: at(4) })
    const sameTimestampChange = { ...event(3, 'agent.runtime.changed', 'human', { agentId: 'a', provider: 'claude-code' }), id: 'runtime-same-ms' }
    expect(projectAttention([agent('a'), refusal, sameTimestampChange]).a.reason).toBe('missing_profile')
  })

  it.each(['profile', 'execution'] as const)('clears pre-dispatch attention after %s resolution only after successful execution', (resolution) => {
    const refusal = event(3, 'policy.evaluated', 'human', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Sem perfil para provider', occurredAt: at(3) } })
    const profile = event(4, 'project.runtime.profile.selected', 'human', { profile: 'codex-personal', provider: 'codex-cli', workspacePath: '/tmp/fictitious' })
    const created = event(5, 'execution.created', 'a', { execution: { id: 'new', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'queued', attempt: 1 } })
    const started = event(6, 'execution.started', 'a', { executionId: 'new', taskId: 't' })
    const succeeded = event(7, 'execution.succeeded', 'a', { executionId: 'new', taskId: 't' })
    const initial = [event(0, 'project.created', 'human', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: at(0), runtimeProfiles: {} } }), agent('a'), task('t', 'a'), refusal]
    expect(projectAttention(initial).a.reason).toBe('missing_profile')
    const resolved = resolution === 'profile' ? [...initial, profile] : [...initial, created, started, succeeded]
    expect(projectAttention(resolved.slice(0, -1))).toHaveProperty('a')
    expect(projectAttention(resolved)).not.toHaveProperty('a')
  })

  it('clears provider unavailable attention when a profile is selected for the current provider', () => {
    const refusal = event(3, 'policy.evaluated', 'human', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(3) } })
    const profile = event(4, 'project.runtime.profile.selected', 'human', { profile: 'codex-personal', provider: 'codex-cli', workspacePath: '/tmp/fictitious' })
    const created = event(5, 'execution.created', 'a', { execution: { id: 'new', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'queued', attempt: 1 } })
    const started = event(6, 'execution.started', 'a', { executionId: 'new', taskId: 't' })
    const succeeded = event(7, 'execution.succeeded', 'a', { executionId: 'new', taskId: 't' })
    const initial = [event(0, 'project.created', 'human', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: at(0), runtimeProfiles: {} } }), agent('a'), task('t', 'a'), refusal]
    expect(projectAttention(initial).a.reason).toBe('provider_unavailable')
    expect(projectAttention([...initial, created])).toHaveProperty('a')
    expect(projectAttention([...initial, created, started])).toHaveProperty('a')
    expect(projectAttention([...initial, created, started, succeeded])).not.toHaveProperty('a')
    expect(projectAttention([...initial, profile])).not.toHaveProperty('a')
    expect(projectAttention([...initial, profile, created, started])).not.toHaveProperty('a')
    expect(projectAttention([...initial, profile, created, started, succeeded])).not.toHaveProperty('a')
  })

  it('removes missing profile attention as soon as a profile for the current provider is selected', () => {
    const refusal = event(3, 'policy.evaluated', 'human', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Sem perfil para provider', occurredAt: at(3) } })
    const profile = event(4, 'project.runtime.profile.selected', 'human', { profile: 'codex-personal', provider: 'codex-cli', workspacePath: '/tmp/fictitious' })
    const created = event(5, 'execution.created', 'a', { execution: { id: 'new', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'queued', attempt: 1 } })
    const started = event(6, 'execution.started', 'a', { executionId: 'new', taskId: 't' })
    const succeeded = event(7, 'execution.succeeded', 'a', { executionId: 'new', taskId: 't' })
    const initial = [event(0, 'project.created', 'human', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: at(0), runtimeProfiles: {} } }), agent('a'), task('t', 'a'), refusal]
    expect(projectAttention(initial).a).toMatchObject({ reason: 'missing_profile', since: at(3) })
    expect(projectAttention([...initial, profile])).not.toHaveProperty('a')
    expect(projectAttention([...initial, profile, created])).not.toHaveProperty('a')
    expect(projectAttention([...initial, profile, created, started])).not.toHaveProperty('a')
    expect(projectAttention([...initial, profile, created, started, succeeded])).not.toHaveProperty('a')
  })

  it('removes provider unavailable attention when the denied agent creates a later execution', () => {
    const refusal = event(3, 'policy.evaluated', 'human', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(3) } })
    const created = event(4, 'execution.created', 'a', { execution: { id: 'new', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'queued', attempt: 1 } })
    const started = event(5, 'execution.started', 'a', { executionId: 'new', taskId: 't' })
    const succeeded = event(6, 'execution.succeeded', 'a', { executionId: 'new', taskId: 't' })
    const initial = [event(0, 'project.created', 'human', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: at(0), runtimeProfiles: {} } }), agent('a'), task('t', 'a'), refusal]
    expect(projectAttention(initial).a).toMatchObject({ reason: 'provider_unavailable', since: at(3) })
    expect(projectAttention([...initial, created])).not.toHaveProperty('a')
    expect(projectAttention([...initial, created, started])).not.toHaveProperty('a')
    expect(projectAttention([...initial, created, started, succeeded])).not.toHaveProperty('a')
  })

  it('clears missing profile attention only after a new execution succeeds', () => {
    const refusal = event(3, 'policy.evaluated', 'human', { decision: { id: 'd', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Sem perfil para provider', occurredAt: at(3) } })
    const profile = event(4, 'project.runtime.profile.selected', 'human', { profile: 'codex-personal', provider: 'codex-cli', workspacePath: '/tmp/fictitious' })
    const created = event(5, 'execution.created', 'a', { execution: { id: 'new', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'queued', attempt: 1 } })
    const started = event(6, 'execution.started', 'a', { executionId: 'new', taskId: 't' })
    const succeeded = event(7, 'execution.succeeded', 'a', { executionId: 'new', taskId: 't' })
    const initial = [event(0, 'project.created', 'human', { project: { id: 'p', name: 'fixture', goal: 'fixture', status: 'active', createdAt: at(0), runtimeProfiles: {} } }), agent('a'), task('t', 'a'), refusal]
    expect(projectAttention(initial).a.reason).toBe('missing_profile')
    expect(projectAttention([...initial, profile])).not.toHaveProperty('a')
    expect(projectAttention([...initial, created])).toHaveProperty('a')
    expect(projectAttention([...initial, created, started])).toHaveProperty('a')
    expect(projectAttention([...initial, created, started, succeeded])).not.toHaveProperty('a')
  })

  it('replays an approval resolution and a successful new run without stale attention', () => {
    const approval = gate(3, 'g', 't')
    const approved = event(4, 'approval.granted', 'human', { approvalId: 'g', taskId: 't' })
    const initial = [agent('a'), task('t', 'a'), approval]
    expect(projectAttention(initial).a.reason).toBe('gate')
    expect(projectAttention([...initial, approved])).not.toHaveProperty('a')
    const created = event(4, 'execution.created', 'a', { execution: { id: 'new', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'a', provider: 'codex-cli', status: 'queued', attempt: 2 } })
    const started = event(5, 'execution.started', 'a', { executionId: 'new', taskId: 't' })
    const succeeded = event(6, 'execution.succeeded', 'a', { executionId: 'new', taskId: 't' })
    expect(projectAttention([agent('a'), task('t', 'a'), failed(3, 'old', 'a', 't'), created, started, succeeded])).not.toHaveProperty('a')
  })

  it('ignores unknown status values and tolerates legacy events', () => {
    const unknown = event(3, 'agent.status.changed', 'human', { agentId: 'a', status: 'future-status' })
    expect(() => projectAttention([agent('a'), unknown])).not.toThrow()
    expect(projectAttention([agent('a'), unknown])).toEqual({})
  })

  it('deduplicates gate over plan and failure and sorts equal since by agent id', () => {
    const plan = event(6, 'plan.proposed', 'maestro', { plan: { id: 'plan', projectId: 'p', goal: 'fixture', summary: 'fixture', specialists: [], tasks: [], status: 'proposed', createdAt: at(6) } })
    const events = [agent('z'), agent('a'), task('tz', 'z'), task('ta', 'a'), gate(8, 'gz', 'tz'), failed(7, 'rz', 'z', 'tz'), plan, failed(7, 'ra', 'a', 'ta')]
    const result = projectAttention(events)
    expect(result.z).toMatchObject({ reason: 'gate', action: 'decide' })
    expect(attentionQueue(result).map(({ agentId }) => agentId)).toEqual(['maestro', 'a', 'z'])
    expect(attentionQueue(result)[1].needsYou).toMatchObject({ reason: 'failed', action: 'view_error' })
  })

  it('applies complete priority gate > plan > failed/timed_out > pre-dispatch > blocked', () => {
    const plan = event(5, 'plan.proposed', 'maestro', { plan: { id: 'priority-plan', projectId: 'p', goal: 'fixture', summary: 'fixture', specialists: [], tasks: [], status: 'proposed', createdAt: at(5) } })
    const dispatch = event(4, 'policy.evaluated', 'human', { decision: { id: 'priority-dispatch', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(4) } })
    const blocked = event(3, 'agent.status.changed', 'human', { agentId: 'a', status: 'blocked', reason: 'Dependência fictícia' })
    const events = [agent('a'), task('t', 'a'), blocked, dispatch, failed(6, 'timeout', 'a', 't', 'timed_out'), failed(7, 'failure', 'a', 't'), plan, gate(8, 'g', 't')]
    expect(projectAttention(events).a).toMatchObject({ reason: 'gate', action: 'decide' })
  })

  it.each([
    ['gate', 'plan', 'gate'], ['gate', 'failure', 'gate'], ['gate', 'pre', 'gate'], ['gate', 'blocked', 'gate'],
    ['plan', 'failure', 'plan'], ['plan', 'pre', 'plan'], ['plan', 'blocked', 'plan'],
    ['failure', 'pre', 'failed'], ['failure', 'blocked', 'failed'], ['pre', 'blocked', 'provider_unavailable']
  ] as const)('orders %s above %s', (higher, lower, expected) => {
    const plan = event(5, 'plan.proposed', 'a', { plan: { id: 'matrix-plan', projectId: 'p', goal: 'fixture', summary: 'fixture', specialists: [], tasks: [], status: 'proposed', createdAt: at(5) } })
    const dispatch = event(6, 'policy.evaluated', 'human', { decision: { id: 'matrix-dispatch', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(6) } })
    const blocked = event(7, 'agent.status.changed', 'human', { agentId: 'a', status: 'blocked', reason: 'Dependência fictícia' })
    const failure = failed(4, 'matrix-run', 'a', 't')
    const gateEvent = gate(3, 'matrix-gate', 't')
    const candidates = { gate: gateEvent, plan, failure, pre: dispatch, blocked }
    const winner = projectAttention([agent('a'), task('t', 'a'), candidates[higher], candidates[lower]])
    expect(winner.a.reason).toBe(expected)
  })

  it.each([
    [failed(4, 'earlier-fail', 'a', 't', 'failed'), failed(5, 'later-timeout', 'a', 't', 'timed_out'), 'failed'],
    [event(4, 'policy.evaluated', 'human', { decision: { id: 'provider', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Provider indisponível', occurredAt: at(4) } }), event(5, 'policy.evaluated', 'human', { decision: { id: 'profile', projectId: 'p', action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'a', reason: 'Sem perfil provider', occurredAt: at(5) } }), 'provider_unavailable']
  ] as const)('breaks same-class ties by earliest since', (first, second, reason) => {
    expect(projectAttention([agent('a'), task('t', 'a'), first, second]).a.reason).toBe(reason)
  })

  it('projects timed_out with the ver erro action when it is the only attention reason', () => {
    expect(projectAttention([agent('a'), task('t', 'a'), failed(5, 'timeout-only', 'a', 't', 'timed_out')]).a).toMatchObject({ reason: 'timed_out', action: 'view_error' })
  })

  it('orders waiting entries oldest first, then id, with exact action values', () => {
    const result = projectAttention([agent('b'), agent('a'), task('tb', 'b'), task('ta', 'a'), gate(8, 'gb', 'tb'), gate(8, 'ga', 'ta')])
    expect(attentionQueue(result).map(({ agentId, needsYou }) => [agentId, needsYou.since, needsYou.action])).toEqual([['a', at(8), 'decide'], ['b', at(8), 'decide']])
  })
})
