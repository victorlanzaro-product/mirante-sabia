import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// command-service registers IPC handlers at module load time. The workflow
// tests below exercise its pure event commands without starting Electron.
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

import { EventBus } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createTask, decideHumanApproval, decidePlanProposal, sendOperatorMessage, submitReviewDecision } from '../../src/main/command-service'
import { parsePlanProposal } from '../../src/main/plan'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { SqliteEventRepository } from '../../src/infrastructure/sqlite/event-repository'
import type { DomainEvent, Evidence, Execution } from '../../src/shared/domain'

const projectId = 'project-calculator'
const taskId = 'task-calculator'
const paths: string[] = []

afterEach(() => {
  while (paths.length) rmSync(paths.pop()!, { force: true, recursive: true })
})

const event = (
  id: string,
  type: DomainEvent['type'],
  payload: Record<string, unknown>,
  actorId = 'maestro',
  correlationId = 'recovery-run',
): DomainEvent => ({
  id,
  type,
  projectId,
  actorId,
  correlationId,
  occurredAt: `2026-08-23T12:${String(Number(id.replace(/\D/g, '') || 0)).padStart(2, '0')}:00.000Z`,
  payload,
})

async function publish(bus: EventBus, item: DomainEvent) {
  await expect(bus.publish(item)).resolves.toBe(true)
}

function implementation(id: string): Execution {
  return {
    id,
    projectId,
    taskId,
    kind: 'implementation',
    agentId: 'dev',
    provider: 'codex-cli',
    status: 'queued',
    attempt: 1,
  }
}

function review(id: string, parentExecutionId: string): Execution {
  return {
    id,
    projectId,
    taskId,
    kind: 'review',
    agentId: 'reviewer',
    provider: 'codex-cli',
    status: 'queued',
    attempt: 1,
    parentExecutionId,
  }
}

function evidence(id: string, executionId: string, kind: Evidence['kind'] = 'test'): Evidence {
  return {
    id,
    projectId,
    taskId,
    executionId,
    kind,
    label: kind === 'test' ? 'test suite' : 'review summary',
    command: kind === 'test' ? 'npm test' : undefined,
    content: 'persisted evidence',
    createdAt: '2026-08-23T12:30:00.000Z',
  }
}

async function publishSuccessfulExecution(bus: EventBus, execution: Execution, evidenceItem: Evidence) {
  await publish(bus, event(`${execution.id}-created`, 'execution.created', { execution }, execution.agentId))
  await publish(bus, event(`${execution.id}-starting`, 'execution.starting', { executionId: execution.id, taskId }, execution.agentId))
  await publish(bus, event(`${execution.id}-started`, 'execution.started', { executionId: execution.id, taskId }, execution.agentId))
  await publish(bus, event(`${execution.id}-evidence`, 'evidence.recorded', { evidence: evidenceItem }, execution.agentId))
  await publish(bus, event(`${execution.id}-succeeded`, 'execution.succeeded', {
    executionId: execution.id,
    taskId,
    summary: `${execution.kind} succeeded`,
    evidenceIds: [evidenceItem.id],
  }, execution.agentId))
}

describe('vertical slice persistence and recovery', () => {
  it('recovers an operator-created task and selected workspace after restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-project-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const bus = new EventBus(await SqliteEventRepository.open(file))
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace/customer-project')
    const created = await createTask(bus, {
      title: 'Integrar pagamentos', objective: 'Cobrar uma assinatura mensal', scope: 'src/billing',
      acceptanceCriteria: ['Checkout funciona', 'Falhas são recuperáveis']
    })
    const dependent = await createTask(bus, {
      title: 'Exibir recibo', objective: 'Mostrar a cobrança concluída', acceptanceCriteria: ['Recibo usa a cobrança aprovada'], dependencyIds: [created.taskId]
    })
    const { messageId } = await sendOperatorMessage(bus, { taskId: created.taskId, to: 'dev', act: 'inform', body: 'Preserve compatibilidade.' })

    const reopened = new EventBus(await SqliteEventRepository.open(file))
    const recovered = projectEvents(await reopened.list(projectId))
    expect(recovered.projects[projectId].workspacePath).toBe('/workspace/customer-project')
    expect(recovered.tasks[created.taskId]).toMatchObject({
      title: 'Integrar pagamentos', objective: 'Cobrar uma assinatura mensal', status: 'queued'
    })
    expect(recovered.tasks[dependent.taskId]).toMatchObject({ status: 'draft', dependencyIds: [created.taskId] })
    expect(recovered.messages[messageId]).toMatchObject({ to: 'dev', body: 'Preserve compatibilidade.' })
  })

  it('replays execution, evidence and approval gate after reopening SQLite', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-recovery-'))
    paths.push(directory)
    const file = join(directory, 'events.db')

    const firstRepository = await SqliteEventRepository.open(file)
    const firstBus = new EventBus(firstRepository)
    await bootstrapProject(firstBus, { includeExampleTask: true, squad: 'example' })

    const implementationExecution = implementation('implementation-recovery')
    await publishSuccessfulExecution(firstBus, implementationExecution, evidence('evidence-implementation', implementationExecution.id))

    const reviewerExecution = review('review-recovery', implementationExecution.id)
    await publish(firstBus, event('review-requested-recovery', 'review.requested', {
      taskId,
      reviewerId: reviewerExecution.agentId,
      reviewExecutionId: reviewerExecution.id,
      subjectExecutionId: implementationExecution.id,
    }))
    await publishSuccessfulExecution(firstBus, reviewerExecution, evidence('evidence-review', reviewerExecution.id, 'summary'))
    await submitReviewDecision(firstBus, {
      taskId,
      reviewExecutionId: reviewerExecution.id,
      subjectExecutionId: implementationExecution.id,
      approved: true,
      notes: 'Acceptance criteria verified.',
      evidenceIds: ['evidence-review'],
    })

    // Opening a second repository is the same boundary the app crosses after
    // a process restart: the projection must be rebuilt only from durable log.
    const reopenedRepository = await SqliteEventRepository.open(file)
    const reopenedBus = new EventBus(reopenedRepository)
    const recovered = projectEvents(await reopenedBus.list(projectId))
    const approval = Object.values(recovered.approvals)[0]

    expect(recovered.executions[implementationExecution.id]).toMatchObject({
      kind: 'implementation', status: 'succeeded',
      result: { evidenceIds: ['evidence-implementation'] },
    })
    expect(recovered.executions[reviewerExecution.id]).toMatchObject({
      kind: 'review', status: 'succeeded', parentExecutionId: implementationExecution.id,
      result: { evidenceIds: ['evidence-review'] },
    })
    expect(recovered.evidence['evidence-implementation']).toBeDefined()
    expect(recovered.evidence['evidence-review']).toBeDefined()
    expect(approval).toMatchObject({ status: 'pending', executionId: implementationExecution.id })
    expect(recovered.tasks[taskId].status).toBe('awaiting_human')

    await decideHumanApproval(reopenedBus, { approvalId: approval.id, approved: true, reason: 'Approved after recovery.' })

    const afterDecisionRepository = await SqliteEventRepository.open(file)
    const afterDecision = projectEvents(await afterDecisionRepository.list(projectId))
    expect(afterDecision.tasks[taskId].status).toBe('completed')
    expect(afterDecision.approvals[approval.id]).toMatchObject({ status: 'granted', reason: 'Approved after recovery.' })
  })

  it('persists reviewer rejection as a rework gate across restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-rework-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const repository = await SqliteEventRepository.open(file)
    const bus = new EventBus(repository)
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })

    const implementationExecution = implementation('implementation-rework')
    await publishSuccessfulExecution(bus, implementationExecution, evidence('evidence-rework-implementation', implementationExecution.id))
    const reviewerExecution = review('review-rework', implementationExecution.id)
    await publish(bus, event('review-requested-rework', 'review.requested', {
      taskId,
      reviewerId: reviewerExecution.agentId,
      reviewExecutionId: reviewerExecution.id,
      subjectExecutionId: implementationExecution.id,
    }))
    await publishSuccessfulExecution(bus, reviewerExecution, evidence('evidence-rework-review', reviewerExecution.id, 'summary'))

    await submitReviewDecision(bus, {
      taskId,
      reviewExecutionId: reviewerExecution.id,
      subjectExecutionId: implementationExecution.id,
      approved: false,
      notes: 'Missing acceptance criterion: build evidence.',
    })

    const reopened = new EventBus(await SqliteEventRepository.open(file))
    const recovered = projectEvents(await reopened.list(projectId))
    expect(recovered.tasks[taskId].status).toBe('queued')
    expect(recovered.tasks[taskId].currentExecutionId).toBeUndefined()
    expect(recovered.executions[implementationExecution.id].status).toBe('succeeded')
    expect(recovered.executions[reviewerExecution.id]).toMatchObject({ kind: 'review', status: 'succeeded' })
    expect(Object.values(recovered.approvals)).toHaveLength(0)
    expect(recovered.events.some((item) => item.type === 'review.completed' && item.payload.approved === false)).toBe(true)
  })

  it('recovers a pending Mirante proposal and applies it after restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-plan-recovery-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const firstBus = new EventBus(await SqliteEventRepository.open(file))
    await bootstrapProject(firstBus, { squad: 'example' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Plano recuperável.',
      specialists: [
        { key: 'dev', name: 'Dev planejado', role: 'developer', mission: 'Implementar.' },
        { key: 'review', name: 'Review planejado', role: 'reviewer', mission: 'Revisar.' }
      ],
      tasks: [{ key: 'task', title: 'Entrega', objective: 'Entregar', acceptanceCriteria: ['Pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: [] }]
    }), { id: 'recovered-plan', projectId, goal: 'Entregar produto', createdAt: new Date().toISOString() })
    await publish(firstBus, event('plan-before-restart', 'plan.proposed', { plan }))

    const reopened = new EventBus(await SqliteEventRepository.open(file))
    expect(projectEvents(await reopened.list(projectId)).plans[plan.id].status).toBe('proposed')
    await decidePlanProposal(reopened, { planId: plan.id, approved: true })
    const final = projectEvents(await new EventBus(await SqliteEventRepository.open(file)).list(projectId))
    expect(final.plans[plan.id].status).toBe('applied')
    expect(final.tasks['plan-task:recovered-plan:task']).toMatchObject({ status: 'queued' })
  })

  it('reconciles orphaned running executions in a non-active project when given targetProjectId', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-multi-recovery-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const bus = new EventBus(await SqliteEventRepository.open(file))
    const otherProjectId = 'project-secondary-ficticio'
    await bootstrapProject(bus, { squad: 'example' })
    await publish(bus, {
      id: 'sec-proj', type: 'project.created', projectId: otherProjectId, actorId: 'human',
      correlationId: 'sec', occurredAt: '2026-12-16T10:00:00.000Z',
      payload: { project: { id: otherProjectId, name: 'Projeto Secundário', goal: 'Teste', status: 'active', createdAt: '2026-12-16T10:00:00.000Z' } }
    })
    await publish(bus, {
      id: 'sec-exec', type: 'execution.created', projectId: otherProjectId, actorId: 'dev',
      correlationId: 'sec-run', occurredAt: '2026-12-16T10:01:00.000Z',
      payload: { execution: { id: 'orphan-sec-1', projectId: otherProjectId, taskId: 't-sec', kind: 'implementation', agentId: 'dev', provider: 'claude-code', status: 'running', attempt: 1 } }
    })

    const service = registerOrchestrationService(bus, directory)
    try {
      expect(await service.reconcile(otherProjectId)).toBe(1)
      const reconciled = projectEvents(await bus.list(otherProjectId))
      expect(reconciled.executions['orphan-sec-1'].status).toBe('failed')
    } finally {
      await service.shutdown()
    }
  })
})
