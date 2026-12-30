import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

// Os Git e gh falsos são scripts `#!/bin/sh`, que o Windows não executa.
const posixFakeTools = process.platform !== 'win32'
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

// O app também procura nas pastas do Homebrew e afins. Aqui só vale o Git de mentira, senão o teste acharia o de quem o roda.
vi.mock('../../src/main/executables', async (original) => ({ ...await original<object>(), readdUserPath: () => process.env.PATH ?? '' }))

const starts: Array<{ cwd: string; mode: string }> = []
vi.mock('../../src/runtimes/codex/runtime', async (original) => ({
  ...await original<object>(),
  CodexCliAdapter: class {
    readonly provider = 'codex-cli'
    isAvailable() { return true }
    async checkAvailability() { return { available: true } }
    async start(spec: { runId: string; taskId: string; cwd: string; mode: string }) {
      starts.push(spec)
      return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli', status: 'running', startedAt: '2026-01-01T00:00:00.000Z', pid: 123 }
    }
    async cancel() {}
    async shutdown() {}
  }
}))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createAgent, createConnection, createTask, getWorktreeSettings, saveWorktreeInclude, selectCodexPersonalProfile } from '../../src/main/command-service'
import { requireGit, runGit } from '../../src/main/git-check'
import { inspectIntegrationTarget, prepareWriterWorkspace } from '../../src/main/git-workspace'
import { createGitHub } from '../../src/main/github'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { configurePolicy } from '../../src/main/policy-service'
import { inspectProjectFolder, validateProjectFolder } from '../../src/main/project-service'
import { registerTerminalService, worktreeId } from '../../src/main/terminal/terminal-service'
import { TERMINAL_CHANNELS } from '../../src/main/terminal/terminal-ipc'
import { createWorkspaceCleanup } from '../../src/main/workspace-cleanup'
import { cleanupWriterWorkspaces } from '../../src/main/worktree-cleanup'
import { GIT_MISSING_REASON, isGitMissingError } from '../../src/shared/git-missing'

const projectId = 'project-calculator'
const realGit = (process.platform === 'win32'
  ? execFileSync('where', ['git'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0]
  : execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim())
let root: string, repo: string, log: string
const cleanups: Array<() => Promise<unknown>> = []

/** Anota cada chamada. Sem Git, falha como o atalho da Apple; com Git, repassa ao verdadeiro. */
const putGit = (works: boolean) => writeFileSync(join(root, 'bin', 'git'), `#!/bin/sh\necho "$*" >> "${log}"\n${works ? `exec "${realGit}" "$@"` : 'exit 1'}\n`, { mode: 0o755 })
const allCalls = () => { try { return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
/** `--version` é a própria checagem; no Mac com o atalho da Apple nem ela roda (git-check.test.ts). */
const calls = () => allCalls().filter((line) => line !== '--version')

beforeEach(() => {
  starts.length = 0
  root = realpathSync(mkdtempSync(join(tmpdir(), 'mirante-sem-git-app-')))
  repo = join(root, 'projeto')
  log = join(root, 'chamadas.log')
  mkdirSync(join(root, 'bin')); mkdirSync(repo)
  const git = (...args: string[]) => execFileSync(realGit, ['-C', repo, '-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', ...args])
  git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'base')
  putGit(false)
  vi.stubEnv('PATH', join(root, 'bin'))
})
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function terminal() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const spawned: string[] = []
  registerTerminalService({
    bus: new EventBus(new MemoryEventRepository()), projectId: 'p1', workspace: async () => repo,
    spawn: (options) => { spawned.push(options.cwd); return { pid: 999_999, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} } as never },
    ipc: { handle: (channel: string, handler: (event: never, ...args: unknown[]) => unknown) => { handlers.set(channel, handler as never) } }
  })
  const invoke = (channel: string, ...args: unknown[]) => Promise.resolve(handlers.get(channel)!({ sender: { id: 1, send() {} } }, ...args))
  return { spawned, invoke }
}

async function squad(implementation: 'allow' | 'ask') {
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus, { squad: 'example' })
  await recordWorkspaceSelection(bus, repo)
  await selectCodexPersonalProfile(bus)
  const { agentId } = await createAgent(bus, { name: 'Dev do teste', role: 'developer', mission: 'Implementar.' })
  await createConnection(bus, { sourceId: 'maestro', targetId: agentId, kind: 'delegates' })
  await configurePolicy(bus, { implementation })
  const service = registerOrchestrationService(bus, repo, undefined, projectId)
  cleanups.push(() => service.shutdown())
  return { bus, service, agentId, tasks: async () => Object.values(projectEvents(await bus.list(projectId)).tasks) }
}

// No Windows o Git falso em `bin/git` não é um executável: o sistema só abre `.exe`, `.cmd` e afins.
describe.skipIf(!posixFakeTools)('computador sem Git: nada no app roda o Git', () => {
  it('o Terminal abre na pasta do projeto', async () => {
    const { invoke, spawned } = terminal()
    for (let i = 0; i < 3; i++) expect(await invoke(TERMINAL_CHANNELS.worktrees)).toEqual([{ id: worktreeId(repo), path: repo, sessionId: null }])
    expect(await invoke(TERMINAL_CHANNELS.open, { worktreeId: worktreeId(repo) })).toHaveProperty('sessionId')
    expect(spawned).toEqual([repo])
    expect(calls()).toEqual([])
  })

  it.each(['allow', 'ask'] as const)('pedido rápido (implementação: %s) mostra a orientação e não deixa tarefa parada', async (rule) => {
    const { service, tasks } = await squad(rule)
    const before = (await tasks()).length
    await expect(service.startQuick({ body: 'Trocar a cor do botão' })).rejects.toThrow(GIT_MISSING_REASON)
    expect((await tasks()).length).toBe(before)
    expect(starts).toEqual([])
    expect(calls()).toEqual([])
  })

  it('iniciar uma tarefa, sozinha ou em lote, mostra a orientação e não mexe na pasta', async () => {
    const { bus, service, agentId, tasks } = await squad('ask')
    const { taskId } = await createTask(bus, { projectId, title: 'Tarefa', objective: 'Fazer algo', acceptanceCriteria: ['Pronto'], assigneeId: agentId } as Parameters<typeof createTask>[1])
    await expect(service.start(taskId, 'Faça')).rejects.toThrow(GIT_MISSING_REASON)
    await expect(service.startBatch([{ taskId, prompt: 'Faça' }])).rejects.toThrow(GIT_MISSING_REASON)
    expect((await tasks()).find((task) => task.id === taskId)?.status).toBe('queued')
    expect(starts).toEqual([])
    expect(calls()).toEqual([])
    // O Git chega com o app aberto: a mesma tarefa começa, na cópia separada.
    putGit(true)
    await service.start(taskId, 'Faça')
    expect(starts).toHaveLength(1)
    expect(starts[0].cwd).not.toBe(repo)
  })

  it('Configurações, limpeza de pastas, entrega, abrir pasta e GitHub', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, repo)
    const area = { path: repo, basePath: repo, isolation: 'git_worktree', isolationBaseSha: 'a'.repeat(40) }
    await bus.publish({ id: 'exec-1', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'exec-1', occurredAt: '2026-01-01T00:00:00.000Z', payload: { execution: { id: 'exec-1', projectId, taskId: 't', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'queued', attempt: 1, workspacePath: area.path, baseWorkspacePath: area.basePath, isolation: 'git_worktree' } } })
    const cleanup = createWorkspaceCleanup(bus)
    expect(await getWorktreeSettings(bus, projectId, cleanup)).toMatchObject({ hasGit: false, removableCount: 0 })
    await expect(saveWorktreeInclude(bus, ['.env'], projectId)).rejects.toThrow(GIT_MISSING_REASON)
    await cleanupWriterWorkspaces(bus, projectId)
    await expect(inspectIntegrationTarget(repo, 'a'.repeat(40))).rejects.toThrow(GIT_MISSING_REASON)
    await expect(prepareWriterWorkspace(repo, 'x')).rejects.toThrow(GIT_MISSING_REASON)
    await expect(validateProjectFolder(repo)).rejects.toThrow(GIT_MISSING_REASON)
    expect(await inspectProjectFolder(repo)).toMatchObject({ gitMissing: true })
    const gh = join(root, 'bin', 'gh')
    writeFileSync(gh, `#!/bin/sh\necho "gh $*" >> "${log}"\n`, { mode: 0o755 })
    const github = createGitHub(gh)
    for (const attempt of [() => github.repository(repo), () => github.auth(repo), () => github.status(repo, 'dono-ficticio/app', 1)]) expect(isGitMissingError(await attempt().catch((error: unknown) => error))).toBe(true)
    expect(calls()).toEqual([])
  })
})

describe('Git no computador', () => {
  it.skipIf(!posixFakeTools)('o "não" nunca fica guardado e o "sim" é conferido uma vez só', async () => {
    await expect(requireGit()).rejects.toThrow(GIT_MISSING_REASON)
    putGit(true)
    const checks = allCalls().length
    await Promise.all(Array.from({ length: 5 }, () => runGit(['-C', repo, 'rev-parse', 'HEAD'])))
    for (let i = 0; i < 5; i++) await runGit(['-C', repo, 'rev-parse', 'HEAD'])
    expect(calls()).toHaveLength(10)
    expect(allCalls().slice(checks).filter((line) => line === '--version')).toHaveLength(1)
  })

  it.skipIf(!posixFakeTools)('Git que some do computador volta a ser "não"', async () => {
    putGit(true)
    await requireGit()
    rmSync(join(root, 'bin', 'git'))
    await expect(requireGit()).rejects.toThrow(GIT_MISSING_REASON)
  })

  it.skipIf(!posixFakeTools)('com Git, o Terminal lista também as pastas de trabalho', async () => {
    putGit(true)
    const extra = join(root, 'extra')
    execFileSync(realGit, ['-C', repo, 'worktree', 'add', '-q', '--detach', extra])
    expect((await terminal().invoke(TERMINAL_CHANNELS.worktrees) as Array<{ path: string }>).map((item) => item.path)).toEqual([repo, extra])
  })

  it('nenhum arquivo do Main chama o Git por fora da checagem', () => {
    const files = (readdirSync('src/main', { recursive: true }) as string[]).filter((file) => file.endsWith('.ts'))
    const direct = files.flatMap((file) => readFileSync(join('src/main', file), 'utf8').split('\n')
      .filter((line) => /\b(?:runFile|execFile|execFileSync|spawn|spawnSync|spawnProcess|exec|execSync|run)\(\s*(?:cwd,\s*)?['"`]git\b/.test(line)).map((line) => `${file}: ${line.trim()}`))
    // github.ts passa por `run`, que confere antes; o download confere em `startClone` (git-check.test.ts).
    expect(direct.filter((line) => !/^(?:git-check|github|project-clone)\.ts:/.test(line))).toEqual([])
    expect(direct.filter((line) => line.startsWith('github.ts')).length).toBe(2)
    expect(direct.filter((line) => line.startsWith('project-clone.ts')).length).toBe(1)
  })
})
