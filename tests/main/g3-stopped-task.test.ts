// G3-2 · Main: tarefa parada pelo humano não reinicia sozinha. Dados fictícios.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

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
import { bootstrapProject, createAgent, createConnection, createTask, decidePlanProposal, issueAgentInstruction, selectCodexPersonalProfile } from '../../src/main/command-service'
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
  await bootstrapProject(bus, { squad: 'example' })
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

  it('resume(taskId) rejeita revisão parada, mantém falha comum como hoje e reconhece pausa pedida pela pessoa', async () => {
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

    // Pausa pedida pela pessoa: cancela as execuções em andamento da tarefa
    for (const execution of Object.values(projectEvents(await bus.list(projectId)).executions).filter((item) => item.taskId === tRevStop && ['queued', 'starting', 'running'].includes(item.status))) await service.cancel(execution.id)
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tRevStop].status).toBe('failed'))

    await expect(service.resume(tRevStop)).rejects.toThrow(/implementação|nova tentativa/i)
    expect(runtime.starts).toHaveLength(2)

    // Mesmo mudando policy para allow, a revisão parada pelo Mirante não reinicia sozinha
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

  it('item 1: cancel() grava pedido no disco antes do adapter, reconcile() fecha crash como parada humana e shutdown() aguarda onExit pendente com limite', async () => {
    // 1a. Crash após cancel() (antes de onExit) sobre SQLite: reconcile() fecha como parada humana
    const dbDir1 = mkdtempSync(join(tmpdir(), 'mirante-g3-2-crash-'))
    tempDirs.push(dbDir1)
    const dbFile1 = join(dbDir1, 'events.db')
    const { bus: bus1, workspace: ws1 } = await setupAutonomousProject({ git: true, dbPath: dbFile1 })
    const ana1 = (await createAgent(bus1, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const tCrash = (await createTask(bus1, { title: 'Crash após parar', objective: 'Persistir stop request', acceptanceCriteria: ['ok'], assigneeId: ana1 })).taskId
    const service1 = registerOrchestrationService(bus1, ws1)
    runtimeControl.autoCancelOnCancel = false
    const run1 = await service1.start(tCrash, 'Executar')

    await service1.cancel(run1.runId)

    // Reabre SQLite diretamente (simulando queda do processo antes de onExit rodar)
    const crashedBus = new EventBus(await SqliteEventRepository.open(dbFile1))
    const rawEvents = await crashedBus.list(projectId)
    expect(rawEvents.some((e) => e.type === 'execution.stop.requested' && e.actorId === 'human' && (e.payload as { executionId?: string }).executionId === run1.runId)).toBe(true)

    const recoveredService = registerOrchestrationService(crashedBus, ws1)
    expect(await recoveredService.reconcile()).toBe(1)
    const stateAfterReconcile = projectEvents(await crashedBus.list(projectId))
    expect(stateAfterReconcile.executions[run1.runId].status).toBe('cancelled')
    expect(stateAfterReconcile.tasks[tCrash].status).toBe('failed')
    expect(stateAfterReconcile.events.some((e) => e.type === 'execution.cancelled' && e.actorId === 'human' && (e.payload as { executionId?: string }).executionId === run1.runId)).toBe(true)

    await recoveredService.coordinate()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(runtimeControl.instances[1].starts).toHaveLength(0)
    await recoveredService.shutdown()

    // 1b. Falha ao gravar pedido de parada: ainda para o processo e propaga o erro
    runtimeControl.instances.length = 0
    runtimeControl.autoCancelOnCancel = true
    const { bus: busErr, workspace: wsErr } = await setupAutonomousProject({ git: true })
    const anaErr = (await createAgent(busErr, { name: 'Ana Erro', role: 'developer', mission: 'Codar.' })).agentId
    const tErr = (await createTask(busErr, { title: 'Erro no log', objective: 'Ainda para', acceptanceCriteria: ['ok'], assigneeId: anaErr })).taskId
    const serviceErr = registerOrchestrationService(busErr, wsErr)
    const runErr = await serviceErr.start(tErr, 'Executar')
    const origPublish = busErr.publish.bind(busErr)
    vi.spyOn(busErr, 'publish').mockImplementation(async (event) => {
      if (event.type === 'execution.stop.requested') throw new Error('Falha simulada no SQLite')
      return origPublish(event)
    })
    await expect(serviceErr.cancel(runErr.runId)).rejects.toThrow('Falha simulada no SQLite')
    expect(runtimeControl.instances[0].cancels).toContain(runErr.runId)
    await eventually(async () => expect(projectEvents(await busErr.list(projectId)).tasks[tErr].status).toBe('failed'))
    await serviceErr.shutdown()

    // 1c. shutdown() normal aguarda onExit pendente antes de resolver (sobre SQLite)
    runtimeControl.instances.length = 0
    const dbDir2 = mkdtempSync(join(tmpdir(), 'mirante-g3-2-shutdown-'))
    tempDirs.push(dbDir2)
    const dbFile2 = join(dbDir2, 'events.db')
    const { bus: bus2, workspace: ws2 } = await setupAutonomousProject({ git: true, dbPath: dbFile2 })
    const ana2 = (await createAgent(bus2, { name: 'Ana Shutdown', role: 'developer', mission: 'Codar.' })).agentId
    const tSlow = (await createTask(bus2, { title: 'Shutdown com onExit lento', objective: 'Aguardar flush', acceptanceCriteria: ['ok'], assigneeId: ana2 })).taskId
    const service2 = registerOrchestrationService(bus2, ws2)
    const run2 = await service2.start(tSlow, 'Executar')

    // Atrasa outputEffects para garantir que onExit tenha trabalho assíncrono pendente durante shutdown()
    const origPub2 = bus2.publish.bind(bus2)
    vi.spyOn(bus2, 'publish').mockImplementation(async (event) => {
      if (event.type === 'message.sent') await new Promise((resolve) => setTimeout(resolve, 60))
      return origPub2(event)
    })
    ;(runtimeControl.instances[0].options as { onOutput?: (out: unknown) => void }).onOutput?.({
      runId: run2.runId, stream: 'stdout', text: 'saída lenta'
    })
    await service2.cancel(run2.runId)
    await service2.shutdown()

    // Assim que shutdown() resolveu, o SQLite em disco já tem execution.cancelled por humano
    const reopenedAfterShutdown = new EventBus(await SqliteEventRepository.open(dbFile2))
    const afterShutdownState = projectEvents(await reopenedAfterShutdown.list(projectId))
    expect(afterShutdownState.executions[run2.runId].status).toBe('cancelled')
    expect(afterShutdownState.tasks[tSlow].status).toBe('failed')
    const svcAfterShutdown = registerOrchestrationService(reopenedAfterShutdown, ws2)
    expect(await svcAfterShutdown.reconcile()).toBe(0)
    await svcAfterShutdown.coordinate()
    expect(runtimeControl.instances[1].starts).toHaveLength(0)
    await svcAfterShutdown.shutdown()

    // 1d. shutdown() com onExit travado respeita o limite de tempo para sempre poder fechar
    runtimeControl.instances.length = 0
    const { bus: busHang, workspace: wsHang } = await setupAutonomousProject({ git: true })
    const anaHang = (await createAgent(busHang, { name: 'Ana Travada', role: 'developer', mission: 'Codar.' })).agentId
    const tHang = (await createTask(busHang, { title: 'onExit travado', objective: 'Timeout no shutdown', acceptanceCriteria: ['ok'], assigneeId: anaHang })).taskId
    const serviceHang = registerOrchestrationService(busHang, wsHang)
    const runHang = await serviceHang.start(tHang, 'Executar')
    vi.spyOn(busHang, 'publish').mockImplementation(() => new Promise(() => {}))
    ;(runtimeControl.instances[0].options as { onOutput?: (out: unknown) => void }).onOutput?.({
      runId: runHang.runId, stream: 'stdout', text: 'travou'
    })
    runtimeControl.instances[0].options.onExit?.({ runId: runHang.runId, taskId: tHang, code: null, status: 'cancelled' })
    vi.useFakeTimers()
    try {
      let resolved = false
      const shutPromise = serviceHang.shutdown().then(() => { resolved = true })
      await vi.advanceTimersByTimeAsync(2_500)
      await shutPromise
      expect(resolved).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('item 2: parada humana vence mesmo se o provider sair como succeeded, failed ou timed_out (impl e review), preservando worktree e threadId', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    const dev = (await createAgent(bus, { name: 'Ana Dev', role: 'developer', mission: 'Codar.' })).agentId
    const rev = (await createAgent(bus, { name: 'Bia Rev', role: 'reviewer', mission: 'Revisar.' })).agentId
    await createConnection(bus, { sourceId: dev, targetId: rev, kind: 'reviews' })
    const tImplSucc = (await createTask(bus, { title: 'Impl succeeded após stop', objective: 'Stop vence', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId
    const tImplFail = (await createTask(bus, { title: 'Impl failed após stop', objective: 'Stop vence', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId
    const tImplTimeout = (await createTask(bus, { title: 'Impl timed_out após stop', objective: 'Stop vence', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId
    const tRevSucc = (await createTask(bus, { title: 'Review succeeded após stop', objective: 'Stop vence', acceptanceCriteria: ['ok'], assigneeId: dev })).taskId

    await configurePolicy(bus, { implementation: 'ask' }, { consecutiveFailureLimit: 20 })
    const service = registerOrchestrationService(bus, workspace)
    runtimeControl.autoCancelOnCancel = false

    // 2a. Impl: cancel() antes do exit, provider sai como succeeded com arquivo no worktree e threadId
    const h1 = await service.start(tImplSucc, 'Implementar')
    const runtime = runtimeControl.instances[0]
    const wtPath = runtime.starts[0].cwd
    writeFileSync(join(wtPath, 'rascunho.txt'), 'trabalho parcial\n')
    const headBefore = gitRun(wtPath, 'rev-parse', 'HEAD')
    await service.cancel(h1.runId)
    runtime.options.onExit?.({
      runId: h1.runId, taskId: tImplSucc, code: 0, status: 'succeeded',
      providerThreadId: 'thread-parcial-1', finalMessage: 'Terminei.'
    })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tImplSucc].status).toBe('failed'))

    const s1 = projectEvents(await bus.list(projectId))
    expect(s1.executions[h1.runId]).toMatchObject({ status: 'cancelled', providerThreadId: 'thread-parcial-1' })
    expect(s1.executions[h1.runId].commitSha).toBeUndefined()
    expect(gitRun(wtPath, 'rev-parse', 'HEAD')).toBe(headBefore)
    expect(gitRun(wtPath, 'status', '--porcelain')).toContain('rascunho.txt')
    expect(Object.values(s1.executions).filter((e) => e.taskId === tImplSucc && e.kind === 'review')).toHaveLength(0)

    // 2b. Impl: cancel() antes do exit, provider sai como failed
    const h2 = await service.start(tImplFail, 'Implementar 2')
    await service.cancel(h2.runId)
    runtime.options.onExit?.({ runId: h2.runId, taskId: tImplFail, code: 1, status: 'failed', providerThreadId: 'thread-parcial-2', error: 'erro tardio' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tImplFail].status).toBe('failed'))
    expect(projectEvents(await bus.list(projectId)).executions[h2.runId]).toMatchObject({ status: 'cancelled', providerThreadId: 'thread-parcial-2' })

    // 2c. Impl: cancel() antes do exit, provider sai como timed_out
    const h3 = await service.start(tImplTimeout, 'Implementar 3')
    await service.cancel(h3.runId)
    runtime.options.onExit?.({ runId: h3.runId, taskId: tImplTimeout, code: null, status: 'timed_out' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tImplTimeout].status).toBe('failed'))
    expect(projectEvents(await bus.list(projectId)).executions[h3.runId].status).toBe('cancelled')

    // 2d. Review: cancel() antes do exit, reviewer sai como succeeded (rejected) -> NÃO requeue nem aprova
    const h4 = await service.start(tRevSucc, 'Implementar 4')
    runtime.options.onExit?.({ runId: h4.runId, taskId: tRevSucc, code: 0, status: 'succeeded', finalMessage: 'Pronto.' })
    await eventually(() => expect(runtime.starts.some((s) => s.taskId === tRevSucc && s.mode === 'read-only')).toBe(true))
    const revSpec = runtime.starts.find((s) => s.taskId === tRevSucc && s.mode === 'read-only')!
    await service.cancel(revSpec.runId)
    runtime.options.onExit?.({ runId: revSpec.runId, taskId: tRevSucc, code: 0, status: 'succeeded', finalMessage: '{"approved":false,"notes":"Rejeitado"}' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tRevSucc].status).toBe('failed'))
    const s4 = projectEvents(await bus.list(projectId))
    expect(s4.executions[revSpec.runId].status).toBe('cancelled')
    expect(s4.events.some((e) => e.type === 'review.completed' && (e.payload as { taskId?: string }).taskId === tRevSucc)).toBe(false)

    // Nenhuma das 4 tarefas paradas reinicia com coordinate() em allow
    await configurePolicy(bus, { implementation: 'allow' }, { consecutiveFailureLimit: 20 })
    const startsBeforeCoord = runtime.starts.length
    await service.coordinate()
    expect(runtime.starts.length).toBe(startsBeforeCoord)

    // resume() ainda funciona na tImplSucc porque providerThreadId e worktree foram preservados
    await configurePolicy(bus, { implementation: 'ask' })
    const resumed = await service.resume(tImplSucc)
    expect(resumed.taskId).toBe(tImplSucc)
    expect(runtime.starts.at(-1)?.resumeSessionId).toBe('thread-parcial-1')

    // 2e. Stop que chega DEPOIS que o resultado já foi gravado não muda nada
    const devLate = (await createAgent(bus, { name: 'Caio Late', role: 'developer', mission: 'Codar.' })).agentId
    const tLateStop = (await createTask(bus, { title: 'Stop após resultado gravado', objective: 'Não altera nada', acceptanceCriteria: ['ok'], assigneeId: devLate })).taskId
    const h5 = await service.start(tLateStop, 'Implementar 5')
    runtime.options.onExit?.({ runId: h5.runId, taskId: tLateStop, code: 0, status: 'succeeded', finalMessage: 'Concluído.' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).executions[h5.runId].status).toBe('succeeded'))
    await service.cancel(h5.runId)
    const s5 = projectEvents(await bus.list(projectId))
    expect(s5.executions[h5.runId].status).toBe('succeeded')
    expect(s5.events.some((e) => e.type === 'execution.stop.requested' && (e.payload as { executionId?: string }).executionId === h5.runId)).toBe(false)

    await service.shutdown()
  })

  it('item 3: exceção após preparingRuns.add limpa preparingRuns, humanCancelledRuns, activeRuns, vaga, agente e fecha execução no log', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    const ana = (await createAgent(bus, { name: 'Ana', role: 'developer', mission: 'Codar.' })).agentId
    const t1 = (await createTask(bus, { title: 'Falha no preparo 1', objective: 'Limpar tudo', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const t2 = (await createTask(bus, { title: 'Tentativa seguinte', objective: 'Não travar vaga/agente', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    await configurePolicy(bus, { implementation: 'ask' }, { maxConcurrentExecutions: 1 })
    const service = registerOrchestrationService(bus, workspace)

    // 3a. Exceção durante execution.starting em startExecution
    const origPublish = bus.publish.bind(bus)
    let failNextStarting = true
    const spy = vi.spyOn(bus, 'publish').mockImplementation(async (event) => {
      if (failNextStarting && event.type === 'execution.starting') {
        failNextStarting = false
        throw new Error('Erro simulado ao gravar starting')
      }
      return origPublish(event)
    })
    await expect(service.start(t1, 'Vai falhar no starting')).rejects.toThrow('Erro simulado ao gravar starting')
    spy.mockRestore()

    expect(service.activeRunCount()).toBe(0)
    const stateAfterImplErr = projectEvents(await bus.list(projectId))
    const createdExec = Object.values(stateAfterImplErr.executions).find((e) => e.taskId === t1)!
    expect(createdExec.status).toBe('failed')
    expect(stateAfterImplErr.tasks[t1].status).toBe('failed')

    // Vaga e agente ficaram livres para a próxima tarefa
    const nextHandle = await service.start(t2, 'Agora funciona')
    expect(nextHandle.taskId).toBe(t2)
    runtimeControl.instances[0].options.onExit?.({ runId: nextHandle.runId, taskId: t2, code: 0, status: 'succeeded', finalMessage: 'ok' })
    await eventually(() => expect(service.activeRunCount()).toBe(0))

    // 3b. Exceção durante execution.starting em proposePlan (runPlanning)
    let failPlanStarting = true
    const spyPlan = vi.spyOn(bus, 'publish').mockImplementation(async (event) => {
      if (failPlanStarting && event.type === 'execution.starting') {
        failPlanStarting = false
        throw new Error('Erro simulado no starting do plano')
      }
      return origPublish(event)
    })
    await expect(service.proposePlan('Planejar algo')).rejects.toThrow('Erro simulado no starting do plano')
    spyPlan.mockRestore()

    expect(service.activeRunCount()).toBe(0)
    const stateAfterPlanErr = projectEvents(await bus.list(projectId))
    const planExec = Object.values(stateAfterPlanErr.executions).find((e) => e.kind === 'planning')!
    expect(planExec.status).toBe('failed')

    // Novo proposePlan não fica bloqueado
    await expect(service.proposePlan('Planejar novamente')).resolves.toMatchObject({ status: 'running' })
    await service.shutdown()
  })

  it('item 6: resume() de tarefa parada exige isolation git_worktree (rejeita workspace shared existente em PT-BR)', async () => {
    const sharedDir = mkdtempSync(join(tmpdir(), 'mirante-g3-2-shared-'))
    tempDirs.push(sharedDir)
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, sharedDir)
    await selectCodexPersonalProfile(bus)
    const ana = (await createAgent(bus, { name: 'Ana Shared', role: 'developer', mission: 'Codar.' })).agentId
    const tShared = (await createTask(bus, { title: 'Pasta sem git', objective: 'Rejeitar resume sem worktree', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId

    const service = registerOrchestrationService(bus, sharedDir)
    runtimeControl.providerThreadIdOnCancel = 'thread-shared-1'
    const run = await service.start(tShared, 'Executar em pasta shared')
    await service.cancel(run.runId)
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tShared].status).toBe('failed'))

    await expect(service.resume(tShared)).rejects.toThrow(/worktree/i)
    expect(runtimeControl.instances[0].starts).toHaveLength(1)
    await service.shutdown()
  })

  it('item 7: cancel() concorrente durante onExit já em finalização não grava pedido tardio nem vaza estado', async () => {
    const { bus, workspace } = await setupAutonomousProject({ git: true })
    const ana = (await createAgent(bus, { name: 'Ana Corrida', role: 'developer', mission: 'Codar.' })).agentId
    const tRace = (await createTask(bus, { title: 'Corrida no onExit', objective: 'Cancelar durante finalização', acceptanceCriteria: ['ok'], assigneeId: ana })).taskId
    const service = registerOrchestrationService(bus, workspace)
    const run = await service.start(tRace, 'Executar')

    let cancelledDuringTaskFailed = false
    const origPublish = bus.publish.bind(bus)
    vi.spyOn(bus, 'publish').mockImplementation(async (event) => {
      const result = await origPublish(event)
      if (!cancelledDuringTaskFailed && event.type === 'execution.failed' && (event.payload as { executionId?: string }).executionId === run.runId) {
        cancelledDuringTaskFailed = true
        await service.cancel(run.runId)
      }
      return result
    })

    runtimeControl.instances[0].options.onExit?.({ runId: run.runId, taskId: tRace, code: 1, status: 'failed', finishedAt: '2026-12-15T10:10:00.000Z' })
    await eventually(async () => expect(projectEvents(await bus.list(projectId)).tasks[tRace].status).toBe('failed'))

    expect(cancelledDuringTaskFailed).toBe(true)
    const events = await bus.list(projectId)
    expect(events.filter((e) => e.type === 'execution.stop.requested')).toHaveLength(0)
    expect(projectEvents(events).executions[run.runId].status).toBe('failed')
    expect(service.activeRunCount()).toBe(0)
    await service.shutdown()
  })
})
