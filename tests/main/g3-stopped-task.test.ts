// G3-2 · Main: tarefa parada pelo humano não reinicia sozinha. Dados fictícios.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

type FakeSpec = {
  runId: string
  taskId: string
  provider: string
  prompt: string
  cwd: string
  mode: string
  timeoutMs: number
  model?: string
  resumeSessionId?: string
}

type FakeExit = {
  runId: string
  taskId?: string
  code: number | null
  status?: 'succeeded' | 'failed' | 'cancelled' | 'timed_out'
  finishedAt?: string
  error?: string
  providerThreadId?: string
  finalMessage?: string
}

const runtimeControl: {
  instances: Array<{
    options: { onExit?: (exit: FakeExit) => void }
    starts: FakeSpec[]
    cancels: string[]
    shutdowns: number
  }>
  autoCancelOnCancel: boolean
  providerThreadIdOnCancel?: string
  onStart?: (spec: FakeSpec) => Promise<void> | void
} = {
  instances: [],
  autoCancelOnCancel: true,
  providerThreadIdOnCancel: undefined,
  onStart: undefined
}

vi.mock('../../src/runtimes/codex/runtime', () => ({
  CodexCliAdapter: class FakeCodexAdapter {
    readonly provider = 'codex-cli'
    readonly options: { onExit?: (exit: FakeExit) => void }
    readonly starts: FakeSpec[] = []
    readonly cancels: string[] = []
    shutdowns = 0
    private readonly active = new Map<string, FakeSpec>()

    constructor(options: { onExit?: (exit: FakeExit) => void }) {
      this.options = {
        ...options,
        onExit: (exit: FakeExit) => {
          this.active.delete(exit.runId)
          options.onExit?.(exit)
        }
      }
      runtimeControl.instances.push(this)
    }

    isAvailable() { return true }
    async checkAvailability() { return { available: true } }

    async start(spec: FakeSpec) {
      await runtimeControl.onStart?.(spec)
      this.starts.push(spec)
      this.active.set(spec.runId, spec)
      return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli' as const, status: 'running' as const, startedAt: '2026-12-15T10:00:00.000Z', pid: 42 }
    }

    async cancel(runId: string) {
      this.cancels.push(runId)
      const spec = this.active.get(runId)
      if (!spec || !runtimeControl.autoCancelOnCancel) return
      this.active.delete(runId)
      this.options.onExit?.({
        runId,
        taskId: spec.taskId,
        code: null,
        status: 'cancelled',
        finishedAt: '2026-12-15T10:01:00.000Z',
        ...(runtimeControl.providerThreadIdOnCancel ? { providerThreadId: runtimeControl.providerThreadIdOnCancel } : {})
      })
    }

    async shutdown() {
      this.shutdowns += 1
      for (const [runId, spec] of [...this.active.entries()]) {
        this.active.delete(runId)
        this.options.onExit?.({
          runId,
          taskId: spec.taskId,
          code: null,
          status: 'cancelled',
          finishedAt: '2026-12-15T10:02:00.000Z'
        })
      }
    }
  }
}))

const prepareHooks: { onPrepare?: (executionId: string) => Promise<void> | void } = {}
vi.mock('../../src/main/git-workspace', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/git-workspace')>()
  return {
    ...actual,
    prepareWriterWorkspace: async (workspace: string, executionId: string, baseSha?: string) => {
      await prepareHooks.onPrepare?.(executionId)
      return actual.prepareWriterWorkspace(workspace, executionId, baseSha)
    }
  }
})

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { SqliteEventRepository } from '../../src/infrastructure/sqlite/event-repository'
import { bootstrapProject, createAgent, createConnection, createTask, decidePlanProposal, issueAgentInstruction, recordMaestroIntent, selectCodexPersonalProfile } from '../../src/main/command-service'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { parsePlanProposal } from '../../src/main/plan'
import { configurePolicy } from '../../src/main/policy-service'
import type { DomainEvent } from '../../src/shared/domain'

const projectId = 'project-calculator'
const tempDirs: string[] = []

afterEach(() => {
  runtimeControl.instances.length = 0
  runtimeControl.autoCancelOnCancel = true
  runtimeControl.providerThreadIdOnCancel = undefined
  runtimeControl.onStart = undefined
  prepareHooks.onPrepare = undefined
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

const gitRun = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
function createFakeGitRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'mirante-g3-2-repo-'))
  tempDirs.push(repo)
  gitRun(repo, 'init', '-q')
  writeFileSync(join(repo, 'README.md'), 'Projeto fictício Cerrado\n')
  gitRun(repo, 'add', 'README.md')
  gitRun(repo, '-c', 'user.name=Teste Ficticio', '-c', 'user.email=teste@ficticio.invalid', 'commit', '-q', '-m', 'base')
  return repo
}

async function eventually(check: () => void | Promise<void>, timeout = 5000) {
  await vi.waitFor(check, { timeout, interval: 5 })
}

async function setupAutonomousProject(options: { git?: boolean; dbPath?: string } = {}) {
  const bus = options.dbPath
    ? new EventBus(await SqliteEventRepository.open(options.dbPath))
    : new EventBus(new MemoryEventRepository())
  const workspace = options.git ? createFakeGitRepo() : '/workspace-ficticio'
  await bootstrapProject(bus)
  await recordWorkspaceSelection(bus, workspace)
  await selectCodexPersonalProfile(bus)
  await configurePolicy(bus, { implementation: 'allow', plan_apply: 'allow' })
  return { bus, workspace }
}

describe('G3-2 · tarefa parada pelo humano não reinicia sozinha', () => {
  it('não reinicia implementação parada por task.queued, plan.applied, fim de outra run nem reinício do app', async () => {
    const dbDir = mkdtempSync(join(tmpdir(), 'mirante-g3-2-db-'))
    tempDirs.push(dbDir)
    const dbFile = join(dbDir, 'events.db')

    const { bus, workspace } = await setupAutonomousProject({ git: true, dbPath: dbFile })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Implementar módulo fictício.' })).agentId
    const bia = (await createAgent(bus, { name: 'Bia', role: 'developer', mission: 'Implementar módulo paralelo fictício.' })).agentId
    const tParada = (await createTask(bus, { title: 'Tarefa parada', objective: 'Será parada pelo humano', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const tParalela = (await createTask(bus, { title: 'Tarefa paralela', objective: 'Segue rodando', acceptanceCriteria: ['ok'], assigneeId: bia })).taskId

    const service = registerOrchestrationService(bus, workspace)
    await service.coordinate()
    await eventually(() => expect(runtimeControl.instances[0].starts).toHaveLength(2))

    const runtime = runtimeControl.instances[0]
    const paradaRun = runtime.starts.find((spec) => spec.taskId === tParada)!
    const paralelaRun = runtime.starts.find((spec) => spec.taskId === tParalela)!
    const startsFor = (id: string) => runtimeControl.instances.flatMap((item) => item.starts).filter((spec) => spec.taskId === id).length

    await service.cancel(paradaRun.runId)
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tParada].status).toBe('failed'))

    // 1. Outro task.queued não reinicia a tarefa parada.
    const caio = (await createAgent(bus, { name: 'Caio', role: 'developer', mission: 'Implementar fila nova.' })).agentId
    const tOutro = (await createTask(bus, { title: 'Nova tarefa', objective: 'Outro item na fila', acceptanceCriteria: ['ok'], assigneeId: caio })).taskId
    await eventually(() => expect(runtime.starts.some((spec) => spec.taskId === tOutro)).toBe(true))
    expect(startsFor(tParada)).toBe(1)

    // 2. plan.applied não reinicia a tarefa parada.
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Plano fictício.',
      specialists: [
        { key: 'devp', name: 'Dev Plano', role: 'developer', mission: 'Codar.' },
        { key: 'revp', name: 'Rev Plano', role: 'reviewer', mission: 'Revisar.' }
      ],
      tasks: [{ key: 'p1', title: 'Tarefa do plano', objective: 'Executar plano', acceptanceCriteria: ['ok'], developerKey: 'devp', reviewerKey: 'revp', dependencyKeys: [] }]
    }), { id: 'plan-g3-2', projectId, goal: 'Plano', createdAt: new Date().toISOString() })
    await bus.publish({ id: 'plan-proposed-g3-2', type: 'plan.proposed', projectId, actorId: 'maestro', correlationId: 'plan-g3-2', occurredAt: new Date().toISOString(), payload: { plan } } satisfies DomainEvent)
    await decidePlanProposal(bus, { planId: plan.id, approved: true })
    await eventually(() => expect(runtime.starts.some((spec) => spec.taskId === 'plan-task:plan-g3-2:p1')).toBe(true))
    expect(startsFor(tParada)).toBe(1)

    // 3. Fim de outra execução não reinicia a tarefa parada.
    runtime.options.onExit?.({ runId: paralelaRun.runId, taskId: tParalela, code: 1, status: 'failed', finishedAt: '2026-12-15T10:05:00.000Z' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tParalela].status).toBe('failed'))
    expect(startsFor(tParada)).toBe(1)

    await service.shutdown()

    // 4. Reinício do app: novo repository + novo service + reconcile() + coordinate().
    const reopenedBus = new EventBus(await SqliteEventRepository.open(dbFile))
    const restartedService = registerOrchestrationService(reopenedBus, workspace)
    await restartedService.reconcile()
    await restartedService.coordinate()
    await new Promise((resolve) => setTimeout(resolve, 40))

    expect(startsFor(tParada)).toBe(1)
    expect(projectEvents(await reopenedBus.list(projectId)).tasks[tParada].status).toBe('failed')
    await restartedService.shutdown()
  })

  it('não reinicia revisão parada pelo humano em nenhum caminho automático nem após reinício', async () => {
    const dbDir = mkdtempSync(join(tmpdir(), 'mirante-g3-2-rev-'))
    tempDirs.push(dbDir)
    const dbFile = join(dbDir, 'events.db')

    const { bus, workspace } = await setupAutonomousProject({ git: true, dbPath: dbFile })
    const rev = (await createAgent(bus, { name: 'Revisor Fictício', role: 'reviewer', mission: 'Revisar entrega.' })).agentId
    const dev = (await createAgent(bus, { name: 'Dev Fictício', role: 'developer', mission: 'Codar entrega.' })).agentId
    await createConnection(bus, { sourceId: dev, targetId: rev, kind: 'reviews' })
    const tRev = (await createTask(bus, { title: 'Com revisão parada', objective: 'Revisão será parada', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId

    const service = registerOrchestrationService(bus, workspace)
    await service.coordinate()
    await eventually(() => expect(runtimeControl.instances[0].starts).toHaveLength(1))
    const runtime = runtimeControl.instances[0]
    const implRun = runtime.starts[0]

    runtime.options.onExit?.({ runId: implRun.runId, taskId: tRev, code: 0, status: 'succeeded', finalMessage: 'Implementado.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))
    const reviewRun = runtime.starts[1]
    expect(reviewRun.mode).toBe('read-only')

    await service.cancel(reviewRun.runId)
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tRev].status).toBe('failed'))

    await createTask(bus, { title: 'Outra após revisão parada', objective: 'Rodar normalmente', acceptanceCriteria: ['ok'], assigneeId: dev })
    await eventually(() => expect(runtime.starts.length).toBeGreaterThanOrEqual(3))
    expect(runtime.starts.filter((spec) => spec.taskId === tRev)).toHaveLength(2)

    await service.shutdown()

    const reopenedBus = new EventBus(await SqliteEventRepository.open(dbFile))
    const restartedService = registerOrchestrationService(reopenedBus, workspace)
    await restartedService.reconcile()
    await restartedService.coordinate()
    await new Promise((resolve) => setTimeout(resolve, 40))

    expect(runtimeControl.instances.flatMap((item) => item.starts).filter((spec) => spec.taskId === tRev)).toHaveLength(2)
    expect(projectEvents(await reopenedBus.list(projectId)).tasks[tRev].status).toBe('failed')
    await restartedService.shutdown()
  })

  it('parada é específica: outras tarefas continuam e a vaga/agente liberados atendem a próxima da fila', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    await configurePolicy(bus, { implementation: 'allow' }, { maxConcurrentExecutions: 2 })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const bia = (await createAgent(bus, { name: 'Bia', role: 'developer', mission: 'Codar.' })).agentId
    const t1 = (await createTask(bus, { title: 'Primeira da Ana', objective: 'A1', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const t2 = (await createTask(bus, { title: 'Segunda da Ana', objective: 'A2', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const tBia = (await createTask(bus, { title: 'Tarefa da Bia', objective: 'B1', acceptanceCriteria: ['ok'], assigneeId: bia })).taskId

    const service = registerOrchestrationService(bus, workspace)
    await service.coordinate()
    await eventually(() => expect(runtimeControl.instances[0].starts).toHaveLength(2))
    const runtime = runtimeControl.instances[0]
    const startedFirst = runtime.starts.map((spec) => spec.taskId)
    expect(startedFirst).toContain(t1)
    expect(startedFirst).toContain(tBia)

    const anaRun = runtime.starts.find((spec) => spec.taskId === t1)!
    await service.cancel(anaRun.runId)

    await eventually(() => expect(runtime.starts.some((spec) => spec.taskId === t2)).toBe(true))
    expect(runtime.starts.filter((spec) => spec.taskId === t1)).toHaveLength(1)
    const state = projectEvents(await bus.list(projectId))
    expect(state.tasks[t1].status).toBe('failed')
    expect(state.tasks[t2].status).toBe('in_progress')
    expect(state.tasks[tBia].status).toBe('in_progress')
    await service.shutdown()
  })

  it('mantém reinício automático normal para cancelamento por shutdown, instrução/erro interno e falha comum', async () => {
    const dbDir = mkdtempSync(join(tmpdir(), 'mirante-g3-2-auto-'))
    tempDirs.push(dbDir)
    const dbFile = join(dbDir, 'events.db')

    const { bus, workspace } = await setupAutonomousProject({ git: true, dbPath: dbFile })
    await configurePolicy(bus, { implementation: 'allow', plan_apply: 'allow' }, { consecutiveFailureLimit: 10 })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const bia = (await createAgent(bus, { name: 'Bia', role: 'developer', mission: 'Codar.' })).agentId
    const caio = (await createAgent(bus, { name: 'Caio', role: 'developer', mission: 'Codar.' })).agentId
    const tShutdown = (await createTask(bus, { title: 'Interrompida no shutdown', objective: 'S', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const tInternal = (await createTask(bus, { title: 'Cancelada por instrução/erro interno', objective: 'I', acceptanceCriteria: ['ok'], assigneeId: bia })).taskId
    const tFailed = (await createTask(bus, { title: 'Falha comum', objective: 'F', acceptanceCriteria: ['ok'], assigneeId: caio })).taskId

    const service = registerOrchestrationService(bus, workspace)
    await service.coordinate()
    await eventually(() => expect(runtimeControl.instances[0].starts).toHaveLength(3))
    const runtime = runtimeControl.instances[0]

    // Falha comum
    const failRun = runtime.starts.find((spec) => spec.taskId === tFailed)!
    runtime.options.onExit?.({ runId: failRun.runId, taskId: tFailed, code: 1, status: 'failed', finishedAt: '2026-12-15T10:03:00.000Z' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tFailed].status).toBe('failed'))

    // Cancelamento interno via instrução ao agente (não é service.cancel)
    const internalRun = runtime.starts.find((spec) => spec.taskId === tInternal)!
    await issueAgentInstruction(bus, { taskId: tInternal, agentId: bia, body: 'Mude o foco.' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tInternal].status).toBe('failed'))
    expect(internalRun).toBeDefined()

    // Shutdown cancela a execução ainda ativa (tShutdown)
    await service.shutdown()
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tShutdown].status).toBe('failed'))

    // Reinício: todas as três voltam a rodar automaticamente
    const reopenedBus = new EventBus(await SqliteEventRepository.open(dbFile))
    const restartedService = registerOrchestrationService(reopenedBus, workspace)
    await restartedService.reconcile()
    await restartedService.coordinate()
    await eventually(() => expect(runtimeControl.instances[1].starts).toHaveLength(3))
    expect(runtimeControl.instances[1].starts.map((spec) => spec.taskId).sort()).toEqual([tShutdown, tInternal, tFailed].sort())
    await restartedService.shutdown()
  })

  it('start(taskId, prompt) manual inicia nova tentativa após parada e volta às regras normais depois dela', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const t1 = (await createTask(bus, { title: 'Retentativa manual', objective: 'Testar start manual', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId

    const service = registerOrchestrationService(bus, workspace)
    await service.coordinate()
    await eventually(() => expect(runtimeControl.instances[0].starts).toHaveLength(1))
    const runtime = runtimeControl.instances[0]

    await service.cancel(runtime.starts[0].runId)
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[t1].status).toBe('failed'))

    // start manual funciona
    const retry = await service.start(t1, 'Tentar novamente agora')
    expect(runtime.starts).toHaveLength(2)
    expect(projectEvents(await bus.list(projectId)).tasks[t1].status).toBe('in_progress')

    // Nova tentativa falha de forma comum -> volta a seguir regras normais (coordinate() reinicia)
    runtime.options.onExit?.({ runId: retry.runId, taskId: t1, code: 1, status: 'failed', finishedAt: '2026-12-15T10:04:00.000Z' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[t1].status).toBe('failed'))

    await service.coordinate()
    await eventually(() => expect(runtime.starts).toHaveLength(3))
    await service.shutdown()
  })

  it('resume(taskId) de tarefa parada só continua se providerThreadId e worktree existirem; senão rejeita em PT-BR sem iniciar nada', async () => {
    // Caso 1: tem providerThreadId e worktree existe -> retoma sessão no worktree existente
    const { bus: bus1, workspace: ws1 } = await setupAutonomousProject({ git: true })
    const ana1 = (await createAgent(bus1, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const tOk = (await createTask(bus1, { title: 'Com sessão e worktree', objective: 'Retomar', acceptanceCriteria: ['ok'], assigneeId: ana1 })).taskId
    const service1 = registerOrchestrationService(bus1, ws1)
    runtimeControl.providerThreadIdOnCancel = 'thread-ana-123'
    const first = await service1.start(tOk, 'Começar')
    const runtime1 = runtimeControl.instances[0]
    const worktreePath = runtime1.starts[0].cwd
    await service1.cancel(first.runId)
    await eventually(async () => expect(projectEvents(await bus1.list(projectId)).tasks[tOk].status).toBe('failed'))

    const resumed = await service1.resume(tOk)
    expect(resumed.taskId).toBe(tOk)
    expect(runtime1.starts).toHaveLength(2)
    expect(runtime1.starts[1].resumeSessionId).toBe('thread-ana-123')
    expect(runtime1.starts[1].cwd).toBe(worktreePath)
    await service1.shutdown()

    // Caso 2: sem providerThreadId -> rejeita em PT-BR e não inicia nada
    runtimeControl.instances.length = 0
    runtimeControl.providerThreadIdOnCancel = undefined
    const { bus: bus2, workspace: ws2 } = await setupAutonomousProject({ git: true })
    const ana2 = (await createAgent(bus2, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const tNoThread = (await createTask(bus2, { title: 'Sem thread', objective: 'Rejeitar', acceptanceCriteria: ['ok'], assigneeId: ana2 })).taskId
    const service2 = registerOrchestrationService(bus2, ws2)
    const runNoThread = await service2.start(tNoThread, 'Começar')
    await service2.cancel(runNoThread.runId)
    await eventually(async () => expect(projectEvents(await bus2.list(projectId)).tasks[tNoThread].status).toBe('failed'))

    await expect(service2.resume(tNoThread)).rejects.toThrow(/sessão anterior|provider/i)
    expect(runtimeControl.instances[0].starts).toHaveLength(1)
    await service2.shutdown()

    // Caso 3: tem providerThreadId, mas worktree foi removido -> rejeita em PT-BR e não inicia nada
    runtimeControl.instances.length = 0
    runtimeControl.providerThreadIdOnCancel = 'thread-ana-456'
    const { bus: bus3, workspace: ws3 } = await setupAutonomousProject({ git: true })
    const ana3 = (await createAgent(bus3, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const tNoWt = (await createTask(bus3, { title: 'Sem worktree', objective: 'Rejeitar', acceptanceCriteria: ['ok'], assigneeId: ana3 })).taskId
    const service3 = registerOrchestrationService(bus3, ws3)
    const runNoWt = await service3.start(tNoWt, 'Começar')
    const removedWorktree = runtimeControl.instances[0].starts[0].cwd
    await service3.cancel(runNoWt.runId)
    await eventually(async () => expect(projectEvents(await bus3.list(projectId)).tasks[tNoWt].status).toBe('failed'))
    rmSync(removedWorktree, { recursive: true, force: true })

    await expect(service3.resume(tNoWt)).rejects.toThrow(/worktree/i)
    expect(runtimeControl.instances[0].starts).toHaveLength(1)
    await service3.shutdown()
  })

  it('parada durante o preparo (antes de existir processo do provider) cancela sem disparar o provider e não reinicia sozinha', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const tPrep = (await createTask(bus, { title: 'Parada no preparo', objective: 'Cancelar antes do spawn', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const tNext = (await createTask(bus, { title: 'Próxima da Ana', objective: 'Assumir vaga liberada', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId

    const service = registerOrchestrationService(bus, workspace)
    // Segura o segundo preparo? Não, segura durante execution.created -> cancela antes do adapter.start!
    let createdExecutionId = ''
    let cancelPromise: Promise<void> | undefined
    bus.subscribe((event) => {
      if (event.type === 'execution.created' && (event.payload as { execution: { taskId: string; id: string } }).execution.taskId === tPrep) {
        createdExecutionId = (event.payload as { execution: { id: string } }).execution.id
        cancelPromise = service.cancel(createdExecutionId)
      }
    })

    const handle = await service.start(tPrep, 'Preparar e parar')
    await cancelPromise
    expect(handle.status).toBe('cancelled')
    expect(runtimeControl.instances[0].starts.filter((spec) => spec.taskId === tPrep)).toHaveLength(0)

    const state = projectEvents(await bus.list(projectId))
    expect(state.executions[createdExecutionId].status).toBe('cancelled')
    expect(state.tasks[tPrep].status).toBe('failed')

    // Vaga e agente liberados permitem que a próxima tarefa da Ana inicie, sem reiniciar tPrep.
    await eventually(() => expect(runtimeControl.instances[0].starts.some((spec) => spec.taskId === tNext)).toBe(true))
    await service.coordinate()
    expect(runtimeControl.instances[0].starts.filter((spec) => spec.taskId === tPrep)).toHaveLength(0)
    await service.shutdown()
  })

  it('parada durante prepareWriterWorkspace ou enquanto adapter.start aguarda também não deixa o provider continuar e respeita a parada', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const bia = (await createAgent(bus, { name: 'Bia', role: 'developer', mission: 'Codar.' })).agentId
    const tWorktree = (await createTask(bus, { title: 'Parada no worktree', objective: 'Parar antes de execution.created', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const tInStart = (await createTask(bus, { title: 'Parada no adapter.start', objective: 'Parar com start em voo', acceptanceCriteria: ['ok'], assigneeId: bia })).taskId

    const service = registerOrchestrationService(bus, workspace)

    // 1) Parada durante prepareWriterWorkspace
    let gateOpen!: () => void
    const gate = new Promise<void>((resolve) => { gateOpen = resolve })
    let capturedExecId = ''
    prepareHooks.onPrepare = async (executionId) => {
      capturedExecId = executionId
      await gate
    }
    const starting1 = service.start(tWorktree, 'Preparando worktree')
    await eventually(() => expect(capturedExecId).not.toBe(''))
    await service.cancel(capturedExecId)
    gateOpen()
    const handle1 = await starting1
    prepareHooks.onPrepare = undefined
    expect(handle1.status).toBe('cancelled')
    expect(runtimeControl.instances[0].starts.filter((spec) => spec.taskId === tWorktree)).toHaveLength(0)

    // 2) Parada enquanto adapter.start está aguardando antes do spawn
    let startGateOpen!: () => void
    const startGate = new Promise<void>((resolve) => { startGateOpen = resolve })
    let inStartRunId = ''
    runtimeControl.onStart = async (spec) => {
      if (spec.taskId === tInStart) {
        inStartRunId = spec.runId
        await startGate
      }
    }
    const starting2 = service.start(tInStart, 'Iniciando provider')
    await eventually(() => expect(inStartRunId).not.toBe(''))
    await service.cancel(inStartRunId)
    startGateOpen()
    const handle2 = await starting2
    runtimeControl.onStart = undefined
    expect(handle2.status).toBe('cancelled')
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tInStart].status).toBe('failed'))

    await service.coordinate()
    expect(runtimeControl.instances[0].starts.filter((spec) => spec.taskId === tWorktree)).toHaveLength(0)
    expect(runtimeControl.instances[0].starts.filter((spec) => spec.taskId === tInStart)).toHaveLength(1)
    await service.shutdown()
  })

  it('resume(taskId) rejeita revisão parada, mantém falha comum como hoje e reconhece pausa via Maestro', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    await configurePolicy(bus, { implementation: 'ask' })
    const dev = (await createAgent(bus, { name: 'Dev Fictício', role: 'developer', mission: 'Codar.' })).agentId
    const rev = (await createAgent(bus, { name: 'Rev Fictício', role: 'reviewer', mission: 'Revisar.' })).agentId
    await createConnection(bus, { sourceId: dev, targetId: rev, kind: 'reviews' })
    const tRevStop = (await createTask(bus, { title: 'Revisão parada', objective: 'Rejeitar resume', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId
    const tFail = (await createTask(bus, { title: 'Falha comum', objective: 'Resume normal', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId

    const service = registerOrchestrationService(bus, workspace)
    const implHandle = await service.start(tRevStop, 'Implementar')
    const runtime = runtimeControl.instances[0]
    runtime.options.onExit?.({ runId: implHandle.runId, taskId: tRevStop, code: 0, status: 'succeeded', providerThreadId: 'thread-dev-ok', finalMessage: 'Pronto.' })
    await eventually(() => expect(runtime.starts).toHaveLength(2))

    // Pausa via comando ao Maestro (recordMaestroIntent -> pause_flow -> service.cancel)
    await recordMaestroIntent(bus, { body: 'pare tudo agora', taskId: tRevStop }, { cancel: (id) => service.cancel(id) })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tRevStop].status).toBe('failed'))

    await expect(service.resume(tRevStop)).rejects.toThrow(/implementação|nova tentativa/i)
    expect(runtime.starts).toHaveLength(2)

    // Mesmo mudando policy para allow, a revisão parada pelo Maestro não reinicia sozinha
    await configurePolicy(bus, { implementation: 'allow' })
    await service.coordinate()
    expect(runtime.starts.filter((spec) => spec.taskId === tRevStop)).toHaveLength(2)

    // A tarefa em fila (tFail) inicia pelo coordinate(), falha e mantém resume() normal
    await eventually(() => expect(runtime.starts.some((spec) => spec.taskId === tFail)).toBe(true))
    const failRun = runtime.starts.find((spec) => spec.taskId === tFail)!
    runtime.options.onExit?.({ runId: failRun.runId, taskId: tFail, code: 1, status: 'failed', finishedAt: '2026-12-15T10:06:00.000Z' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tFail].status).toBe('failed'))
    await configurePolicy(bus, { implementation: 'ask' })
    const resumedFail = await service.resume(tFail)
    expect(resumedFail.taskId).toBe(tFail)
    expect(runtime.starts.filter((spec) => spec.taskId === tFail)).toHaveLength(2)
    await service.shutdown()
  })
})
