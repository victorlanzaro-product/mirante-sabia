import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

type FakeSpec = { runId: string; taskId: string; provider: string; prompt: string; cwd: string; mode: string; timeoutMs: number; model?: string; resumeSessionId?: string }
const runtimeInstances: Array<{ options: { onExit?: (exit: unknown) => void; onOutput?: (output: unknown) => void; onActivity?: (activity: any) => void }; starts: FakeSpec[] }> = []

vi.mock('../../src/runtimes/codex/runtime', () => ({
  CodexCliAdapter: class FakeCodexAdapter {
    readonly provider = 'codex-cli'
    readonly options: { onExit?: (exit: unknown) => void; onOutput?: (output: unknown) => void; onActivity?: (activity: any) => void }
    readonly starts: FakeSpec[] = []
    constructor(options: { onExit?: (exit: unknown) => void; onOutput?: (output: unknown) => void; onActivity?: (activity: any) => void }) {
      this.options = options
      runtimeInstances.push(this)
    }
    isAvailable() { return true }
    async checkAvailability() { return { available: true } }
    async start(spec: FakeSpec) {
      this.starts.push(spec)
      return { id: spec.runId || 'run', taskId: spec.taskId, provider: 'codex-cli' as const, status: 'running' as const, startedAt: '2026-01-01T00:00:00.000Z', pid: 123 }
    }
    async cancel() {}
    async shutdown() {}
  }
}))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { configureProject, decidePlanProposal, bootstrapProject, setAgentRuntime, createAgent, createConnection, createTask, decideHumanApproval, integrateExecution, previewIntegration, selectCodexPersonalProfile, selectRuntimePersonalProfile, sendOperatorMessage, shareTaskContext } from '../../src/main/command-service'
import { parsePlanProposal } from '../../src/main/plan'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import type { DomainEvent, Execution } from '../../src/shared/domain'
import { configurePolicy } from '../../src/main/policy-service'

const projectId = 'project-calculator'
const taskId = 'task-calculator'

// Espera por condição (não por tempo fixo): sob carga, 10 ms não bastam para os handlers assíncronos do bus.
async function eventually(check: () => void | Promise<void>, timeout = 5000) { await vi.waitFor(check, { timeout, interval: 5 }) }
const hasEvent = (bus: EventBus, predicate: (event: DomainEvent) => boolean) => async () => { expect((await bus.list(projectId)).some(predicate)).toBe(true) }

describe('Dev -> Reviewer orchestration', () => {
  it('does not reuse a runtime profile selected in another project', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    for (const id of ['project-a', 'project-b']) await bus.publish({
      id: `created:${id}`, type: 'project.created', projectId: id, actorId: 'human', correlationId: id,
      occurredAt: '2026-08-27T10:00:00Z', payload: { project: { id, name: id, goal: '', status: 'active', createdAt: '2026-08-27T10:00:00Z' } }
    })
    await recordWorkspaceSelection(bus, '/workspace-a', 'project-a')
    await recordWorkspaceSelection(bus, '/workspace-b', 'project-b')
    await selectRuntimePersonalProfile(bus, 'codex-cli', 'project-a')
    const developer = await createAgent(bus, { projectId: 'project-b', name: 'Dev', role: 'developer', mission: 'Executar B.' })
    const task = await createTask(bus, { projectId: 'project-b', title: 'B task', objective: 'B objective', acceptanceCriteria: ['B accepted'] })
    expect(projectEvents(await bus.list('project-b')).tasks[task.taskId].assigneeId).toBe(developer.agentId)
    const service = registerOrchestrationService(bus, '/fallback', undefined, 'project-b')

    expect(projectEvents(await bus.list('project-a')).projects['project-a'].runtimeProfiles).toMatchObject({ 'codex-cli': 'codex-personal' })
    expect(projectEvents(await bus.list('project-b')).projects['project-b'].runtimeProfiles).toBeUndefined()
    await expect(service.start(task.taskId, 'run in B')).rejects.toThrow('Falta preparar este projeto: confirme a conta do Codex em "Preparar projeto"')
    expect(runtimeInstances[0].starts).toHaveLength(0)
    await service.shutdown()
  })

  it('choosing a folder for a project other than the active one is refused without changing the current workspace', async () => {
    const { ipcMain } = await import('electron')
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { projectId: 'project-calculator', squad: 'example' })
    const handle = vi.mocked(ipcMain.handle)
    handle.mockClear()
    const service = registerOrchestrationService(bus, '/fallback')
    const choose = handle.mock.calls.find(([channel]) => channel === 'mirante:workspace:choose')![1] as (event: unknown, projectId?: string) => Promise<string | null>
    await expect(choose({}, 'missing-project')).rejects.toThrow('project rejected')
    expect(await service.currentWorkspace()).toBe('/fallback')
    await service.shutdown()
  })

  it('aponta para as Configurações quando a ferramenta sem perfil não é a do Mirante, e continua bloqueando', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await setAgentRuntime(bus, { agentId: 'dev', provider: 'claude-code' })
    const devName = projectEvents(await bus.list(projectId)).agents['dev'].name
    const service = registerOrchestrationService(bus, '/workspace')
    await expect(service.start(taskId, 'implement calculator')).rejects.toThrow(`Falta confirmar a conta do Claude Code para o agente ${devName}. Abra Configurações, em "Ferramentas locais", e confirme o perfil.`)
    expect(runtimeInstances[0].starts).toHaveLength(0)
    await service.shutdown()
  })

  it('requires an explicit Codex profile for the selected workspace and records it on the run', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    const service = registerOrchestrationService(bus, '/workspace')
    await expect(service.start(taskId, 'implement calculator')).rejects.toThrow('Falta preparar este projeto: confirme a conta do Codex em "Preparar projeto"')
    expect(runtimeInstances[0].starts).toHaveLength(0)
    expect((await bus.list(projectId)).filter((event) => event.type === 'policy.evaluated')).toEqual(expect.arrayContaining([
      expect.objectContaining({ payload: expect.objectContaining({ decision: expect.objectContaining({ allowed: false, reason: expect.stringContaining('Sem perfil'), resourceId: 'dev' }) }) })
    ]))

    await selectCodexPersonalProfile(bus)
    const run = await service.start(taskId, 'implement calculator')
    expect(projectEvents(await bus.list(projectId)).executions[run.executionId].runtimeProfile).toBe('codex-personal')
    runtimeInstances[0].options.onOutput?.({ runId: run.executionId, stream: 'stdout', text: '{"type":"system","hook":"fixture"}', parsed: { type: 'system', hook: 'fixture' } })
    runtimeInstances[0].options.onOutput?.({ runId: run.executionId, stream: 'stdout', text: 'token=abc123 sk-abcdefghijklmnop' })
    await eventually(hasEvent(bus, (event) => event.type === 'message.sent' && (event.payload as { runId?: string }).runId === run.executionId))
    runtimeInstances[0].options.onActivity?.({ runId: run.executionId, kind: 'tool_started', tool: 'read', target: `token=demo sk-abcdefghijklmnop ${'x'.repeat(150)}`, sequence: 1 })
    await eventually(hasEvent(bus, (event) => event.type === 'execution.activity'))
    const activityEvent = (await bus.list(projectId)).find((event) => event.type === 'execution.activity')
    expect((activityEvent?.payload as { target: string }).target).toMatch(/^token=\[REDACTED\] \[REDACTED_API_KEY\] x+…$/)
    expect((activityEvent?.payload as { target: string }).target.length).toBeLessThanOrEqual(120)
    expect((activityEvent?.payload as { actionCount: number }).actionCount).toBe(1)
    runtimeInstances[0].options.onActivity?.({ runId: run.executionId, kind: 'tool_finished', tool: 'shell', target: 'npm', command: `TOKEN=abc123 npm run build --key sk-abcdefghijklmnop ${'y'.repeat(900)}`, exitCode: 1, status: 'error', sequence: 2 })
    await eventually(hasEvent(bus, (event) => event.type === 'execution.activity' && (event.payload as { tool?: string }).tool === 'shell'))
    const shellEvent = (await bus.list(projectId)).filter((event) => event.type === 'execution.activity').at(-1)
    const shell = shellEvent?.payload as { command: string; exitCode: number; status: string }
    expect(shell).toMatchObject({ exitCode: 1, status: 'error' })
    expect(shell.command).toContain('TOKEN=[REDACTED] npm run build')
    expect(shell.command).not.toContain('abc123')
    expect(shell.command).not.toContain('sk-abcdefghijklmnop')
    expect(shell.command.length).toBeLessThanOrEqual(501)
    const outputEvent = (await bus.list(projectId)).find((event) => event.type === 'message.sent' && (event.payload as { runId?: string }).runId === run.executionId)
    expect(outputEvent?.payload).toMatchObject({ body: 'token=[REDACTED] [REDACTED_API_KEY]' })
    expect(outputEvent?.payload).not.toHaveProperty('parsed')
    // Linha de protocolo da CLI (JSON) não é fala do agente e não entra no histórico.
    expect((await bus.list(projectId)).filter((event) => event.type === 'message.sent' && (event.payload as { runId?: string }).runId === run.executionId)).toHaveLength(1)

    await recordWorkspaceSelection(bus, '/another-workspace')
    expect(projectEvents(await bus.list(projectId)).projects[projectId].runtimeProfile).toBeUndefined()
    await expect(service.proposePlan('new goal')).rejects.toThrow('Falta preparar este projeto: confirme a conta do Codex em "Preparar projeto"')
    await service.shutdown()
  })

  it('blocks Cursor from an implementation before creating an execution', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await expect(setAgentRuntime(bus, { agentId: 'dev', provider: 'cursor-agent' })).rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    await bus.publish({ id: 'legacy-cursor-runtime', type: 'agent.runtime.changed', projectId, actorId: 'human', correlationId: 'legacy-cursor-runtime', occurredAt: new Date().toISOString(), payload: { agentId: 'dev', provider: 'cursor-agent' } })
    const service = registerOrchestrationService(bus, '/workspace')

    await expect(service.start(taskId, 'implementar fixture')).rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    const events = await bus.list(projectId)
    expect(events.some((event) => event.type === 'execution.created')).toBe(false)
    expect(runtimeInstances.flatMap((runtime) => runtime.starts)).toHaveLength(0)
    await service.shutdown()
  })

  it('creates a linked reviewer execution, evidence and the approval gate', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await shareTaskContext(bus, { taskId, content: 'Use componentes acessíveis.', audienceIds: ['dev', 'reviewer'] })
    await sendOperatorMessage(bus, { taskId, to: 'dev', act: 'request', body: 'Inclua navegação por teclado.' })
    const service = registerOrchestrationService(bus, '/workspace')
    const implementation = await service.start(taskId, 'implement calculator')
    const runtime = runtimeInstances[0]
    runtime.options.onOutput?.({ runId: implementation.executionId, stream: 'stdout', text: '{}', sequence: 1, parsed: { type: 'item.completed', item: { type: 'command_execution', command: 'npm test', aggregated_output: 'pass 2 · fail 0', exit_code: 0 } } })

    runtime.options.onExit?.({ runId: implementation.executionId, taskId, code: 0, status: 'succeeded', providerThreadId: 'thread-dev', outputBytes: 2048, outputLines: 12, usage: { inputTokens: 80, cachedInputTokens: 10, outputTokens: 24, estimatedCostUsd: 0.004 }, finalMessage: 'Implementação concluída.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    expect(runtime.starts[0].mode).toBe('workspace-write')
    expect(runtime.starts[1].mode).toBe('read-only')
    expect(runtime.starts[0].prompt).toContain('Use componentes acessíveis.')
    expect(runtime.starts[0].prompt).toContain('[request] de human: Inclua navegação por teclado.')
    expect(runtime.starts[1].prompt).toContain('[implementation_summary] Implementação concluída.')
    // O Reviewer não roda comandos: recebe a saída capturada, não só a palavra do Dev.
    expect(runtime.starts[1].prompt).toContain('Comando: npm test\nResultado: terminou sem erro (código 0)\nSaída:\npass 2 · fail 0')

    const afterDev = projectEvents(await bus.list(projectId))
    expect(Object.values(afterDev.messages)).toContainEqual(expect.objectContaining({ from: 'dev', to: 'reviewer', act: 'done' }))
    const review = Object.values(afterDev.executions).find((item) => item.kind === 'review')
    expect(review).toBeDefined()
    expect(review?.parentExecutionId).toBe(implementation.executionId)
    expect(afterDev.tasks[taskId].status).toBe('in_review')
    expect(afterDev.executions[implementation.executionId]).toMatchObject({ providerThreadId: 'thread-dev', usage: { outputBytes: 2048, outputLines: 12, inputTokens: 80, cachedInputTokens: 10, outputTokens: 24, estimatedCostUsd: 0.004 } })

    runtime.options.onExit?.({ runId: review!.id, taskId, code: 0, status: 'succeeded', finalMessage: '{"approved":true,"notes":"Critérios atendidos."}' })
    await eventually(async () => expect(Object.values(projectEvents(await bus.list(projectId)).evidence)).toHaveLength(3))
    const final = projectEvents(await bus.list(projectId))
    expect(Object.values(final.evidence)).toHaveLength(3)
    expect(final.tasks[taskId].status).toBe('awaiting_human')
    expect(Object.values(final.approvals)).toHaveLength(1)
    expect(final.executions[review!.id].result?.evidenceIds).toHaveLength(1)
    await service.shutdown()
  })

  it('shows a visible failure when the review result cannot be recorded', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    // Histórico antigo: Reviewer ligado ao Dev, sem rota de aprovação até a pessoa.
    const occurredAt = new Date().toISOString()
    await bus.publish({ id: 'legacy-reviewer', type: 'agent.created', projectId, actorId: 'human', correlationId: 'legacy', occurredAt, payload: { agent: { id: 'legacy-reviewer', projectId, name: 'Revisor antigo', role: 'reviewer', runtime: 'codex-cli', status: 'idle' } } })
    await bus.publish({ id: 'legacy-route', type: 'connection.created', projectId, actorId: 'human', correlationId: 'legacy', occurredAt, payload: { connection: { id: 'legacy-route', projectId, sourceId: 'dev', targetId: 'legacy-reviewer', kind: 'reviews' } } })
    const service = registerOrchestrationService(bus, '/workspace')
    const implementation = await service.start(taskId, 'implement calculator')
    const runtime = runtimeInstances[0]
    runtime.options.onExit?.({ runId: implementation.executionId, taskId, code: 0, status: 'succeeded', finalMessage: 'Implementação.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    const review = Object.values(projectEvents(await bus.list(projectId)).executions).find((item) => item.kind === 'review')!
    expect(review.agentId).toBe('legacy-reviewer')
    runtime.options.onExit?.({ runId: review.id, taskId, code: 0, status: 'succeeded', finalMessage: '{"approved":true,"notes":"Critérios atendidos."}' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('failed'))
    const events = await bus.list(projectId)
    expect(events.find((event) => event.type === 'task.failed')?.payload).toMatchObject({ reason: expect.stringContaining('Reviewer has no approval route') })
    expect(projectEvents(events).approvals).toEqual({})
    expect(projectEvents(events).agents['legacy-reviewer'].status).toBe('blocked')
    expect(service.activeRunCount()).toBe(0)
    await service.shutdown()
  })

  it('routes an explicit reviewer rejection back to queued rework', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const service = registerOrchestrationService(bus, '/workspace')
    const implementation = await service.start(taskId, 'implement calculator')
    const runtime = runtimeInstances[0]
    runtime.options.onExit?.({ runId: implementation.executionId, taskId, code: 0, status: 'succeeded', finalMessage: 'Implementação.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    const review = projectEvents(await bus.list(projectId)).executions
    const reviewExecution = Object.values(review).find((item) => item.kind === 'review')!
    runtime.options.onExit?.({ runId: reviewExecution.id, taskId, code: 0, status: 'succeeded', finalMessage: '{"approved":false,"notes":"Faltam testes."}' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('queued'))
    expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('queued')
    expect(projectEvents(await bus.list(projectId)).approvals).toEqual({})
    await service.shutdown()
  })

  it('requeues a failed task before starting a retry', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const service = registerOrchestrationService(bus, '/fallback')
    const first = await service.start(taskId, 'first attempt')
    const runtime = runtimeInstances[0]
    runtime.options.onExit?.({ runId: first.executionId, taskId, code: 1, status: 'failed', error: 'failed attempt' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('failed'))
    expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('failed')
    await service.start(taskId, 'retry attempt')
    expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('in_progress')
    expect(runtime.starts.at(-1)?.prompt).toContain('retry attempt')
    await service.shutdown()
  })

  it('pauses a usage-limited run and resumes the same provider session once after retry', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const service = registerOrchestrationService(bus, '/fallback')
    const first = await service.start(taskId, 'first attempt')
    const runtime = runtimeInstances[0]
    runtime.options.onExit?.({
      runId: first.executionId, taskId, code: 1, status: 'failed', providerThreadId: 'thread-limited',
      error: 'provider limit', usageLimit: { provider: 'codex-cli', message: 'limit reached' }
    })
    await eventually(async () => {
      const state = projectEvents(await bus.list(projectId))
      expect(state.tasks[taskId].status).toBe('queued')
      expect(state.usageLimits['codex-cli']).toMatchObject({ message: 'limit reached' })
    })
    const paused = projectEvents(await bus.list(projectId))
    expect(paused.executions[first.executionId]).toMatchObject({ status: 'cancelled', error: 'Pausada: limite de uso', providerThreadId: 'thread-limited' })
    expect(paused.agents[paused.tasks[taskId].assigneeId].status).toBe('idle')
    expect((await bus.list(projectId)).some((event) => event.type === 'task.failed' && event.payload.taskId === taskId)).toBe(false)
    await expect(service.start(taskId, 'must wait')).rejects.toThrow('A Codex está pausada. Ela não disse quando volta.')

    const [firstRetry, duplicateRetry] = await Promise.all([
      service.retryAfterLimit({ provider: 'codex-cli' }),
      service.retryAfterLimit({ provider: 'codex-cli' })
    ])
    expect(firstRetry.resumed).toBe(1)
    expect(duplicateRetry.resumed).toBe(1)
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    expect(runtime.starts[1].resumeSessionId).toBe('thread-limited')
    expect(projectEvents(await bus.list(projectId)).usageLimits['codex-cli']).toBeUndefined()

    runtime.options.onExit?.({
      runId: runtime.starts[1].runId, taskId, code: 1, status: 'failed', providerThreadId: 'thread-limited',
      error: 'still limited', usageLimit: { provider: 'codex-cli', message: 'still limited' }
    })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).usageLimits['codex-cli']?.message).toBe('still limited'))
    await vi.waitFor(() => expect(runtime.starts).toHaveLength(2))
    await service.shutdown()
  })

  it('resumes a paused reviewer session instead of starting the developer again', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const service = registerOrchestrationService(bus, '/fallback')
    const implementation = await service.start(taskId, 'implement calculator')
    const runtime = runtimeInstances[0]
    runtime.options.onExit?.({ runId: implementation.id, taskId, code: 0, status: 'succeeded', providerThreadId: 'thread-dev', finalMessage: 'Implementação concluída.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    const review = Object.values(projectEvents(await bus.list(projectId)).executions).find((execution) => execution.kind === 'review')!
    runtime.options.onExit?.({
      runId: review.id, taskId, code: 1, status: 'failed', providerThreadId: 'thread-review',
      error: 'provider limit', usageLimit: { provider: 'codex-cli', message: 'limit reached' }
    })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('queued'))
    expect(projectEvents(await bus.list(projectId)).executions[review.id].kind).toBe('review')
    await service.retryAfterLimit({ provider: 'codex-cli' })
    await eventually(() => expect(runtime.starts).toHaveLength(3))
    expect(runtime.starts[2]).toMatchObject({ mode: 'read-only', resumeSessionId: 'thread-review' })
    expect(Object.values(projectEvents(await bus.list(projectId)).executions).filter((execution) => execution.kind === 'implementation')).toHaveLength(1)
    await service.shutdown()
  })

  it('dispatches to the task assignee and reviewer connected on the canvas', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const developer = await createAgent(bus, { name: 'Frontend', role: 'developer', mission: 'Implemente UI acessível.', model: 'modelo-de-exemplo' })
    const reviewer = await createAgent(bus, { name: 'Accessibility Reviewer', role: 'reviewer', mission: 'Revise WCAG sem editar.' })
    await createConnection(bus, { sourceId: developer.agentId, targetId: reviewer.agentId, kind: 'reviews' })
    const task = await createTask(bus, { title: 'Login', objective: 'Criar login', acceptanceCriteria: ['Acessível'], assigneeId: developer.agentId })
    const service = registerOrchestrationService(bus, '/fallback')
    const implementation = await service.start(task.taskId, 'build login')
    const runtime = runtimeInstances[0]
    expect(projectEvents(await bus.list(projectId)).executions[implementation.id].agentId).toBe(developer.agentId)
    expect(projectEvents(await bus.list(projectId)).executions[implementation.id].model).toBe('modelo-de-exemplo')
    expect(projectEvents(await bus.list(projectId)).executions[implementation.id]).toMatchObject({ specialistId: `specialist:${developer.agentId}`, specialistVersion: '1.0.0' })
    expect(runtime.starts[0].model).toBe('modelo-de-exemplo')
    expect(runtime.starts[0].prompt).toContain('MISSÃO DESTE ESPECIALISTA:\nImplemente UI acessível.')
    runtime.options.onExit?.({ runId: implementation.id, taskId: task.taskId, code: 0, status: 'succeeded', finalMessage: 'Login entregue.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    const state = projectEvents(await bus.list(projectId))
    const review = Object.values(state.executions).find((execution) => execution.kind === 'review')!
    expect(review.agentId).toBe(reviewer.agentId)
    expect(runtime.starts[1].prompt).toContain('MISSÃO DESTE ESPECIALISTA:\nRevise WCAG sem editar.')
    expect(Object.values(state.messages)).toContainEqual(expect.objectContaining({ from: developer.agentId, to: reviewer.agentId, act: 'done' }))
    await service.shutdown()
  })

  it.each([['as-needed', false], ['always', true]] as const)('plano aprovado sem revisor, com revisor ligado ao Dev e preferência %s: revisão roda? %s', async (reviewPreference, reviewed) => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    // O time de exemplo já tem o Dev ligado ao Revisor.
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Sem revisor.',
      specialists: [{ key: 'dev', name: 'Dev do plano', role: 'developer', mission: 'Implementar.' }],
      tasks: [{ key: 'entrega', title: 'Entregar', objective: 'Concluir', acceptanceCriteria: ['Pronto'], assigneeKey: 'dev', dependencyKeys: [] }]
    }), { id: 'plan-sem-revisor', projectId, goal: 'Entregar', createdAt: new Date().toISOString() })
    await bus.publish({ id: 'plan-sem-revisor-proposed', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: plan.id, occurredAt: plan.createdAt, payload: { plan } })
    await decidePlanProposal(bus, { planId: plan.id, approved: true })
    await configureProject(bus, { name: 'Projeto de teste', goal: 'Entregar', reviewPreference })
    const task = Object.values(projectEvents(await bus.list(projectId)).tasks).find((item) => item.id.startsWith('plan-task:'))!
    expect(Object.values(projectEvents(await bus.list(projectId)).connections)).toContainEqual(expect.objectContaining({ kind: 'reviews', sourceId: task.assigneeId }))
    const service = registerOrchestrationService(bus, '/fallback')
    const run = await service.start(task.id, 'entregar')
    const runtime = runtimeInstances[0]
    runtime.options.onExit?.({ runId: run.id, taskId: task.id, code: 0, status: 'succeeded', finalMessage: 'Pronto.' })
    if (reviewed) await eventually(() => expect(runtime.starts).toHaveLength(2))
    else {
      await eventually(async () => expect(Object.values(projectEvents(await bus.list(projectId)).approvals)).toContainEqual(expect.objectContaining({ taskId: task.id, status: 'pending' })))
      expect(runtime.starts).toHaveLength(1)
      expect((await bus.list(projectId)).some((event) => event.type === 'review.requested')).toBe(false)
    }
    await service.shutdown()
  })

  it('consults multiple specialists in parallel and shares their summaries with the responsible developer', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const owner = await createAgent(bus, { name: 'Delivery Dev', role: 'developer', mission: 'Consolidar a entrega.' })
    const ux = await createAgent(bus, { name: 'UX', role: 'reviewer', mission: 'Analisar usabilidade.' })
    const security = await createAgent(bus, { name: 'Security', role: 'reviewer', mission: 'Analisar riscos.' })
    const task = await createTask(bus, { title: 'Login', objective: 'Criar login seguro', acceptanceCriteria: ['Fluxo acessível'], assigneeId: owner.agentId })
    await shareTaskContext(bus, { taskId: task.taskId, content: 'Sem dependências externas.', audienceIds: [ux.agentId, security.agentId] })
    const service = registerOrchestrationService(bus, '/fallback')

    const handles = await service.consult(task.taskId, [ux.agentId, security.agentId])
    const runtime = runtimeInstances[0]
    expect(handles).toHaveLength(2)
    expect(runtime.starts).toHaveLength(2)
    expect(runtime.starts.every((start) => start.mode === 'read-only')).toBe(true)
    expect(runtime.starts.every((start) => start.prompt.includes('Sem dependências externas.'))).toBe(true)
    expect(projectEvents(await bus.list(projectId)).tasks[task.taskId].status).toBe('queued')
    await expect(service.start(task.taskId, 'implementar antes das consultas')).rejects.toThrow('Aguarde as consultas')

    runtime.options.onExit?.({ runId: handles[0].id, taskId: task.taskId, code: 0, status: 'succeeded', finalMessage: 'Recomendação de UX.' })
    runtime.options.onExit?.({ runId: handles[1].id, taskId: task.taskId, code: 0, status: 'succeeded', finalMessage: 'Recomendação de segurança.' })
    await eventually(async () => expect(Object.values(projectEvents(await bus.list(projectId)).contexts).filter((context) => context.kind === 'consultation_summary')).toHaveLength(2))
    const state = projectEvents(await bus.list(projectId))
    const summaries = Object.values(state.contexts).filter((context) => context.kind === 'consultation_summary')
    expect(summaries).toHaveLength(2)
    expect(summaries.every((context) => context.audienceIds.includes(owner.agentId))).toBe(true)
    expect(Object.values(state.messages).filter((message) => message.to === owner.agentId && message.act === 'done')).toHaveLength(2)
    expect(state.tasks[task.taskId].status).toBe('queued')
    await service.shutdown()
  })

  it('rejects concurrent writers in a non-Git workspace', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace-without-git')
    await selectCodexPersonalProfile(bus)
    const otherDev = await createAgent(bus, { name: 'Dev B', role: 'developer', mission: 'Implementar B.' })
    const first = await createTask(bus, { title: 'A', objective: 'Implementar A', acceptanceCriteria: ['A pronta'] })
    const second = await createTask(bus, { title: 'B', objective: 'Implementar B', acceptanceCriteria: ['B pronta'], assigneeId: otherDev.agentId })
    const service = registerOrchestrationService(bus, '/fallback')
    await service.start(first.taskId, 'implementar A')
    await expect(service.start(second.taskId, 'implementar B')).rejects.toThrow('não é Git')
    expect(runtimeInstances[0].starts).toHaveLength(1)
    await service.shutdown()
  })

  it('preflights a non-Git batch without starting a partial dispatch', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace-without-git')
    await selectCodexPersonalProfile(bus)
    const first = await createTask(bus, { title: 'A', objective: 'Implementar A', acceptanceCriteria: ['A pronta'] })
    const second = await createTask(bus, { title: 'B', objective: 'Implementar B', acceptanceCriteria: ['B pronta'] })
    const service = registerOrchestrationService(bus, '/fallback')
    await expect(service.startBatch([
      { taskId: first.taskId, prompt: 'implementar A' }, { taskId: second.taskId, prompt: 'implementar B' }
    ])).rejects.toThrow('exige um workspace Git')
    expect(runtimeInstances[0].starts).toHaveLength(0)
    expect(projectEvents(await bus.list(projectId)).tasks[first.taskId].status).toBe('queued')
    expect(projectEvents(await bus.list(projectId)).tasks[second.taskId].status).toBe('queued')
    await service.shutdown()
  })

  it('rejects Cursor in an implementation batch before creating an execution', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const cursor = await createAgent(bus, { name: 'Cursor Dev', role: 'developer', mission: 'Ler e conversar.' })
    await bus.publish({ id: 'legacy-cursor-runtime-batch', type: 'agent.runtime.changed', projectId, actorId: 'human', correlationId: 'legacy-cursor-runtime-batch', occurredAt: new Date().toISOString(), payload: { agentId: cursor.agentId, provider: 'cursor-agent' } })
    const task = await createTask(bus, { title: 'Leitura', objective: 'Ler o código', acceptanceCriteria: ['Leitura feita'], assigneeId: cursor.agentId })
    const service = registerOrchestrationService(bus, '/fallback')
    await expect(service.startBatch([{ taskId: task.taskId, prompt: '- iniciar implementação' }])).rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    expect(runtimeInstances[0].starts).toHaveLength(0)
    expect(Object.values(projectEvents(await bus.list(projectId)).executions)).toHaveLength(0)
    expect(projectEvents(await bus.list(projectId)).tasks[task.taskId].status).toBe('queued')
    await service.shutdown()
  })

  it('runs implementation and review in one isolated worktree, then integrates only after human approval', async () => {
    runtimeInstances.length = 0
    const repository = mkdtempSync(join(tmpdir(), 'mirante-service-git-'))
    execFileSync('git', ['-C', repository, 'init'])
    writeFileSync(join(repository, 'README.md'), 'base\n')
    execFileSync('git', ['-C', repository, 'add', 'README.md'])
    execFileSync('git', ['-C', repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base'])
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, repository)
    await selectCodexPersonalProfile(bus)
    const developer = await createAgent(bus, { name: 'Isolated Dev', role: 'developer', mission: 'Implementar isoladamente.' })
    const reviewer = await createAgent(bus, { name: 'Isolated Reviewer', role: 'reviewer', mission: 'Revisar o worktree da entrega.' })
    await createConnection(bus, { sourceId: developer.agentId, targetId: reviewer.agentId, kind: 'reviews' })
    await createConnection(bus, { sourceId: reviewer.agentId, targetId: 'human', kind: 'approves' })
    const task = await createTask(bus, { title: 'Entrega isolada', objective: 'Criar ISOLATED.md', acceptanceCriteria: ['Arquivo existe'], assigneeId: developer.agentId })
    const service = registerOrchestrationService(bus, repository)
    try {
      const implementation = await service.start(task.taskId, 'criar arquivo')
      const runtime = runtimeInstances[0]
      const isolatedPath = runtime.starts[0].cwd!
      expect(isolatedPath).not.toBe(repository)
      writeFileSync(join(isolatedPath, 'ISOLATED.md'), 'isolated\n')
      runtime.options.onOutput?.({ runId: implementation.id, stream: 'stdout', text: 'command', sequence: 7, parsed: {
        type: 'item.completed', item: { type: 'command_execution', command: 'npm test token=super-secret-value', aggregated_output: '1 test passed' }
      } })
      runtime.options.onExit?.({ runId: implementation.id, taskId: task.taskId, code: 0, status: 'succeeded', finalMessage: 'Arquivo criado.' })
      await eventually(() => expect(runtime.starts).toHaveLength(2), 15000)
      const afterDev = projectEvents(await bus.list(projectId))
      const implementationState = afterDev.executions[implementation.id]
      const review = Object.values(afterDev.executions).find((execution) => execution.kind === 'review')!
      expect(implementationState).toMatchObject({ isolation: 'git_worktree', commitSha: expect.stringMatching(/^[a-f0-9]{40}$/) })
      const implementationEvidence = Object.values(afterDev.evidence).filter((item) => item.executionId === implementation.id)
      expect(implementationEvidence).toContainEqual(expect.objectContaining({ kind: 'file', label: expect.stringContaining('Diff Git'), content: expect.stringContaining('ISOLATED.md') }))
      expect(implementationEvidence).toContainEqual(expect.objectContaining({ kind: 'test', command: 'npm test token=[REDACTED]', content: '1 test passed' }))
      expect(implementationState.result?.evidenceIds).toEqual(expect.arrayContaining(implementationEvidence.map((item) => item.id)))
      expect(runtime.starts[1].cwd).toBe(isolatedPath)
      expect(() => readFileSync(join(repository, 'ISOLATED.md'))).toThrow()

      runtime.options.onExit?.({ runId: review.id, taskId: task.taskId, code: 0, status: 'succeeded', finalMessage: '{"approved":true,"notes":"Entrega válida."}' })
      await eventually(async () => expect(Object.values(projectEvents(await bus.list(projectId)).approvals).some((approval) => approval.status === 'pending')).toBe(true))
      const pending = Object.values(projectEvents(await bus.list(projectId)).approvals).find((approval) => approval.status === 'pending')!
      await decideHumanApproval(bus, { approvalId: pending.id, approved: true })
      const afterApproval = projectEvents(await bus.list(projectId))
      expect(() => readFileSync(join(repository, 'ISOLATED.md'))).toThrow()
      expect(afterApproval.executions[implementation.id].integratedAt).toBeUndefined()
      expect(afterApproval.tasks[task.taskId].status).toBe('completed')

      const preview = await previewIntegration(bus, { executionId: implementation.id })
      await integrateExecution(bus, {
        executionId: implementation.id,
        targetBranch: preview.targetBranch,
        sourceCommitSha: preview.sourceCommitSha,
        targetHeadSha: preview.targetHeadSha,
        humanConfirmed: true
      })
      const final = projectEvents(await bus.list(projectId))
      expect(readFileSync(join(repository, 'ISOLATED.md'), 'utf8')).toBe('isolated\n')
      expect(final.executions[implementation.id].integratedAt).toBeDefined()
      expect(final.tasks[task.taskId].status).toBe('completed')
    } finally {
      await service.shutdown()
      rmSync(repository, { recursive: true, force: true })
    }
  })

  it('runs the Mirante read-only and persists a proposal without applying it', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    const service = registerOrchestrationService(bus, '/fallback')
    const handle = await service.proposePlan('Criar um portal acessível')
    const runtime = runtimeInstances[0]
    expect(runtime.starts[0].mode).toBe('read-only')
    expect(runtime.starts[0].prompt).toContain('Objetivo desta operação: Criar um portal acessível')
    expect(runtime.starts[0].prompt).toContain('Ferramentas preparadas neste projeto: codex-cli.')
    expect(runtime.starts[0].prompt).not.toMatch(/claude-code|cursor-agent/)
    expect(runtime.starts[0].prompt).toContain('Time que já existe')
    runtime.options.onExit?.({ runId: handle.id, taskId: handle.taskId, code: 0, status: 'succeeded', finalMessage: JSON.stringify({
      summary: 'Portal dividido em uma tarefa.',
      specialists: [
        { key: 'frontend', name: 'Frontend', role: 'developer', mission: 'Construir a interface.', provider: 'claude-code', model: 'modelo-nao-preparado' },
        { key: 'frontend_review', name: 'Frontend Reviewer', role: 'reviewer', mission: 'Revisar acessibilidade.' }
      ],
      tasks: [{ key: 'portal', title: 'Criar portal', objective: 'Entregar portal', acceptanceCriteria: ['Portal acessível'], developerKey: 'frontend', reviewerKey: 'frontend_review', dependencyKeys: [] }]
    }) })
    await eventually(async () => expect(Object.values(projectEvents(await bus.list(projectId)).plans)).toContainEqual(expect.objectContaining({ status: 'proposed' })))
    const state = projectEvents(await bus.list(projectId))
    expect(Object.values(state.plans)).toContainEqual(expect.objectContaining({ status: 'proposed', goal: 'Criar um portal acessível' }))
    // A ferramenta que o projeto não preparou não chega à proposta.
    expect(Object.values(state.plans)[0].specialists[0].provider).toBe('codex-cli')
    expect(Object.values(state.plans)[0].specialists[0].model).not.toBe('modelo-nao-preparado')
    expect(Object.values(state.tasks)).toHaveLength(0)
    expect(Object.values(state.agents)).toHaveLength(4)
    expect(state.agents.maestro.status).toBe('waiting')
    await service.shutdown()
  })

  it('reconciles interrupted executions exactly once and preserves recovery memory', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    const occurredAt = new Date().toISOString()
    const execution: Execution = { id: 'interrupted-run', projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'running', attempt: 1, workspacePath: '/recoverable', baseWorkspacePath: '/workspace', isolation: 'git_worktree' }
    const events: DomainEvent[] = [
      { id: 'interrupted-created', type: 'execution.created', projectId, actorId: 'dev', correlationId: execution.id, occurredAt, payload: { execution } },
      { id: 'interrupted-task-started', type: 'task.started', projectId, actorId: 'dev', correlationId: execution.id, occurredAt, payload: { taskId } }
    ]
    for (const event of events) await bus.publish(event)
    const service = registerOrchestrationService(bus, '/fallback')
    expect(await service.reconcile()).toBe(1)
    const afterFirst = await bus.list(projectId)
    const state = projectEvents(afterFirst)
    expect(state.executions[execution.id]).toMatchObject({ status: 'failed', workspacePath: '/recoverable' })
    expect(state.tasks[taskId].status).toBe('failed')
    expect(state.agents.dev.status).toBe('waiting')
    expect(Object.values(state.contexts)).toContainEqual(expect.objectContaining({ kind: 'memory_summary', taskId }))
    expect(await service.reconcile()).toBe(0)
    expect(await bus.list(projectId)).toHaveLength(afterFirst.length)
    await service.shutdown()
  })

  it('automatically replaces long raw context history with the latest condensed memory in the prompt', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    for (let index = 0; index < 13; index += 1) {
      await shareTaskContext(bus, { taskId, content: `Contexto longo ${index}`, audienceIds: ['dev', 'reviewer'] })
    }
    const service = registerOrchestrationService(bus, '/fallback')
    await service.start(taskId, 'implementar com memória')
    const prompt = runtimeInstances[0].starts[0].prompt
    expect(prompt).toContain('[memory_summary]')
    expect(prompt.match(/CONTEXTO COMPARTILHADO E PERSISTIDO/g)).toHaveLength(1)
    expect(prompt.match(/\[memory_summary\]/g)).toHaveLength(1)
    expect(Object.values(projectEvents(await bus.list(projectId)).contexts).filter((context) => context.kind === 'memory_summary')).toHaveLength(1)
    await service.shutdown()
  })

  it('does not launch Codex when project policy denies implementation', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await configurePolicy(bus, { implementation: 'deny' })
    const service = registerOrchestrationService(bus, '/fallback')
    await expect(service.start(taskId, 'não deve iniciar')).rejects.toThrow('Negado')
    expect(runtimeInstances[0].starts).toHaveLength(0)
    expect(Object.values(projectEvents(await bus.list(projectId)).policyDecisions)).toContainEqual(expect.objectContaining({ action: 'implementation', allowed: false }))
    await service.shutdown()
  })

  it('propagates the configured timeout and atomically rejects a batch above the concurrency limit', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await configurePolicy(bus, {}, { timeoutMinutes: 7, maxConcurrentExecutions: 1, consecutiveFailureLimit: 3 })
    const service = registerOrchestrationService(bus, '/fallback')
    await service.start(taskId, 'executar com limite')
    expect(runtimeInstances[0].starts[0].timeoutMs).toBe(7 * 60_000)
    await service.shutdown()

    runtimeInstances.length = 0
    const batchBus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(batchBus, { squad: 'example' })
    await recordWorkspaceSelection(batchBus, '/workspace')
    await selectCodexPersonalProfile(batchBus)
    await configurePolicy(batchBus, {}, { maxConcurrentExecutions: 1 })
    const first = await createTask(batchBus, { title: 'A', objective: 'A', acceptanceCriteria: ['A'] })
    const second = await createTask(batchBus, { title: 'B', objective: 'B', acceptanceCriteria: ['B'] })
    const batchService = registerOrchestrationService(batchBus, '/fallback')
    await expect(batchService.startBatch([{ taskId: first.taskId, prompt: 'A' }, { taskId: second.taskId, prompt: 'B' }])).rejects.toThrow('execuções simultâneas')
    expect(runtimeInstances[0].starts).toHaveLength(0)
    await batchService.shutdown()
  })

  const planBus = async (tasks: Array<{ key: string; dependencyKeys: string[] }>, implementation: 'ask' | 'allow', limits?: { maxConcurrentExecutions: number }) => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await configurePolicy(bus, { implementation }, limits)
    const occurredAt = new Date().toISOString()
    const plan = {
      id: 'plano-ficticio', projectId, goal: 'Objetivo fictício', summary: 'Resumo fictício', status: 'proposed' as const, createdAt: occurredAt,
      specialists: tasks.map((task) => ({ key: `dev-${task.key}`, name: `Dev ${task.key}`, role: 'developer' as const, mission: 'Implementar.', provider: 'codex-cli' as const })),
      tasks: tasks.map((task) => ({ ...task, title: `Tarefa ${task.key}`, objective: 'Fazer', scope: 'src', acceptanceCriteria: ['pronto'], assigneeKey: `dev-${task.key}` }))
    }
    await bus.publish({ id: 'plano-ficticio-evento', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: 'plano', occurredAt, payload: { executionId: 'execucao-ficticia', plan } } as never)
    return { bus, planId: plan.id }
  }

  it('aprovar o plano começa as tarefas livres, mesmo pedindo aprovação', async () => {
    const { bus, planId } = await planBus([{ key: 'a', dependencyKeys: [] }, { key: 'b', dependencyKeys: ['a'] }], 'ask')
    const service = registerOrchestrationService(bus, '/fallback')
    await expect(service.startPlan(planId)).rejects.toThrow('Aprove o plano')
    await decidePlanProposal(bus, { planId, approved: true })
    expect(await service.startPlan(planId)).toEqual({ started: [`plan-task:${planId}:a`], waiting: [{ taskId: `plan-task:${planId}:b`, title: expect.any(String), reason: expect.stringMatching(/^Começa depois de “.+”\.$/) }] })
    expect(runtimeInstances[0].starts).toHaveLength(1)
    expect(projectEvents(await bus.list(projectId)).tasks[`plan-task:${planId}:b`].status).toBe('draft')
    await service.shutdown()
  })

  it('o que passa do limite fica na fila com o motivo', async () => {
    const { bus, planId } = await planBus([{ key: 'a', dependencyKeys: [] }, { key: 'b', dependencyKeys: [] }], 'ask', { maxConcurrentExecutions: 1 })
    const service = registerOrchestrationService(bus, '/fallback')
    await decidePlanProposal(bus, { planId, approved: true })
    const result = await service.startPlan(planId)
    expect(result.started).toHaveLength(1)
    expect(result.waiting).toHaveLength(1)
    expect(result.waiting[0].reason.length).toBeGreaterThan(10)
    expect(projectEvents(await bus.list(projectId)).tasks[result.waiting[0].taskId].status).toBe('queued')
    await service.shutdown()
  })

  it('no modo que age sozinho, não começa a mesma tarefa duas vezes', async () => {
    const { bus, planId } = await planBus([{ key: 'a', dependencyKeys: [] }], 'allow')
    const service = registerOrchestrationService(bus, '/fallback')
    await decidePlanProposal(bus, { planId, approved: true })
    expect((await service.startPlan(planId)).started).toEqual([`plan-task:${planId}:a`])
    expect(runtimeInstances[0].starts).toHaveLength(1)
    await service.shutdown()
  })

  it('coordinates queued missions automatically only when implementation policy is allow', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await configurePolicy(bus, { implementation: 'allow' })
    const service = registerOrchestrationService(bus, '/fallback')
    const task = await createTask(bus, { title: 'Missão automática', objective: 'Despachar pelo Mirante', acceptanceCriteria: ['Run iniciado'] })
    await eventually(() => expect(runtimeInstances[0]?.starts).toHaveLength(1))
    expect(runtimeInstances[0].starts).toHaveLength(1)
    expect(runtimeInstances[0].starts[0].taskId).toBe(task.taskId)
    expect(runtimeInstances[0].starts[0].prompt).toContain('O Mirante delegou esta missão automaticamente')
    await service.shutdown()
  })

  it('resumes the latest failed provider session as a new attempt', async () => {
    runtimeInstances.length = 0
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await selectCodexPersonalProfile(bus)
    await bus.publish({ id: 'resume-created', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'resume-run', occurredAt: '2026-08-27T10:00:00Z', payload: { execution: { id: 'resume-run', projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'queued', attempt: 1, providerThreadId: 'thread-previous', workspacePath: '/workspace', isolation: 'shared' } } })
    await bus.publish({ id: 'resume-started', type: 'execution.started', projectId, actorId: 'dev', correlationId: 'resume-run', occurredAt: '2026-08-27T10:00:01Z', payload: { executionId: 'resume-run', taskId, startedAt: '2026-08-27T10:00:01Z' } })
    await bus.publish({ id: 'resume-failed', type: 'execution.failed', projectId, actorId: 'dev', correlationId: 'resume-run', occurredAt: '2026-08-27T10:00:02Z', payload: { executionId: 'resume-run', taskId, reason: 'falhou', finishedAt: '2026-08-27T10:00:02Z', providerThreadId: 'thread-previous', usage: { outputBytes: 10, outputLines: 1 } } })
    await bus.publish({ id: 'resume-task-failed', type: 'task.failed', projectId, actorId: 'dev', correlationId: 'resume-run', occurredAt: '2026-08-27T10:00:02Z', payload: { taskId, reason: 'falhou' } })
    const service = registerOrchestrationService(bus, '/fallback')
    const handle = await service.resume(taskId)
    expect(handle.taskId).toBe(taskId)
    expect(runtimeInstances[0].starts[0].resumeSessionId).toBe('thread-previous')
    expect(runtimeInstances[0].starts[0].prompt).toContain('Retome a sessão anterior')
    await service.shutdown()
  })
})
