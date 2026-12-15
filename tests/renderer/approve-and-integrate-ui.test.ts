import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { TaskReviewDialog } from '../../src/renderer/src/TaskReviewDialog'
import { taskReview } from '../../src/renderer/src/task-review-model'
import { Workspace } from '../../src/renderer/src/cerrado/Workspace'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import type { DomainEvent } from '../../src/shared/domain'
import type { IntegrationPreview } from '../../src/shared/bridge'

const P = 'project-ficticio'
const at = (m: number) => `2026-12-15T10:${String(m).padStart(2, '0')}:00.000Z`

function baseEvents(): DomainEvent[] {
  return [
    { id: '1', type: 'project.created', projectId: P, actorId: 'human', correlationId: 'c', occurredAt: at(0), payload: { project: { id: P, name: 'Fictício', goal: 'Testar G4', status: 'active', createdAt: at(0) } } },
    { id: '2', type: 'agent.created', projectId: P, actorId: 'maestro', correlationId: 'c', occurredAt: at(0), payload: { agent: { id: 'maestro', projectId: P, name: 'Maestro', role: 'maestro', runtime: 'codex-cli', status: 'idle' } } },
    { id: '3', type: 'agent.created', projectId: P, actorId: 'maestro', correlationId: 'c', occurredAt: at(0), payload: { agent: { id: 'dev', projectId: P, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle' } } },
    { id: '4', type: 'task.created', projectId: P, actorId: 'maestro', correlationId: 'c', occurredAt: at(1), payload: { task: { id: 't1', projectId: P, title: 'Entrega isolada', objective: 'o', acceptanceCriteria: ['ok'], dependencyIds: [], assigneeId: 'dev', status: 'in_review', artifactIds: [], executionIds: [], createdAt: at(1), updatedAt: at(1) } } },
    { id: '5', type: 'execution.created', projectId: P, actorId: 'dev', correlationId: 'c', occurredAt: at(2), payload: { execution: { id: 'e1', projectId: P, taskId: 't1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, isolation: 'git_worktree', isolationBaseSha: '1'.repeat(40), commitSha: 'a'.repeat(40), workspacePath: '/ficticio/wt/e1', baseWorkspacePath: '/ficticio/repo', result: { summary: 'Implementação fictícia.', evidenceIds: ['evidence:e1:git-diff'] } } } },
    { id: '6', type: 'evidence.recorded', projectId: P, actorId: 'system', correlationId: 'c', occurredAt: at(3), payload: { evidence: { id: 'evidence:e1:git-diff', projectId: P, taskId: 't1', executionId: 'e1', kind: 'file', label: 'Diff Git · 1 arquivo(s)', content: '+linha ficticia', createdAt: at(3) } } },
    { id: '7', type: 'approval.requested', projectId: P, actorId: 'maestro', correlationId: 'c', occurredAt: at(4), payload: { approval: { id: 'ap1', projectId: P, taskId: 't1', executionId: 'e1', status: 'pending', requestedBy: 'maestro', requestedAt: at(4) } } }
  ]
}

describe('G4b · projeção operacional e tela de integração', () => {
  it('entrega aprovada e não integrada aparece em Precisa de você como pedido de integração e some após integrar', () => {
    const approvedEvents: DomainEvent[] = [
      ...baseEvents(),
      { id: '8', type: 'approval.granted', projectId: P, actorId: 'human', correlationId: 'c', occurredAt: at(5), payload: { approvalId: 'ap1', taskId: 't1', executionId: 'e1' } }
    ]
    const opBefore = projectOperational(projectEvents(approvedEvents), { now: Date.parse(at(6)), projectId: P })
    expect(opBefore.requests).toHaveLength(1)
    expect(opBefore.requests[0]).toMatchObject({
      kind: 'delivery_integration',
      reason: 'integration',
      agentId: 'dev',
      taskId: 't1',
      target: { type: 'integration', executionId: 'e1' },
      needsYou: { action: 'integrate', taskId: 't1', executionId: 'e1' }
    })

    const integratedEvents: DomainEvent[] = [
      ...approvedEvents,
      { id: '9', type: 'execution.integrated', projectId: P, actorId: 'system', correlationId: 'c', occurredAt: at(7), payload: { executionId: 'e1', taskId: 't1', commitSha: 'a'.repeat(40), integratedAt: at(7), targetBranch: 'main', targetHeadBefore: '1'.repeat(40), targetHeadAfter: 'b'.repeat(40) } }
    ]
    const opAfter = projectOperational(projectEvents(integratedEvents), { now: Date.parse(at(8)), projectId: P })
    expect(opAfter.requests).toEqual([])
  })

  it('projeto sem Git (shared) aprovado não gera pedido de integração', () => {
    const events = baseEvents().map((ev) => ev.id === '5'
      ? { ...ev, payload: { execution: { ...(ev.payload as { execution: Record<string, unknown> }).execution, isolation: 'shared', commitSha: undefined } } }
      : ev
    )
    events.push({ id: '8', type: 'approval.granted', projectId: P, actorId: 'human', correlationId: 'c', occurredAt: at(5), payload: { approvalId: 'ap1', taskId: 't1', executionId: 'e1' } })
    const op = projectOperational(projectEvents(events), { now: Date.parse(at(6)), projectId: P })
    expect(op.requests).toEqual([])
  })

  it('Workspace mostra ação "Integrar" no pedido em Precisa de você', () => {
    const events: DomainEvent[] = [
      ...baseEvents(),
      { id: '8', type: 'approval.granted', projectId: P, actorId: 'human', correlationId: 'c', occurredAt: at(5), payload: { approvalId: 'ap1', taskId: 't1', executionId: 'e1' } }
    ]
    const state = projectEvents(events)
    const projection = projectOperational(state, { now: Date.parse(at(6)), projectId: P })
    const cast = castFor(events, Object.values(state.agents), P)
    const workAgents = cast.map((member) => {
      const op = projection.agents.find((a) => a.id === member.agentId)!
      return { id: op.id, name: op.name, state: op.state, reason: op.reason, member, requests: projection.requests.filter((r) => r.agentId === op.id) }
    })
    const html = renderToStaticMarkup(createElement(Workspace, {
      mode: 'ade', demo: true, agents: workAgents, selectedAgentId: 'dev',
      onSelectAgent: () => {}, onOpenSession: () => {}, onOpenOffice: () => {},
      requests: projection.requests, onOpenRequest: () => {},
      timeline: [], files: [], projection, maestroMessages: [],
      terminal: null, draft: '', onDraft: () => {}, busy: false, canSend: false,
      onSend: () => {}, onMaestroSend: () => {}, onDrawer: () => {}, usage: []
    }))
    expect(html).toContain('Integrar')
  })

  it('TaskReviewDialog mostra origem, destino, SHAs, resumo e confirmação explícita para integrar (sem push)', () => {
    const events: DomainEvent[] = [
      ...baseEvents(),
      { id: '8', type: 'approval.granted', projectId: P, actorId: 'human', correlationId: 'c', occurredAt: at(5), payload: { approvalId: 'ap1', taskId: 't1', executionId: 'e1' } }
    ]
    const state = projectEvents(events)
    const review = taskReview({
      projectId: P,
      task: state.tasks['t1'],
      executions: Object.values(state.executions),
      evidence: Object.values(state.evidence),
      agents: Object.values(state.agents)
    }, 'e1')!
    const preview: IntegrationPreview = {
      executionId: 'e1',
      taskId: 't1',
      taskTitle: 'Entrega isolada',
      sourceWorktreePath: '/ficticio/wt/e1',
      sourceCommitSha: 'a'.repeat(40),
      sourceBaseSha: '1'.repeat(40),
      targetWorkspacePath: '/ficticio/repo',
      targetBranch: 'main',
      targetHeadSha: '2'.repeat(40),
      targetDirty: false,
      targetDetached: false,
      summary: 'Implementação fictícia.',
      alreadyIntegrated: false,
      canIntegrate: true
    }
    const html = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review,
      onClose: () => {},
      integration: { busy: false, preview, onIntegrate: () => {} }
    }))
    expect(html).toContain('/ficticio/wt/e1')
    expect(html).toContain('main')
    expect(html).toContain('aaaaaaa')
    expect(html).toContain('2222222')
    expect(html).toContain('Implementação fictícia.')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('Integrar na branch local')
    expect(html).toMatch(/nunca faz push|sem push/i)
  })
})
