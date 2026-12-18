import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() }, BrowserWindow: { getAllWindows: () => [] } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject } from '../../src/main/command-service'
import { getActiveProjectId, loadProjectRegistry, resetActiveProjectForTests } from '../../src/main/active-project'
import { createProjectService, ensureDefaultSquad } from '../../src/main/project-service'

const OLD = 'projeto-antigo-ficticio'
let root: string
let bus: EventBus
let folder: string

const publish = (type: string, payload: Record<string, unknown>, projectId = OLD) =>
  bus.publish({ id: `${type}-${Math.random()}`, type: type as never, projectId, actorId: 'human', correlationId: `project:${projectId}`, occurredAt: '2026-12-01T10:00:00.000Z', payload })
const agentsOf = async (projectId = OLD) => Object.values(projectEvents(await bus.list(projectId)).agents).filter((agent) => agent.projectId === projectId)
const countEvents = async (type: string) => (await bus.list(OLD)).filter((event) => event.type === type).length

beforeEach(async () => {
  resetActiveProjectForTests()
  root = await realpath(await mkdtemp(join(tmpdir(), 'mirante-squad-')))
  folder = join(root, 'repo')
  await mkdir(folder)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd: folder, stdio: 'pipe' })
  git('init', '-q'); await writeFile(join(folder, 'a.txt'), 'x'); git('add', '.'); git('commit', '-qm', 'init')
  bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus)
  await publish('project.created', { project: { id: OLD, name: 'Antigo', goal: 'g', status: 'active', createdAt: '2026-12-01T10:00:00.000Z', workspacePath: folder } })
})
afterEach(async () => { resetActiveProjectForTests(); await rm(root, { recursive: true, force: true }) })

describe('squad padrão para projeto sem agentes', () => {
  it('cria Mirante, Dev, Reviewer e Você, com especialistas e conexões', async () => {
    expect(await agentsOf()).toHaveLength(0)
    await ensureDefaultSquad(bus, OLD)
    const state = projectEvents(await bus.list(OLD))
    expect((await agentsOf()).map((agent) => agent.id).sort()).toEqual(['dev', 'human', 'maestro', 'reviewer'])
    expect(Object.values(state.specialists).filter((item) => item.projectId === OLD)).toHaveLength(2)
    expect(Object.values(state.connections).filter((item) => item.projectId === OLD)).toHaveLength(3)
  })

  it('é idempotente: a segunda chamada não publica nada', async () => {
    await ensureDefaultSquad(bus, OLD)
    const before = (await bus.list(OLD)).length
    await ensureDefaultSquad(bus, OLD)
    expect((await bus.list(OLD)).length).toBe(before)
  })

  it('chamadas simultâneas criam um único squad', async () => {
    await Promise.all(Array.from({ length: 8 }, () => ensureDefaultSquad(bus, OLD)))
    expect(await agentsOf()).toHaveLength(4)
    expect(await countEvents('agent.created')).toBe(4)
  })

  it('nunca mexe em projeto que já tem algum agente', async () => {
    await publish('agent.created', { agent: { id: 'solo', projectId: OLD, name: 'Solo', role: 'developer', runtime: 'codex-cli', status: 'idle' } })
    const before = (await bus.list(OLD)).length
    await ensureDefaultSquad(bus, OLD)
    expect((await bus.list(OLD)).length).toBe(before)
    expect((await agentsOf()).map((agent) => agent.id)).toEqual(['solo'])
  })

  it('não cria squad para projeto inexistente', async () => {
    await ensureDefaultSquad(bus, 'nao-existe')
    expect(await bus.list('nao-existe')).toEqual([])
  })

  it('retomar um projeto recente sem agentes cria o squad; retomadas simultâneas não duplicam', async () => {
    const path = join(root, 'projects.json')
    await writeFile(path, JSON.stringify({ activeId: OLD, recent: [OLD] }))
    await loadProjectRegistry(path)
    const service = createProjectService({ bus, pickFolder: async () => null })
    await Promise.all([service.resume(OLD), service.resume(OLD), ensureDefaultSquad(bus, getActiveProjectId())])
    expect(await agentsOf()).toHaveLength(4)
    expect(await countEvents('agent.created')).toBe(4)
  })

  it('abrir de novo a pasta de um projeto antigo sem agentes também completa o squad', async () => {
    const path = join(root, 'projects.json')
    await writeFile(path, JSON.stringify({ activeId: 'legacy', recent: [OLD] }))
    await loadProjectRegistry(path)
    await createProjectService({ bus, pickFolder: async () => null }).openFolder(folder)
    expect(await agentsOf()).toHaveLength(4)
  })
})
