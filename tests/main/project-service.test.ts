import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() }, BrowserWindow: { getAllWindows: () => [] } }))

import { ipcMain } from 'electron'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../src/shared/domain'
import { bootstrapProject, registerCommandService } from '../../src/main/command-service'
import { forwardProjectEvents } from '../../src/main/event-service'
import { projectScope } from '../../src/main/project-context'
import { activateProject, getActiveProjectId, ipcProjectId, knownProjectIds, loadProjectRegistry, resetActiveProjectForTests } from '../../src/main/active-project'
import { createProjectService, inspectProjectFolder, registerProjectIpc } from '../../src/main/project-service'

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, stdio: 'pipe' })
async function repo(root: string, name: string, commit = true) {
  const path = join(root, name)
  await mkdir(path)
  git(path, 'init', '-q')
  if (commit) { await writeFile(join(path, 'README.md'), 'fixture fictícia'); git(path, 'add', '.'); git(path, 'commit', '-qm', 'init') }
  return path
}

let root: string
let bus: EventBus
let events: DomainEvent[]
let picked: Array<string | null>
let running: Record<string, number>
const setup = () => createProjectService({ bus, pickFolder: async () => picked.shift() ?? null, runningIn: (id) => running[id] ?? 0 })
const created = () => events.filter((event) => event.type === 'project.created')

beforeEach(async () => {
  resetActiveProjectForTests()
  root = await realpath(await mkdtemp(join(tmpdir(), 'mirante-gpaui-')))
  bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus, { squad: 'example' })
  events = []
  bus.subscribe((event) => { events.push(event) })
  picked = []
  running = {}
})
afterEach(async () => { resetActiveProjectForTests(); await rm(root, { recursive: true, force: true }) })

describe('GP-a-UI · seletor nativo e validação Git no Main', () => {
  it('cancelar devolve null e não muda o ativo nem emite evento', async () => {
    picked = [null]
    await expect(setup().choose()).resolves.toBeNull()
    expect(getActiveProjectId()).toBe(LEGACY_PROJECT_ID)
    expect(events).toEqual([])
  })

  it.each([
    ['pasta sem Git', async () => { const p = join(root, 'plain'); await mkdir(p); return p }, 'não é um repositório Git'],
    ['subpasta do repositório', async () => { const p = join(await repo(root, 'r'), 'sub'); await mkdir(p); return p }, 'escolha a raiz do repositório Git'],
    ['repositório sem commits', async () => repo(root, 'vazio', false), 'repositório Git sem commits'],
    ['pasta inexistente', async () => join(root, 'nao-existe'), 'pasta não existe'],
    ['arquivo', async () => { const p = join(root, 'f.txt'); await writeFile(p, 'x'); return p }, 'não é uma pasta'],
    ['caminho relativo', async () => 'relativo/pasta', 'caminho inválido']
  ])('%s: project path rejected, sem project.created, ativo intacto, sem git init', async (_label, make, reason) => {
    const folder = await make()
    picked = [folder]
    await expect(setup().choose()).rejects.toThrow(`project path rejected: ${reason}`)
    expect(created()).toEqual([])
    expect(getActiveProjectId()).toBe(LEGACY_PROJECT_ID)
    if (_label === 'pasta sem Git') expect(existsSync(join(folder, '.git'))).toBe(false)
  })

  it('pasta válida cria e ativa; reabrir o mesmo caminho real (via symlink) retoma o mesmo projeto', async () => {
    const path = await repo(root, 'app')
    await symlink(path, join(root, 'atalho'))
    const service = setup()
    picked = [path]
    const first = await service.choose()
    expect(first).toMatchObject({ name: 'app', workspacePath: path })
    expect(getActiveProjectId()).toBe(first!.id)
    picked = [join(root, 'atalho')]
    const again = await service.choose()
    expect(again!.id).toBe(first!.id)
    expect(created()).toHaveLength(1)
    expect(knownProjectIds()).toEqual([first!.id])
  })

  it('duas chamadas concorrentes para a mesma pasta real geram um único projeto', async () => {
    const path = await repo(root, 'app')
    const service = setup()
    const [a, b] = await Promise.all([service.openFolder(path), service.openFolder(`${path}/`)])
    expect(a.id).toBe(b.id)
    expect(created()).toHaveLength(1)
  })

  it('trocar de projeto nunca é bloqueado, mesmo com execução em andamento no projeto de origem', async () => {
    const service = setup()
    const app = await service.openFolder(await repo(root, 'app'))
    running = { [app.id]: 2 }
    picked = [await repo(root, 'outro')]
    const outro = await service.choose()
    expect(getActiveProjectId()).toBe(outro!.id)
    await service.resume(app.id)
    expect(getActiveProjectId()).toBe(app.id)
  })
})

describe('GP-a-UI · recentes e retomada', () => {
  it('resume só aceita recente conhecido; volta ao legado sem pasta; list traz ativo e recentes com legado', async () => {
    const service = setup()
    const app = await service.openFolder(await repo(root, 'app'))
    await expect(service.resume('projeto-arbitrario')).rejects.toThrow('project rejected: projeto recente desconhecido')
    await expect(service.resume(42 as unknown as string)).rejects.toThrow('project rejected')
    expect(getActiveProjectId()).toBe(app.id)
    const listed = await service.list()
    expect(listed.active.id).toBe(app.id)
    expect(listed.recent.map((project) => project.id)).toEqual([app.id, LEGACY_PROJECT_ID])
    await expect(service.resume(LEGACY_PROJECT_ID)).resolves.toMatchObject({ id: LEGACY_PROJECT_ID })
    expect(getActiveProjectId()).toBe(LEGACY_PROJECT_ID)
    await expect(service.resume(app.id)).resolves.toMatchObject({ id: app.id })
    expect(getActiveProjectId()).toBe(app.id)
    expect(created()).toHaveLength(1)
  })

  it('resume revalida a pasta: repositório apagado é recusado e o ativo não muda', async () => {
    const service = setup()
    const path = await repo(root, 'app')
    const app = await service.openFolder(path)
    await service.resume(LEGACY_PROJECT_ID)
    await rm(path, { recursive: true, force: true })
    await expect(service.resume(app.id)).rejects.toThrow('project path rejected: pasta não existe')
    expect(getActiveProjectId()).toBe(LEGACY_PROJECT_ID)
  })

  it('ativo e recentes persistem em disco; arquivo corrompido ou id desconhecido voltam ao legado', async () => {
    const file = join(root, 'state', 'projects.json')
    await loadProjectRegistry(file)
    const app = await setup().openFolder(await repo(root, 'app'))
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ activeId: app.id, recent: [app.id] })
    resetActiveProjectForTests()
    await expect(loadProjectRegistry(file)).resolves.toEqual({ activeId: app.id, recent: [app.id] })
    await writeFile(file, '{corrompido')
    await expect(loadProjectRegistry(file)).resolves.toEqual({ activeId: LEGACY_PROJECT_ID, recent: [] })
    await writeFile(file, JSON.stringify({ activeId: 'fantasma', recent: [] }))
    await expect(loadProjectRegistry(file)).resolves.toMatchObject({ activeId: LEGACY_PROJECT_ID })
  })

  it('falha ao gravar recentes preserva o ativo', async () => {
    const file = join(root, 'arquivo')
    await writeFile(file, 'fixture')
    await loadProjectRegistry(join(file, 'projects.json'))
    await expect(activateProject('novo')).rejects.toThrow()
    expect(getActiveProjectId()).toBe(LEGACY_PROJECT_ID)
  })

  it('IPC expõe só list/choose/resume/close/inspect, sem caminho cru', async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    registerProjectIpc({ handle: (channel, listener) => { handlers.set(channel, listener as never) } }, setup())
    expect([...handlers.keys()]).toEqual(['mirante:projects:list', 'mirante:projects:choose', 'mirante:projects:resume', 'mirante:projects:close', 'mirante:projects:inspect'])
    picked = [null]
    await expect(handlers.get('mirante:projects:choose')!({}, '/caminho/injetado')).rejects.toThrow('project path rejected')
    await expect(handlers.get('mirante:projects:inspect')!({}, '/caminho/injetado')).rejects.toThrow('project path rejected')
    expect(getActiveProjectId()).toBe(LEGACY_PROJECT_ID)
    expect(created()).toEqual([])
  })

  it('inspectProjectFolder lê branch, alterações locais, sugestão de teste e nunca roda git init em pasta sem Git', async () => {
    const gitDir = await repo(root, 'com-git')
    await writeFile(join(gitDir, 'package.json'), JSON.stringify({ name: 'ficticio', scripts: { test: 'vitest run' } }))
    const dirty = await inspectProjectFolder(gitDir)
    expect(dirty).toMatchObject({
      workspacePath: gitDir,
      hasGit: true,
      branch: 'main',
      localChangesCount: 1,
      suggestedVerificationCommand: 'npm test'
    })

    // Índice corrompido: não dá para afirmar que não há alterações.
    const broken = await repo(root, 'indice-corrompido')
    await writeFile(join(broken, '.git', 'index'), 'invalido')
    const unknown = await inspectProjectFolder(broken)
    expect(unknown.hasGit).toBe(true)
    expect(unknown.localChangesCount).toBeUndefined()

    const plainDir = join(root, 'sem-git-inspecao')
    await mkdir(plainDir)
    const nonGit = await inspectProjectFolder(plainDir)
    expect(nonGit).toMatchObject({ workspacePath: plainDir, hasGit: false })
    expect(nonGit.localChangesCount).toBeUndefined()
    expect(existsSync(join(plainDir, '.git'))).toBe(false)

    const service = setup()
    await service.openFolder(gitDir)
    expect(await service.inspect()).toMatchObject({ workspacePath: gitDir, hasGit: true, branch: 'main', suggestedVerificationCommand: 'npm test' })
  })
})

describe('GP-a-UI · escopo ativo em todos os serviços', () => {
  it('projectId do renderer diferente do ativo é recusado sem evento; ausente usa o ativo', async () => {
    const app = await setup().openFolder(await repo(root, 'app'))
    events = []
    vi.mocked(ipcMain.handle).mockClear()
    registerCommandService(bus)
    const handler = (channel: string) => vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)![1] as (...args: unknown[]) => Promise<unknown>
    await expect(handler('mirante:commands:configure-project')({}, { name: 'X', goal: 'Y', projectId: LEGACY_PROJECT_ID })).rejects.toThrow('project rejected')
    await expect(handler('mirante:commands:export-audit')({}, 'outro')).rejects.toThrow('project rejected')
    await expect(handler('mirante:commands:configure-policy')({}, {}, undefined, 'outro')).rejects.toThrow('project rejected')
    expect(events).toEqual([])
    await handler('mirante:commands:configure-project')({}, { name: 'Novo nome', goal: 'Meta fictícia' })
    expect(events.map((event) => event.projectId)).toEqual([app.id])
  })

  it('projectScope sem id e o encaminhamento de eventos seguem o projeto ativo', async () => {
    const sent: DomainEvent[] = []
    forwardProjectEvents(bus, getActiveProjectId, (event) => sent.push(event))
    const base = { type: 'message.sent' as const, actorId: 'op', correlationId: 'c', occurredAt: '2026-12-13T00:00:00.000Z', payload: {} }
    await bus.publish({ ...base, id: 'e1', projectId: LEGACY_PROJECT_ID })
    await activateProject('project-b')
    expect(projectScope(bus).projectId).toBe('project-b')
    expect(ipcProjectId(undefined)).toBe('project-b')
    await bus.publish({ ...base, id: 'e2', projectId: LEGACY_PROJECT_ID })
    await bus.publish({ ...base, id: 'e3', projectId: 'project-b' })
    expect(sent.map((event) => event.id)).toEqual(['e1', 'e3'])
  })
})

describe('Projetos em paralelo · faixa de projetos', () => {
  it('ordem estável: trocar de foco não reordena, projeto novo entra no fim e o inicial fica por último', async () => {
    const service = setup()
    const a = await service.openFolder(await repo(root, 'a'))
    const b = await service.openFolder(await repo(root, 'b'))
    await service.resume(a.id)
    await service.resume(LEGACY_PROJECT_ID)
    const c = await service.openFolder(await repo(root, 'c'))
    expect(knownProjectIds()).toEqual([a.id, b.id, c.id])
    expect((await service.list()).open.map((item) => item.project.id)).toEqual([a.id, b.id, c.id, LEGACY_PROJECT_ID])
  })

  it('list traz o resumo de cada projeto, inclusive dos que estão fora de foco', async () => {
    const service = setup()
    const a = await service.openFolder(await repo(root, 'a'))
    await service.openFolder(await repo(root, 'b'))
    const listed = await service.list()
    const summary = listed.open.find((item) => item.project.id === a.id)!
    expect(summary).toMatchObject({ working: 0, needsYou: 0 })
    expect(listed.recent).toEqual(listed.open.map((item) => item.project))
  })

  it('close tira da faixa sem apagar histórico; fechar o projeto em foco leva ao próximo aberto', async () => {
    const service = setup()
    const a = await service.openFolder(await repo(root, 'a'))
    const b = await service.openFolder(await repo(root, 'b'))
    await service.close(b.id)
    expect(knownProjectIds()).toEqual([a.id])
    expect(getActiveProjectId()).toBe(a.id)
    expect(events.filter((event) => event.projectId === b.id).length).toBeGreaterThan(0)
    const reopened = await service.openFolder(b.workspacePath!)
    expect(reopened.id).toBe(b.id)
    expect(created()).toHaveLength(2)
  })

  it('close recusa o projeto inicial, projeto desconhecido e projeto com execução em andamento', async () => {
    const service = setup()
    const a = await service.openFolder(await repo(root, 'a'))
    await expect(service.close(LEGACY_PROJECT_ID)).rejects.toThrow('o projeto inicial não sai da lista')
    await expect(service.close('fantasma')).rejects.toThrow('projeto recente desconhecido')
    running = { [a.id]: 1 }
    await expect(service.close(a.id)).rejects.toThrow('há execuções em andamento neste projeto')
    expect(knownProjectIds()).toEqual([a.id])
  })
})
