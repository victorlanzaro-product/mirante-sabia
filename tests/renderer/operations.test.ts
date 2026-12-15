import { describe, expect, it } from 'vitest'
import { projectOperations } from '../../src/renderer/src/operations-model'
import type { Approval, Context, Execution, Message, PolicyConfig, Task } from '../../src/shared/domain'

const task = (id: string, status: Task['status']): Task => ({ id, projectId: 'project-calculator', title: id, objective: id, acceptanceCriteria: ['ok'], dependencyIds: [], assigneeId: 'dev', status, artifactIds: [], executionIds: [], createdAt: '2026-08-27T10:00:00Z', updatedAt: '2026-08-27T10:00:00Z' })
const execution = (id: string, status: Execution['status'], finishedAt?: string): Execution => ({ id, projectId: 'project-calculator', taskId: 'failed', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status, attempt: 1, finishedAt })

describe('operations projection', () => {
  it('groups tasks, usage, gates and shared context from the same state', () => {
    const tasks = [task('queued', 'queued'), task('running', 'in_progress'), task('gate', 'awaiting_human'), task('failed', 'failed'), task('done', 'completed')]
    const executions = [execution('run-active', 'running')]
    executions[0].taskId = 'running'
    executions[0].usage = { outputBytes: 2048, outputLines: 4, inputTokens: 100, cachedInputTokens: 20, outputTokens: 50, estimatedCostUsd: 0.0125 }
    const approvals: Approval[] = [{ id: 'approval', projectId: 'project-calculator', taskId: 'gate', executionId: 'run', status: 'pending', requestedBy: 'reviewer', requestedAt: '2026-08-27T10:00:00Z' }]
    const contexts: Context[] = [{ id: 'context', projectId: 'project-calculator', taskId: 'running', sourceAgentId: 'reviewer', kind: 'decision', content: 'contexto', audienceIds: ['dev'], evidenceIds: [], createdAt: '2026-08-27T10:00:00Z' }]
    const messages: Message[] = [{ id: 'message', projectId: 'project-calculator', taskId: 'running', threadId: 'task:running', from: 'reviewer', to: 'dev', act: 'request', body: 'ajuste', occurredAt: '2026-08-27T10:00:00Z' }]
    const policy: PolicyConfig = { id: 'policy', projectId: 'project-calculator', rules: { planning: 'allow', consultation: 'allow', implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' }, limits: { timeoutMinutes: 30, maxConcurrentExecutions: 2, consecutiveFailureLimit: 2 }, updatedAt: '2026-08-27T10:00:00Z' }
    const result = projectOperations(tasks, executions, approvals, contexts, messages, policy)
    expect(result.lanes.backlog.map((item) => item.task.id)).toEqual(['queued'])
    expect(result.lanes.active.map((item) => item.task.id)).toEqual(['running'])
    expect(result.pendingGates).toBe(1)
    expect(result.activeExecutions).toBe(1)
    expect(result.maxConcurrentExecutions).toBe(2)
    expect(result.contextCount).toBe(1)
    expect(result.handoffCount).toBe(1)
    expect(result.inputTokens).toBe(100)
    expect(result.cachedInputTokens).toBe(20)
    expect(result.outputTokens).toBe(50)
    expect(result.estimatedCostUsd).toBe(0.0125)
    expect(result.costKnown).toBe(true)
    expect(result.tokensKnown).toBe(true)
  })

  it('does not invent a cost when a provider only reports bytes', () => {
    const result = projectOperations([], [execution('run', 'succeeded')], [], [], [], undefined)
    expect(result.inputTokens + result.outputTokens).toBe(0)
    expect(result.tokensKnown).toBe(false)
    expect(result.costKnown).toBe(false)
    expect(result.estimatedCostUsd).toBe(0)
  })

  it('keeps a reported zero as known tokens, distinct from tokens never reported', () => {
    const zero = execution('zero', 'succeeded')
    zero.usage = { outputBytes: 10, outputLines: 1, inputTokens: 0 }
    const costOnly = execution('cost-only', 'succeeded')
    costOnly.usage = { outputBytes: 10, outputLines: 1, estimatedCostUsd: 0.01 }
    expect(projectOperations([], [zero], [], [], [], undefined).tokensKnown).toBe(true)
    const onlyCost = projectOperations([], [costOnly], [], [], [], undefined)
    expect(onlyCost.tokensKnown).toBe(false)
    expect(onlyCost.costKnown).toBe(true)
  })

  it('opens and naturally closes the breaker based on recent implementation outcomes', () => {
    const failures = [execution('f1', 'failed', '2026-08-27T10:01:00Z'), execution('f2', 'timed_out', '2026-08-27T10:02:00Z')]
    const policy = { limits: { maxConcurrentExecutions: 4, consecutiveFailureLimit: 2 } } as PolicyConfig
    expect(projectOperations([], failures, [], [], [], policy).breakerOpen).toBe(true)
    expect(projectOperations([], [...failures, execution('ok', 'succeeded', '2026-08-27T10:03:00Z')], [], [], [], policy).breakerOpen).toBe(false)
  })
})

describe('aprovada e ainda não integrada', () => {
  const task = (id: string) => ({ id, projectId: 'p', title: id, objective: 'o', acceptanceCriteria: [], status: 'completed', assigneeId: 'dev', reviewerId: 'reviewer', createdAt: '2026-01-01T00:00:00.000Z', dependencyIds: [], contextIds: [], executionIds: [] }) as unknown as Parameters<typeof projectOperations>[0][number]
  it('fica no gate humano; só a integrada conta como concluída', () => {
    const result = projectOperations([task('falta'), task('integrada')], [], [], [], [], undefined, new Set(['falta']))
    expect(result.lanes.gate.map((item) => item.task.id)).toEqual(['falta'])
    expect(result.lanes.done.map((item) => item.task.id)).toEqual(['integrada'])
  })
})
