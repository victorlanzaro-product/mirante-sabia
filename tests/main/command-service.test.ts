import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
import { ipcMain } from 'electron'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, configureAgent, configureProject, createAgent, createConnection, createTask, decideHumanApproval, decidePlanProposal, editPlanProposal, issueAgentInstruction, registerCommandService, sendOperatorMessage, shareTaskContext, submitReviewDecision, setAgentRuntime } from '../../src/main/command-service'
import { parsePlanProposal } from '../../src/main/plan'
import { resolvePlanSpecialistAgents } from '../../src/shared/plan-agents'
import { configurePolicy } from '../../src/main/policy-service'
import type { Approval, DomainEvent, Execution } from '../../src/shared/domain'

const projectId = 'project-calculator'

async function emit(bus: EventBus, event: DomainEvent) { await bus.publish(event) }

describe('command service', () => {
  it('does not expose project creation through a forged bootstrap IPC projectId', async () => {
    vi.mocked(ipcMain.handle).mockClear()
    const bus = new EventBus(new MemoryEventRepository())
    registerCommandService(bus)
    const handler = vi.mocked(ipcMain.handle).mock.calls.find(([channel]) => channel === 'mirante:commands:bootstrap')?.[1]
    expect(handler).toBeDefined()
    await (handler as (event: never, ...args: unknown[]) => Promise<void>)({} as never, 'renderer-invented-id')

    await expect(bus.list('renderer-invented-id')).resolves.toEqual([])
    expect(projectEvents(await bus.list(projectId)).projects[projectId]).toBeDefined()
  })

  it('starts a fresh installation without a demo task and accepts project configuration', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    let state = projectEvents(await bus.list(projectId))
    expect(Object.values(state.tasks)).toHaveLength(0)
    expect(state.projects[projectId].name).toBe('Meu projeto')
    await configureProject(bus, { name: 'Portal do cliente', goal: 'Automatizar o atendimento com segurança' })
    state = projectEvents(await bus.list(projectId))
    expect(state.projects[projectId]).toMatchObject({ name: 'Portal do cliente', goal: 'Automatizar o atendimento com segurança' })
  })

  it('creates a real queued task from operator input', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const result = await createTask(bus, {
      title: 'Criar autenticação', objective: 'Permitir login seguro', scope: 'src/auth',
      acceptanceCriteria: ['Login válido funciona', 'Testes passam']
    })
    const created = projectEvents(await bus.list(projectId)).tasks[result.taskId]
    expect(created).toMatchObject({ title: 'Criar autenticação', objective: 'Permitir login seguro', scope: 'src/auth', status: 'queued', assigneeId: 'dev' })
  })

  it('changes runtime for executable agents and rejects humans, unregistered providers, and active runs', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await expect(setAgentRuntime(bus, { agentId: 'human', provider: 'claude-code' })).rejects.toThrow('humano')
    await expect(setAgentRuntime(bus, { agentId: 'dev', provider: 'provider-desconhecido' })).rejects.toThrow('não registrado')
    await setAgentRuntime(bus, { agentId: 'dev', provider: 'openai-compatible', model: 'gpt-4o-mini' })
    expect(projectEvents(await bus.list(projectId)).agents.dev).toMatchObject({ runtime: 'openai-compatible', model: 'gpt-4o-mini' })
    await configureAgent(bus, { agentId: 'dev', provider: 'openai-compatible', model: 'modelo-api-ficticio' })
    expect(projectEvents(await bus.list(projectId)).agents.dev).toMatchObject({ runtime: 'openai-compatible', model: 'modelo-api-ficticio' })
    await setAgentRuntime(bus, { agentId: 'dev', provider: 'claude-code', model: 'modelo-ficticio' })
    expect(projectEvents(await bus.list(projectId)).agents.dev).toMatchObject({ runtime: 'claude-code', model: 'modelo-ficticio' })
    const active: Execution = { id: 'active-run', projectId, taskId: 'task-calculator', kind: 'implementation', agentId: 'dev', provider: 'claude-code', status: 'running', attempt: 1 }
    await emit(bus, { id: 'active-execution', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'active', occurredAt: new Date().toISOString(), payload: { execution: active } })
    await expect(setAgentRuntime(bus, { agentId: 'dev', provider: 'codex-cli' })).rejects.toThrow('execução ativa')
  })

  it('rejects Cursor for developer agents on every direct Main creation or configuration path', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const before = (await bus.list(projectId)).length

    await expect(createAgent(bus, { name: 'Cursor Dev', role: 'developer', mission: 'Implementar.', provider: 'cursor-agent' }))
      .rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    await expect(setAgentRuntime(bus, { agentId: 'dev', provider: 'cursor-agent' }))
      .rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    await expect(configureAgent(bus, { agentId: 'dev', provider: 'cursor-agent' }))
      .rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')

    expect((await bus.list(projectId)).length).toBe(before)
    expect(projectEvents(await bus.list(projectId)).agents.dev.runtime).toBe('codex-cli')
  })

  it('creates specialists and uses a configurable review route', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const frontend = await createAgent(bus, { name: 'Frontend', role: 'developer', mission: 'Construir interfaces acessíveis.', model: 'modelo-de-exemplo' })
    const uxReviewer = await createAgent(bus, { name: 'UX Reviewer', role: 'reviewer', mission: 'Validar acessibilidade e clareza.' })
    const route = await createConnection(bus, { sourceId: frontend.agentId, targetId: uxReviewer.agentId, kind: 'reviews' })
    const delegation = await createConnection(bus, { sourceId: 'maestro', targetId: frontend.agentId, kind: 'delegates' })
    const approval = await createConnection(bus, { sourceId: uxReviewer.agentId, targetId: 'human', kind: 'approves' })
    const created = await createTask(bus, {
      title: 'Tela de acesso', objective: 'Criar login', acceptanceCriteria: ['Fluxo acessível'], assigneeId: frontend.agentId
    })
    const state = projectEvents(await bus.list(projectId))
    expect(state.agents[frontend.agentId]).toMatchObject({ name: 'Frontend', role: 'developer', mission: 'Construir interfaces acessíveis.', model: 'modelo-de-exemplo' })
    expect(Object.values(state.specialists)).toContainEqual(expect.objectContaining({ name: 'Frontend', version: '1.0.0', model: 'modelo-de-exemplo' }))
    expect(state.connections[route.connectionId]).toMatchObject({ sourceId: frontend.agentId, targetId: uxReviewer.agentId, kind: 'reviews' })
    expect(state.connections[delegation.connectionId]).toMatchObject({ sourceId: 'maestro', targetId: frontend.agentId, kind: 'delegates' })
    expect(state.connections[approval.connectionId]).toMatchObject({ sourceId: uxReviewer.agentId, targetId: 'human', kind: 'approves' })
    expect(state.tasks[created.taskId].assigneeId).toBe(frontend.agentId)
    await expect(createConnection(bus, { sourceId: uxReviewer.agentId, targetId: frontend.agentId, kind: 'reviews' })).resolves.toMatchObject({ connectionId: `reviews:${uxReviewer.agentId}:${frontend.agentId}` })
    await expect(createConnection(bus, { sourceId: 'dev', targetId: 'human', kind: 'delegates' })).rejects.toThrow('Delegation must connect')
    await expect(createConnection(bus, { sourceId: frontend.agentId, targetId: 'human', kind: 'approves' })).resolves.toMatchObject({ connectionId: `approves:${frontend.agentId}:human` })
    await expect(createConnection(bus, { sourceId: 'maestro', targetId: frontend.agentId, kind: 'delegates' })).resolves.toEqual({ connectionId: delegation.connectionId })
  })

  it('não entrega implementação ao revisor, mesmo quando ele foi o último ligado ao Mirante', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus)
    const developer = await createAgent(bus, { name: 'Dev fictício', role: 'developer', mission: 'Implementar.' })
    const reviewer = await createAgent(bus, { name: 'Revisor fictício', role: 'reviewer', mission: 'Revisar.' })
    const checker = await createAgent(bus, { name: 'Conferente fictício', role: 'specialist', mission: 'Conferir.' })
    await createConnection(bus, { sourceId: 'maestro', targetId: developer.agentId, kind: 'delegates' })
    await createConnection(bus, { sourceId: 'maestro', targetId: reviewer.agentId, kind: 'delegates' })
    await createConnection(bus, { sourceId: 'maestro', targetId: checker.agentId, kind: 'delegates' })
    await createConnection(bus, { sourceId: developer.agentId, targetId: checker.agentId, kind: 'reviews' })
    const { taskId: created } = await createTask(bus, { title: 'Pedido rápido', objective: 'Implementar', acceptanceCriteria: ['Pronto'] })
    expect(projectEvents(await bus.list(projectId)).tasks[created].assigneeId).toBe(developer.agentId)
  })

  it('sem quem execute, avisa e não cria tarefa para o revisor', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus)
    const reviewer = await createAgent(bus, { name: 'Revisor fictício', role: 'reviewer', mission: 'Revisar.' })
    await createConnection(bus, { sourceId: 'maestro', targetId: reviewer.agentId, kind: 'delegates' })
    const request = { title: 'Pedido fictício', objective: 'Implementar', acceptanceCriteria: ['Pronto'] }
    await expect(createTask(bus, request)).rejects.toThrow('Falta no time quem execute')
    expect(Object.keys(projectEvents(await bus.list(projectId)).tasks)).toEqual([])
    const developer = await createAgent(bus, { name: 'Dev fictício', role: 'developer', mission: 'Implementar.' })
    const { taskId: created } = await createTask(bus, request)
    expect(projectEvents(await bus.list(projectId)).tasks[created].assigneeId).toBe(developer.agentId)
  })

  it('especialistas que se revisam continuam recebendo pedidos', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus)
    const first = await createAgent(bus, { name: 'Especialista A', role: 'specialist', mission: 'Implementar.' })
    const second = await createAgent(bus, { name: 'Especialista B', role: 'specialist', mission: 'Implementar.' })
    await createConnection(bus, { sourceId: first.agentId, targetId: second.agentId, kind: 'reviews' })
    await createConnection(bus, { sourceId: second.agentId, targetId: first.agentId, kind: 'reviews' })
    const { taskId: created } = await createTask(bus, { title: 'Pedido fictício', objective: 'Implementar', acceptanceCriteria: ['Pronto'] })
    expect([first.agentId, second.agentId]).toContain(projectEvents(await bus.list(projectId)).tasks[created].assigneeId)
  })

  it('lets the Mirante delegation choose the developer when a task has no explicit assignee', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const specialist = await createAgent(bus, { name: 'Delegated Frontend', role: 'developer', mission: 'Construir a interface.' })
    await createConnection(bus, { sourceId: 'maestro', targetId: specialist.agentId, kind: 'delegates' })
    const task = await createTask(bus, { title: 'Missão delegada', objective: 'Usar a rota do Canvas', acceptanceCriteria: ['Rota aplicada'] })
    expect(projectEvents(await bus.list(projectId)).tasks[task.taskId].assigneeId).toBe(specialist.agentId)
  })

  it('rejects unsafe or oversized model identifiers', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await expect(createAgent(bus, { name: 'Invalid', role: 'developer', mission: 'test', model: 'model with spaces' })).rejects.toThrow('model must not contain whitespace')
    await expect(createAgent(bus, { name: 'Too long', role: 'developer', mission: 'test', model: 'x'.repeat(121) })).rejects.toThrow('at most 120')
  })

  it('persists validated context for an explicit agent audience', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const context = await shareTaskContext(bus, {
      taskId: 'task-calculator', content: 'Use TypeScript estrito.', audienceIds: ['dev', 'reviewer']
    })
    const state = projectEvents(await bus.list(projectId))
    expect(state.contexts[context.id]).toMatchObject({
      taskId: 'task-calculator', sourceAgentId: 'human', kind: 'operator_instruction',
      content: 'Use TypeScript estrito.', audienceIds: ['dev', 'reviewer']
    })
    await expect(shareTaskContext(bus, {
      taskId: 'task-calculator', content: 'segredo', audienceIds: ['missing']
    })).rejects.toThrow('Audience agent does not exist')
  })

  it('derives the developer and connected reviewer as Context Pack recipients', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const context = await shareTaskContext(bus, { taskId: 'task-calculator', content: 'Decisão de arquitetura.', audienceIds: [] })
    expect(context.audienceIds).toEqual(['dev', 'reviewer'])
  })

  it('sends a validated operator message to an agent inbox', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const { messageId } = await sendOperatorMessage(bus, {
      taskId: 'task-calculator', to: 'dev', act: 'request', body: 'Inclua testes de teclado.'
    })
    expect(projectEvents(await bus.list(projectId)).messages[messageId]).toMatchObject({
      taskId: 'task-calculator', threadId: 'task:task-calculator', from: 'human', to: 'dev', act: 'request', body: 'Inclua testes de teclado.'
    })
    await expect(sendOperatorMessage(bus, {
      taskId: 'task-calculator', to: 'missing', body: 'não entregue'
    })).rejects.toThrow('Recipient agent does not exist')
  })

  it('bootstraps the operational entities exactly once', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const first = await bus.list(projectId)
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const second = await bus.list(projectId)
    const projection = projectEvents(second)

    expect(second).toHaveLength(first.length)
    expect(Object.keys(projection.projects)).toEqual([projectId])
    expect(Object.keys(projection.agents)).toHaveLength(4)
    expect(projection.tasks['task-calculator'].status).toBe('queued')
    expect(Object.keys(projection.connections)).toHaveLength(3)
  })

  it('rejects a decision when no approval is pending', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await expect(decideHumanApproval(bus, { approvalId: 'missing', approved: true })).rejects.toThrow('Approval is not pending')
  })

  it('accepts review only for a succeeded reviewer execution linked to the implementation', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const occurredAt = new Date().toISOString()
    const task = projectEvents(await bus.list(projectId)).tasks['task-calculator']
    const implementation: Execution = { id: 'implementation-a', projectId, taskId: task.id, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1 }
    const review: Execution = { id: 'review-a', projectId, taskId: task.id, kind: 'review', agentId: 'reviewer', provider: 'codex-cli', status: 'succeeded', attempt: 1, parentExecutionId: implementation.id }
    task.status = 'in_review'
    await emit(bus, { id: 'task-in-review', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'test', occurredAt, payload: { task } })
    await emit(bus, { id: 'implementation', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'test', occurredAt, payload: { execution: implementation } })
    await emit(bus, { id: 'review', type: 'execution.created', projectId, actorId: 'reviewer', correlationId: 'test', occurredAt, payload: { execution: review } })

    await expect(submitReviewDecision(bus, {
      taskId: task.id, reviewExecutionId: review.id, subjectExecutionId: 'wrong', approved: true, notes: 'ok'
    })).rejects.toThrow('Implementation execution has not succeeded')

    await submitReviewDecision(bus, {
      taskId: task.id, reviewExecutionId: review.id, subjectExecutionId: implementation.id, approved: true, notes: 'Critérios atendidos.'
    })
    expect((await bus.list(projectId)).slice(-3)).toMatchObject([
      { type: "approval.requested", actorId: "maestro", correlationId: review.id },
      { type: "agent.status.changed", actorId: "system", correlationId: review.id, payload: { agentId: review.agentId, status: "idle" } },
      { type: "agent.status.changed", actorId: "system", correlationId: review.id, payload: { agentId: "human", status: "waiting" } }
    ])
    const state = projectEvents(await bus.list(projectId))
    expect(state.tasks[task.id].status).toBe('awaiting_human')
    expect(Object.values(state.approvals)).toHaveLength(1)
    expect(Object.values(state.approvals)[0].executionId).toBe(implementation.id)
  })

  it('does not open an approval gate when the reviewer has no human approval route', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const reviewer = await createAgent(bus, { name: 'Unrouted Reviewer', role: 'reviewer', mission: 'Revisar sem rota de aprovação.' })
    // Histórico antigo: hoje createConnection já cria a rota de aprovação junto.
    await emit(bus, { id: 'legacy-route', type: 'connection.created', projectId, actorId: 'human', correlationId: 'unrouted', occurredAt: new Date().toISOString(), payload: { connection: { id: 'review-route:dev', projectId, sourceId: 'dev', targetId: reviewer.agentId, kind: 'reviews' } } })
    const created = await createTask(bus, { title: 'Entrega sem gate', objective: 'Validar uma rota incompleta', acceptanceCriteria: ['Erro explícito'] })
    const occurredAt = new Date().toISOString()
    const state = projectEvents(await bus.list(projectId))
    const task = { ...state.tasks[created.taskId], status: 'in_review' as const }
    const implementation: Execution = { id: 'implementation-unrouted', projectId, taskId: task.id, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1 }
    const review: Execution = { id: 'review-unrouted', projectId, taskId: task.id, kind: 'review', agentId: reviewer.agentId, provider: 'codex-cli', status: 'succeeded', attempt: 1, parentExecutionId: implementation.id }
    await emit(bus, { id: 'task-unrouted', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'unrouted', occurredAt, payload: { task } })
    await emit(bus, { id: 'implementation-unrouted', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'unrouted', occurredAt, payload: { execution: implementation } })
    await emit(bus, { id: 'review-unrouted', type: 'execution.created', projectId, actorId: reviewer.agentId, correlationId: 'unrouted', occurredAt, payload: { execution: review } })
    await expect(submitReviewDecision(bus, {
      taskId: task.id, reviewExecutionId: review.id, subjectExecutionId: implementation.id, approved: true, notes: 'Pronto.'
    })).rejects.toThrow('no approval route')
    expect(Object.values(projectEvents(await bus.list(projectId)).approvals)).toHaveLength(0)
  })

  it('shares rejected review feedback back to the developer', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const occurredAt = new Date().toISOString()
    const task = { ...projectEvents(await bus.list(projectId)).tasks['task-calculator'], status: 'in_review' as const }
    const implementation: Execution = { id: 'implementation-b', projectId, taskId: task.id, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1 }
    const review: Execution = { id: 'review-b', projectId, taskId: task.id, kind: 'review', agentId: 'reviewer', provider: 'codex-cli', status: 'succeeded', attempt: 1, parentExecutionId: implementation.id }
    await emit(bus, { id: 'task-review-b', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'test-b', occurredAt, payload: { task } })
    await emit(bus, { id: 'implementation-b', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'test-b', occurredAt, payload: { execution: implementation } })
    await emit(bus, { id: 'review-b', type: 'execution.created', projectId, actorId: 'reviewer', correlationId: 'test-b', occurredAt, payload: { execution: review } })
    await submitReviewDecision(bus, { taskId: task.id, reviewExecutionId: review.id, subjectExecutionId: implementation.id, approved: false, notes: 'Adicione testes.', evidenceIds: ['evidence-b'] })
    const contexts = Object.values(projectEvents(await bus.list(projectId)).contexts)
    expect(contexts).toContainEqual(expect.objectContaining({ kind: 'review_feedback', content: 'Adicione testes.', audienceIds: ['dev'], executionId: review.id }))
  })

  it('completes only a task with a matching pending approval', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const occurredAt = new Date().toISOString()
    const task = projectEvents(await bus.list(projectId)).tasks['task-calculator']
    task.status = 'in_review'
    await emit(bus, { id: 'task-review', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'test', occurredAt, payload: { task } })
    // Execução antiga, sem `isolation`: existe na projeção, então segue aprovável.
    const legacy: Execution = { id: 'execution-a', projectId, taskId: task.id, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1 }
    await emit(bus, { id: 'execution-a', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'test', occurredAt, payload: { execution: legacy } })
    const approval: Approval = { id: 'approval-a', projectId, taskId: task.id, executionId: 'execution-a', status: 'pending', requestedBy: 'maestro', requestedAt: occurredAt }
    await emit(bus, { id: 'approval', type: 'approval.requested', projectId, actorId: 'maestro', correlationId: 'test', occurredAt, payload: { approval } })

    await decideHumanApproval(bus, { approvalId: approval.id, approved: true })
    const projection = projectEvents(await bus.list(projectId))
    expect(projection.tasks[task.id].status).toBe('completed')
    expect(projection.approvals[approval.id].status).toBe('granted')
  })

  it('blocks approving when the approval points to an execution missing from the projection', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const occurredAt = new Date().toISOString()
    const task = projectEvents(await bus.list(projectId)).tasks['task-calculator']
    task.status = 'in_review'
    await emit(bus, { id: 'task-review-m', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'test-m', occurredAt, payload: { task } })
    const approval: Approval = { id: 'approval-m', projectId, taskId: task.id, executionId: 'execution-inexistente', status: 'pending', requestedBy: 'maestro', requestedAt: occurredAt }
    await emit(bus, { id: 'approval-m', type: 'approval.requested', projectId, actorId: 'maestro', correlationId: 'test-m', occurredAt, payload: { approval } })

    await expect(decideHumanApproval(bus, { approvalId: approval.id, approved: true })).rejects.toThrow(/execução desta entrega não foi encontrada/)
    const projection = projectEvents(await bus.list(projectId))
    expect(projection.tasks[task.id].status).toBe('awaiting_human')
    expect(projection.approvals[approval.id].status).toBe('pending')
  })

  it('keeps dependent tasks blocked and unlocks them with prerequisite context after approval', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const prerequisite = await createTask(bus, { title: 'Definir API', objective: 'Definir contrato', acceptanceCriteria: ['Contrato aprovado'] })
    const dependent = await createTask(bus, {
      title: 'Construir UI', objective: 'Consumir o contrato', acceptanceCriteria: ['Tela integrada'], dependencyIds: [prerequisite.taskId]
    })
    let state = projectEvents(await bus.list(projectId))
    expect(state.tasks[dependent.taskId]).toMatchObject({ status: 'draft', dependencyIds: [prerequisite.taskId] })

    const occurredAt = new Date().toISOString()
    const readyForApproval = { ...state.tasks[prerequisite.taskId], status: 'in_review' as const }
    const implementation: Execution = {
      id: 'dag-implementation', projectId, taskId: prerequisite.taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli',
      status: 'succeeded', attempt: 1, result: { summary: 'Contrato GET /profile definido.', evidenceIds: ['contract-evidence'] }
    }
    await emit(bus, { id: 'dag-task-review', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'dag', occurredAt, payload: { task: readyForApproval } })
    await emit(bus, { id: 'dag-execution', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'dag', occurredAt, payload: { execution: implementation } })
    const approval: Approval = { id: 'dag-approval', projectId, taskId: prerequisite.taskId, executionId: implementation.id, status: 'pending', requestedBy: 'maestro', requestedAt: occurredAt }
    await emit(bus, { id: 'dag-approval-requested', type: 'approval.requested', projectId, actorId: 'maestro', correlationId: 'dag', occurredAt, payload: { approval } })

    await decideHumanApproval(bus, { approvalId: approval.id, approved: true })
    state = projectEvents(await bus.list(projectId))
    expect(state.tasks[prerequisite.taskId].status).toBe('completed')
    expect(state.tasks[dependent.taskId].status).toBe('queued')
    expect(Object.values(state.contexts)).toContainEqual(expect.objectContaining({
      taskId: dependent.taskId, kind: 'decision', content: expect.stringContaining('Contrato GET /profile definido.'), audienceIds: ['dev', 'reviewer']
    }))
    expect(Object.values(state.messages)).toContainEqual(expect.objectContaining({ from: 'maestro', to: 'dev', taskId: dependent.taskId, act: 'request' }))
  })

  it('applies a pending Mirante proposal only after the human decision', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'starter' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'API antes da interface.',
      specialists: [
        { key: 'dev', name: 'Planned Dev', role: 'developer', mission: 'Implementar o plano.' },
        { key: 'review', name: 'Planned Reviewer', role: 'reviewer', mission: 'Revisar o plano.' }
      ],
      tasks: [
        { key: 'api', title: 'API', objective: 'Criar API', acceptanceCriteria: ['API pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: [] },
        { key: 'ui', title: 'UI', objective: 'Criar UI', acceptanceCriteria: ['UI pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: ['api'] }
      ]
    }), { id: 'plan-test', projectId, goal: 'Criar produto', createdAt: new Date().toISOString() })
    await emit(bus, { id: 'plan-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: 'plan-test', occurredAt: plan.createdAt, payload: { plan } })
    expect(Object.values(projectEvents(await bus.list(projectId)).tasks)).toHaveLength(0)
    await decidePlanProposal(bus, { planId: plan.id, approved: true })
    const state = projectEvents(await bus.list(projectId))
    const plannedTasks = Object.values(state.tasks)
    expect(state.plans[plan.id].status).toBe('applied')
    expect(Object.values(state.agents).filter((agent) => agent.id.startsWith('plan-agent:'))).toHaveLength(2)
    expect(plannedTasks).toHaveLength(2)
    expect(plannedTasks.find((task) => task.title === 'API')).toMatchObject({ status: 'queued', dependencyIds: [] })
    expect(plannedTasks.find((task) => task.title === 'UI')).toMatchObject({ status: 'draft', dependencyIds: ['plan-task:plan-test:api'] })
    const plannedDev = Object.values(state.agents).find((agent) => agent.name === 'Planned Dev')!
    const plannedReviewer = Object.values(state.agents).find((agent) => agent.name === 'Planned Reviewer')!
    expect(Object.values(state.connections)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: 'maestro', targetId: plannedDev.id, kind: 'delegates' }),
      expect.objectContaining({ sourceId: plannedDev.id, targetId: plannedReviewer.id, kind: 'reviews' }),
      expect.objectContaining({ sourceId: plannedReviewer.id, targetId: 'human', kind: 'approves' })
    ]))
  })

  it('creates a one-agent team without review and keeps the project review preference', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'starter' })
    await configureProject(bus, { name: 'Projeto de teste', goal: 'Entregar com um especialista', reviewPreference: 'as-needed' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Uma especialista executa e a pessoa aprova a entrega.',
      specialists: [{ key: 'implementadora', name: 'Arara', mission: 'Implementar com testes.', provider: 'codex-cli' }],
      tasks: [{ key: 'entrega', title: 'Entregar', objective: 'Concluir a mudança', acceptanceCriteria: ['Entrega pronta'], assigneeKey: 'implementadora', dependencyKeys: [] }]
    }), { id: 'plan-one-agent', projectId, goal: 'Entregar com um especialista', createdAt: new Date().toISOString() })
    await emit(bus, { id: 'plan-one-agent-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })

    await decidePlanProposal(bus, { planId: plan.id, approved: true })
    const state = projectEvents(await bus.list(projectId))
    const specialist = Object.values(state.agents).find((agent) => agent.name === 'Arara')
    expect(state.projects[projectId].reviewPreference).toBe('as-needed')
    expect(specialist).toMatchObject({ role: 'specialist', mission: 'Implementar com testes.' })
    expect(Object.values(state.connections)).toContainEqual(expect.objectContaining({ sourceId: 'maestro', targetId: specialist?.id, kind: 'delegates' }))
    expect(Object.values(state.connections).some((connection) => connection.kind === 'reviews' && connection.sourceId === specialist?.id)).toBe(false)
    expect(Object.values(state.tasks).find((task) => task.title === 'Entregar')).toMatchObject({ assigneeId: specialist?.id })
  })

  it('rejects a Cursor specialist assigned to editing before creating plan artifacts', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'starter' })
    await configureProject(bus, { name: 'Projeto de teste', goal: 'Editar com segurança', reviewPreference: 'as-needed' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Cursor não deve editar.',
      specialists: [{ key: 'cursor', name: 'Cursor', role: 'specialist', mission: 'Implementar.', provider: 'cursor-agent' }],
      tasks: [{ key: 'entrega', title: 'Entregar', objective: 'Editar', acceptanceCriteria: ['Pronto'], assigneeKey: 'cursor', dependencyKeys: [] }]
    }), { id: 'plan-cursor-writer', projectId, goal: 'Editar com segurança', createdAt: new Date().toISOString() })
    await emit(bus, { id: 'plan-cursor-writer-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })

    await expect(decidePlanProposal(bus, { planId: plan.id, approved: true })).rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    const state = projectEvents(await bus.list(projectId))
    expect(Object.values(state.agents).some((agent) => agent.name === 'Cursor')).toBe(false)
    expect(Object.values(state.tasks).some((task) => task.title === 'Entregar')).toBe(false)
    expect(state.plans[plan.id].status).toBe('proposed')
  })

  it('does not create agents when an always-review project receives a proposal without reviewers', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'starter' })
    await configureProject(bus, { name: 'Projeto de teste', goal: 'Revisar sempre', reviewPreference: 'always' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Proposta sem revisor.',
      specialists: [{ key: 'solo', name: 'Solo', mission: 'Executar.' }],
      tasks: [{ key: 'entrega', title: 'Entregar', objective: 'Concluir', acceptanceCriteria: ['Pronto'], assigneeKey: 'solo', dependencyKeys: [] }]
    }), { id: 'plan-always-review', projectId, goal: 'Revisar sempre', createdAt: new Date().toISOString() })
    await emit(bus, { id: 'plan-always-review-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })

    await expect(decidePlanProposal(bus, { planId: plan.id, approved: true })).rejects.toThrow('exige revisor')
    const state = projectEvents(await bus.list(projectId))
    expect(Object.values(state.agents).some((agent) => agent.name === 'Solo')).toBe(false)
    expect(Object.values(state.tasks).some((task) => task.title === 'Entregar')).toBe(false)
  })

  const twoRolePlan = (id: string, names: [string, string]) => parsePlanProposal(JSON.stringify({
    summary: 'Plano fictício de documentação.',
    specialists: [
      { key: 'doc', name: names[0], role: 'developer', mission: 'Escrever.' },
      { key: 'review', name: names[1], role: 'reviewer', mission: 'Revisar.' }
    ],
    tasks: [
      { key: 't1', title: 'README', objective: 'Atualizar README', acceptanceCriteria: ['README claro'], developerKey: 'doc', reviewerKey: 'review', dependencyKeys: [] }
    ]
  }), { id, projectId, goal: 'Atualizar README', createdAt: new Date().toISOString() })

  it('reuses existing agents with the same role instead of creating new ones when applying a plan', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await setAgentRuntime(bus, { agentId: 'dev', provider: 'claude-code', model: 'claude-sonnet-4-5' })
    await setAgentRuntime(bus, { agentId: 'reviewer', provider: 'codex-cli', model: 'gpt-5-codex' })
    const before = Object.keys(projectEvents(await bus.list(projectId)).agents).sort()
    const plan = twoRolePlan('plan-reuse', ['Documentação', 'Revisor de Documentação'])
    await emit(bus, { id: 'plan-reuse-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })

    await decidePlanProposal(bus, { planId: plan.id, approved: true })
    const state = projectEvents(await bus.list(projectId))
    expect(Object.keys(state.agents).sort()).toEqual(before)
    const task = Object.values(state.tasks).find((item) => item.title === 'README')!
    expect(task.assigneeId).toBe('dev')
    expect(state.agents.dev).toMatchObject({ runtime: 'claude-code', model: 'claude-sonnet-4-5' })
    // a prévia e a execução apontam para os mesmos agentes
    const resolved = resolvePlanSpecialistAgents(plan.specialists, Object.values(state.agents))
    expect(resolved.get('doc')?.id).toBe(task.assigneeId)
    expect(resolved.get('review')?.id).toBe('reviewer')
    expect(Object.values(state.connections)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: 'dev', targetId: 'reviewer', kind: 'reviews' })
    ]))
  })

  it('resolves only the roles that already have an agent, leaving the rest to be created', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const agents = Object.values(projectEvents(await bus.list(projectId)).agents).filter((agent) => agent.role !== 'reviewer')
    const plan = twoRolePlan('plan-partial', ['Documentação', 'Revisor de Documentação'])
    const resolved = resolvePlanSpecialistAgents(plan.specialists, agents)
    expect(resolved.get('doc')?.id).toBe('dev')
    expect(resolved.has('review')).toBe(false)
  })

  it('never reuses one matching agent for two distinct plan keys', () => {
    const existing: Agent = { id: 'existing-specialist', projectId, name: 'Especialista duplicado', role: 'developer', runtime: 'codex-cli', status: 'idle', mission: 'Mesmo trabalho.' }
    const specialists = [
      { key: 'assignee', name: existing.name, role: 'specialist' as const, mission: existing.mission },
      { key: 'reviewer', name: existing.name, role: 'specialist' as const, mission: existing.mission }
    ]

    const resolved = resolvePlanSpecialistAgents(specialists, [existing])

    expect(resolved.get('assignee')?.id).toBe(existing.id)
    expect(resolved.has('reviewer')).toBe(false)
  })

  it('edits a proposed plan and records dependency impacts before application', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Base e interface.',
      specialists: [
        { key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar.' },
        { key: 'review', name: 'Review', role: 'reviewer', mission: 'Revisar.' }
      ],
      tasks: [
        { key: 'base', title: 'Base', objective: 'Preparar base', acceptanceCriteria: ['Base pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: [] },
        { key: 'ui', title: 'UI', objective: 'Preparar UI', acceptanceCriteria: ['UI pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: ['base'] }
      ]
    }), { id: 'plan-edit', projectId, goal: 'Criar produto', createdAt: new Date().toISOString() })
    await emit(bus, { id: 'plan-edit-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })
    const result = await editPlanProposal(bus, {
      planId: plan.id, goal: plan.goal, summary: 'Interface primeiro.', specialists: plan.specialists,
      tasks: [{ ...plan.tasks[1], dependencyKeys: [] }, plan.tasks[0]]
    })
    expect(result.impacts).toEqual(expect.arrayContaining([expect.stringContaining('Dependências de')]))
    const state = projectEvents(await bus.list(projectId))
    expect(state.plans[plan.id]).toMatchObject({ status: 'proposed', summary: 'Interface primeiro.', impactSummary: result.impacts })
    expect((await bus.list(projectId)).some((event) => event.type === 'plan.edited')).toBe(true)
  })

  it('issues a visible Mirante instruction to the affected agent with impact warnings', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const result = await issueAgentInstruction(bus, { taskId: 'task-calculator', agentId: 'dev', body: 'Priorize os testes de teclado.' })
    expect(result.impacts).toEqual(expect.arrayContaining([expect.stringContaining('próxima ação')]))
    const events = await bus.list(projectId)
    expect(events.some((event) => event.type === 'agent.instruction.issued')).toBe(true)
    expect(Object.values(projectEvents(events).messages)).toContainEqual(expect.objectContaining({ from: 'maestro', to: 'dev', body: 'Priorize os testes de teclado.' }))
  })

  it('rejects human approval denial without a reason and publishes no events, while approval needs no reason', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const nowIso = new Date().toISOString()
    const task = { ...projectEvents(await bus.list(projectId)).tasks['task-calculator'], status: 'in_review' as const }
    await emit(bus, { id: 'task-reason-review', type: 'task.created', projectId, actorId: 'maestro', correlationId: 'exec-reason', occurredAt: nowIso, payload: { task } })
    await emit(bus, {
      id: 'exec-reason-created', type: 'execution.created', projectId, actorId: 'maestro', correlationId: 'exec-reason', occurredAt: nowIso,
      payload: { execution: { id: 'exec-reason', projectId, taskId: 'task-calculator', agentId: 'dev', provider: 'codex-cli', kind: 'implementation', status: 'succeeded', prompt: 'Impl', attempt: 1 } }
    })
    await emit(bus, {
      id: 'approval-reason-req', type: 'approval.requested', projectId, actorId: 'maestro', correlationId: 'exec-reason', occurredAt: nowIso,
      payload: { approval: { id: 'approval-reason', projectId, taskId: 'task-calculator', executionId: 'exec-reason', status: 'pending', requestedBy: 'maestro', requestedAt: nowIso }, summary: 'Pronto' }
    })
    const before = (await bus.list(projectId)).length
    await expect(decideHumanApproval(bus, { approvalId: 'approval-reason', approved: false })).rejects.toThrow(/motivo/i)
    await expect(decideHumanApproval(bus, { approvalId: 'approval-reason', approved: false, reason: '   ' })).rejects.toThrow(/motivo/i)
    expect((await bus.list(projectId)).length).toBe(before)
    expect(projectEvents(await bus.list(projectId)).approvals['approval-reason'].status).toBe('pending')

    await decideHumanApproval(bus, { approvalId: 'approval-reason', approved: true })
    expect(projectEvents(await bus.list(projectId)).approvals['approval-reason'].status).toBe('granted')
  })

  it('rejects plan denial without a reason and publishes no events, while applying needs no reason', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const nowIso = new Date().toISOString()
    const makePlan = (id: string) => parsePlanProposal(JSON.stringify({
      summary: `Resumo ${id}`,
      specialists: [{ key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar.' }, { key: 'review', name: 'Review', role: 'reviewer', mission: 'Revisar.' }],
      tasks: [{ key: 'task', title: 'Tarefa', objective: 'Entregar', acceptanceCriteria: ['Pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: [] }]
    }), { id, projectId, goal: 'Entrega', createdAt: nowIso })
    const planA = makePlan('plan-a')
    const planB = makePlan('plan-b')
    await emit(bus, { id: 'plan-a-event', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: planA.id, occurredAt: nowIso, payload: { plan: planA } })
    await emit(bus, { id: 'plan-b-event', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: planB.id, occurredAt: nowIso, payload: { plan: planB } })
    const before = (await bus.list(projectId)).length

    await expect(decidePlanProposal(bus, { planId: planA.id, approved: false })).rejects.toThrow(/motivo/i)
    await expect(decidePlanProposal(bus, { planId: planA.id, approved: false, reason: '  \n\t ' })).rejects.toThrow(/motivo/i)
    expect((await bus.list(projectId)).length).toBe(before)
    expect(projectEvents(await bus.list(projectId)).plans[planA.id].status).toBe('proposed')

    await decidePlanProposal(bus, { planId: planA.id, approved: false, reason: '  Falta dividir as tarefas de teste.  ' })
    const afterRejectEvents = await bus.list(projectId)
    const afterReject = projectEvents(afterRejectEvents)
    expect(afterReject.plans[planA.id].status).toBe('rejected')
    expect(afterRejectEvents.find((event) => event.type === 'plan.rejected')?.payload).toMatchObject({ planId: planA.id, reason: 'Falta dividir as tarefas de teste.' })
    expect(afterReject.plans[planB.id].status).toBe('proposed')

    await decidePlanProposal(bus, { planId: planB.id, approved: true })
    expect(projectEvents(await bus.list(projectId)).plans[planB.id].status).toBe('applied')
  })

  it('keeps a proposed plan untouched when project policy denies application', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Plano bloqueado.',
      specialists: [{ key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar.' }, { key: 'review', name: 'Review', role: 'reviewer', mission: 'Revisar.' }],
      tasks: [{ key: 'task', title: 'Tarefa', objective: 'Entregar', acceptanceCriteria: ['Pronta'], developerKey: 'dev', reviewerKey: 'review', dependencyKeys: [] }]
    }), { id: 'denied-plan', projectId, goal: 'Entrega', createdAt: new Date().toISOString() })
    await emit(bus, { id: 'denied-plan-event', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })
    await configurePolicy(bus, { plan_apply: 'deny' })
    await expect(decidePlanProposal(bus, { planId: plan.id, approved: true })).rejects.toThrow('Negado')
    const state = projectEvents(await bus.list(projectId))
    expect(state.plans[plan.id].status).toBe('proposed')
    expect(Object.values(state.tasks)).toHaveLength(0)
    expect(Object.values(state.agents)).toHaveLength(4)
  })
})
