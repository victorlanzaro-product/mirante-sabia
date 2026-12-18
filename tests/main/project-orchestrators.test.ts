import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

type FakeSpec = { runId: string; taskId: string; cwd: string }
const adapters: Array<{ options: { onExit?: (exit: unknown) => void }; starts: FakeSpec[] }> = []

vi.mock('../../src/runtimes/codex/runtime', () => ({
  CodexCliAdapter: class FakeCodexAdapter {
    readonly provider = 'codex-cli'
    readonly starts: FakeSpec[] = []
    constructor(readonly options: { onExit?: (exit: unknown) => void }) { adapters.push(this) }
    isAvailable() { return true }
    async checkAvailability() { return { available: true } }
    async start(spec: FakeSpec) {
      this.starts.push(spec)
      return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli' as const, status: 'running' as const, startedAt: '2026-12-16T10:00:00.000Z', pid: 1 }
    }
    async cancel() {}
    async shutdown() {}
  }
}))

import { ipcMain } from 'electron'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { createProject, createTask, seedDefaultSquad, selectCodexPersonalProfile } from '../../src/main/command-service'
import { activateProject, resetActiveProjectForTests } from '../../src/main/active-project'
import { createProjectOrchestrators, registerOrchestrationIpc } from '../../src/main/orchestration-service'

// Projetos fictícios para teste, em pastas temporárias sem Git.
let root: string
beforeEach(async () => { root = await realpath(await mkdtemp(join(tmpdir(), 'mirante-paralelo-'))) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
async function projectWithTask(bus: EventBus, name: string) {
  const workspacePath = join(root, name)
  await mkdir(workspacePath)
  const { projectId } = await createProject(bus, { name, workspacePath }, { squad: 'example' })
  await seedDefaultSquad(bus, projectId, '2026-12-16T10:00:00.000Z', 'example')
  await selectCodexPersonalProfile(bus, projectId)
  const { taskId } = await createTask(bus, { projectId, title: `Tarefa ${name}`, objective: 'Objetivo fictício', acceptanceCriteria: ['ok'] })
  return { projectId, taskId }
}

afterEach(() => { resetActiveProjectForTests(); adapters.length = 0 })

describe('Projetos em paralelo · um orquestrador por projeto', () => {
  it('execução do projeto A segue e termina enquanto o foco está no projeto B', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    const a = await projectWithTask(bus, 'alfa')
    const b = await projectWithTask(bus, 'beta')
    const pool = createProjectOrchestrators(bus, '/fallback')

    await activateProject(a.projectId)
    const runA = await pool.focused().start(a.taskId, 'trabalhe em A')
    expect(adapters[0].starts[0].cwd).toBe(join(root, 'alfa'))

    await activateProject(b.projectId)
    expect(pool.focused()).toBe(pool.forProject(b.projectId))
    const runB = await pool.focused().start(b.taskId, 'trabalhe em B')
    expect(pool.activeRunCount()).toBe(2)
    expect(pool.forProject(a.projectId).activeRunCount()).toBe(1)

    adapters[0].options.onExit?.({ runId: runA.executionId, taskId: a.taskId, code: 0, status: 'succeeded', finalMessage: 'Feito em A.' })
    await vi.waitFor(async () => {
      expect(projectEvents(await bus.list(a.projectId)).executions[runA.executionId].status).toBe('succeeded')
    })
    expect(projectEvents(await bus.list(b.projectId)).executions[runB.executionId].status).toBe('running')
    expect((await bus.list(b.projectId)).some((event) => (event.payload as { executionId?: string }).executionId === runA.executionId)).toBe(false)
    await pool.shutdown()
  })

  it('o IPC fala com o orquestrador do projeto em foco no momento da chamada', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    const a = await projectWithTask(bus, 'alfa')
    const b = await projectWithTask(bus, 'beta')
    const pool = createProjectOrchestrators(bus, '/fallback')
    const handle = vi.mocked(ipcMain.handle)
    handle.mockClear()
    registerOrchestrationIpc(() => pool.focused())
    const current = handle.mock.calls.find(([channel]) => channel === 'mirante:workspace:current')![1] as () => Promise<string>

    await activateProject(a.projectId)
    expect(await current()).toBe(join(root, 'alfa'))
    await activateProject(b.projectId)
    expect(await current()).toBe(join(root, 'beta'))
    await pool.shutdown()
  })

  it('depois do shutdown o pool não cria orquestrador novo', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    const pool = createProjectOrchestrators(bus, '/fallback')
    pool.forProject('projeto-ficticio')
    await pool.shutdown()
    expect(() => pool.forProject('outro-ficticio')).toThrow('encerrado')
  })
})
