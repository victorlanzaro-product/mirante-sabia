import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { bootstrapProject, configureProject } from '../../src/main/command-service'
import { configureWorktreeRoot, LEGACY_WORKTREE_ROOT, prepareWriterWorkspace, removeWriterWorkspace, repositoryFolder, worktreeRootPath } from '../../src/main/git-workspace'
import { createWorkspaceCleanup } from '../../src/main/workspace-cleanup'
import type { DomainEvent, Execution } from '../../src/shared/domain'

vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

const projectId = 'project-calculator'
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Ficticio', '-c', 'user.email=fixture@example.invalid', ...args], { encoding: 'utf8' }).trim()
let base: string
let repo: string
let baseSha: string
let bus: EventBus
let liveSessions: Set<string>
let seq = 0

beforeEach(async () => {
  seq = 0
  base = mkdtempSync(join(tmpdir(), 'mirante-work-folder-test-'))
  repo = join(base, 'repo')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), 'fixture fictícia\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'base fictícia')
  baseSha = git(repo, 'rev-parse', 'HEAD')
  configureWorktreeRoot(join(base, 'managed'))
  liveSessions = new Set()
  bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus, { squad: 'example' })
  await configureProject(bus, { projectId, name: 'Projeto fictício', goal: 'Testar limpeza', autoCleanupWorktree: true })
})

afterEach(() => {
  configureWorktreeRoot(LEGACY_WORKTREE_ROOT)
  rmSync(base, { recursive: true, force: true })
})

const publish = async (type: DomainEvent['type'], payload: Record<string, unknown>) => bus.publish({
  id: `cleanup-event-${++seq}`, type, projectId, actorId: 'system', correlationId: 'fixture', occurredAt: '2026-12-19T10:00:00.000Z', payload
})

async function candidate(id: string, options: { integrated?: boolean; dirty?: boolean; manualCommit?: boolean; taskStatus?: string; executionStatus?: Execution['status']; worktree?: string } = {}) {
  const workspace = await prepareWriterWorkspace(repo, id)
  writeFileSync(join(workspace.path, 'entrega.txt'), 'mudança fictícia\n')
  git(workspace.path, 'add', 'entrega.txt')
  git(workspace.path, 'commit', '-qm', 'commit do app')
  const appSha = git(workspace.path, 'rev-parse', 'HEAD')
  if (options.manualCommit) {
    writeFileSync(join(workspace.path, 'manual.txt'), 'commit manual fictício\n')
    git(workspace.path, 'add', 'manual.txt')
    git(workspace.path, 'commit', '-qm', 'commit manual')
  }
  const taskId = `task-${id}`
  const at = '2026-12-19T10:00:00.000Z'
  await publish('task.created', { task: { id: taskId, projectId, title: `Entrega ${id}`, objective: 'Fixture fictícia', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev', status: options.taskStatus ?? 'completed', artifactIds: [], executionIds: [], createdAt: at, updatedAt: at } })
  const execution: Execution = { id, taskId, projectId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'queued', attempt: 1, workspacePath: options.worktree ?? workspace.path, baseWorkspacePath: repo, isolation: 'git_worktree', isolationBaseSha: baseSha, commitSha: appSha }
  await publish('execution.created', { execution })
  await publish('execution.starting', { executionId: id, taskId })
  await publish('execution.started', { executionId: id, taskId })
  if (options.executionStatus === 'failed') await publish('execution.failed', { executionId: id, taskId, reason: 'falha fictícia', finishedAt: at })
  else if (options.executionStatus === 'cancelled') await publish('execution.cancelled', { executionId: id, taskId, reason: 'parada fictícia', finishedAt: at })
  else await publish('execution.succeeded', { executionId: id, taskId, finishedAt: at })
  if (options.integrated) await publish('execution.integrated', { executionId: id, taskId, commitSha: appSha, integratedAt: at, targetBranch: 'main', targetHeadBefore: baseSha, targetHeadAfter: appSha })
  if (options.dirty) writeFileSync(join(workspace.path, 'rascunho.txt'), 'não salvo\n')
  return { ...workspace, taskId, appSha, executionId: id }
}

const cleanup = (overrides: Partial<Parameters<typeof createWorkspaceCleanup>[1]> = {}) => createWorkspaceCleanup(bus, {
  rootPath: worktreeRootPath,
  hasRunningTerminalSessionInFolder: (folder) => liveSessions.has(folder),
  trashWorkspace: async (workspace) => {
    const trash = join(base, 'lixeira-ficticia')
    mkdirSync(trash, { recursive: true })
    await rename(workspace.path, join(trash, workspace.path.split(/[\\/]/).at(-1)!))
  },
  ...overrides
})

describe('Pastas de trabalho · segurança da remoção', () => {
  it('só marca como segura a entrega integrada, limpa, no SHA registrado e sem terminal aberto', async () => {
    const safe = await candidate('safe', { integrated: true })
    const dirty = await candidate('dirty', { integrated: true, dirty: true })
    const unmerged = await candidate('unmerged')
    const manual = await candidate('manual', { integrated: true, manualCommit: true })
    const failed = await candidate('failed', { executionStatus: 'failed', taskStatus: 'failed' })
    liveSessions.add(safe.path)

    const rows = await cleanup().list({ projectId })
    expect(rows.find((item) => item.executionId === safe.executionId)).toMatchObject({ safe: false, blocked: 'Terminal aberto', reasons: [] })
    expect(rows.find((item) => item.executionId === dirty.executionId)).toMatchObject({ safe: false, unsavedCount: 1, reasons: ['Tem arquivos não salvos'] })
    expect(rows.find((item) => item.executionId === unmerged.executionId)).toMatchObject({ safe: false, reasons: ['Entrega ainda não mergeada'] })
    expect(rows.find((item) => item.executionId === manual.executionId)).toMatchObject({ safe: false, reasons: ['Tem commit feito à mão'] })
    expect(rows.find((item) => item.executionId === failed.executionId)?.reasons).toContain('Tarefa falhou ou foi parada')
    expect(rows.find((item) => item.executionId === safe.executionId)?.bytes).toBeGreaterThan(0)
    expect(await cleanup().sweep(projectId)).toBe(0)
    for (const item of [safe, dirty, unmerged, manual, failed]) expect(existsSync(item.path)).toBe(true)
  })

  it('não lista worktree fora da raiz, inclusive symlink de dentro para fora', async () => {
    configureWorktreeRoot(join(base, 'outro-app'))
    const outside = await prepareWriterWorkspace(repo, 'outside')
    configureWorktreeRoot(join(base, 'managed'))
    const linkDirectory = join(worktreeRootPath(), repositoryFolder(repo))
    const link = join(linkDirectory, 'link-fora')
    mkdirSync(worktreeRootPath(), { recursive: true })
    mkdirSync(linkDirectory, { recursive: true })
    symlinkSync(outside.path, link, 'dir')
    await candidate('outside-event', { integrated: true, worktree: outside.path })
    await candidate('symlink-event', { integrated: true, worktree: link })

    expect(await cleanup().list({ projectId })).toEqual([])
  })

  it('revalida o bloqueio imediatamente antes da remoção e preserva a pasta', async () => {
    const item = await candidate('race', { integrated: true })
    const row = (await cleanup().list({ projectId }))[0]
    liveSessions.add(item.path)
    await expect(cleanup().remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: row.unsavedCount ?? 0, expectedConfirmationToken: row.confirmationToken })).rejects.toThrow('Terminal aberto')
    expect(existsSync(item.path)).toBe(true)
  })

  it('sweep não força a remoção se aparece um arquivo não salvo no último instante', async () => {
    writeFileSync(join(repo, '.gitignore'), '.env\n')
    git(repo, 'add', '.gitignore')
    git(repo, 'commit', '-qm', 'ignora segredo fictício')
    baseSha = git(repo, 'rev-parse', 'HEAD')
    const item = await candidate('race-sweep', { integrated: true })
    const lateFile = join(item.path, '.env')
    let attempts = 0
    let force: boolean | undefined
    const service = cleanup({ removeWorkspace: async (workspace, options) => {
      attempts += 1
      force = options?.force
      writeFileSync(lateFile, 'segredo fictício criado durante a limpeza\n')
      await removeWriterWorkspace(workspace, options)
    } })

    expect(await service.sweep(projectId)).toBe(0)
    expect(attempts).toBe(1)
    expect(force).toBe(false)
    expect(existsSync(item.path)).toBe(true)
    expect(existsSync(lateFile)).toBe(true)
  })

  it('rejeita confirmação desatualizada quando aparece um arquivo não salvo', async () => {
    const item = await candidate('changed', { integrated: true })
    const row = (await cleanup().list({ projectId }))[0]
    writeFileSync(join(item.path, 'novo-rascunho.txt'), 'mudança fictícia depois da lista\n')
    await expect(cleanup().remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: row.unsavedCount ?? 0, expectedConfirmationToken: row.confirmationToken })).rejects.toThrow('mudou desde a confirmação')
    expect(existsSync(item.path)).toBe(true)
  })

  it('rejeita confirmação quando o mesmo arquivo muda sem alterar a contagem', async () => {
    const item = await candidate('same-count-change', { integrated: true, dirty: true })
    const row = (await cleanup().list({ projectId }))[0]
    writeFileSync(join(item.path, 'rascunho.txt'), 'conteúdo fictício diferente, mesmo arquivo\n')
    await expect(cleanup().remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: row.unsavedCount ?? 0, expectedConfirmationToken: row.confirmationToken })).rejects.toThrow('mudou desde a confirmação')
    expect(existsSync(item.path)).toBe(true)
  })

  it('preserva na Lixeira mudanças que surgem durante a remoção manual', async () => {
    const item = await candidate('manual-final-check', { integrated: true, dirty: true })
    const row = (await cleanup().list({ projectId }))[0]
    const trash = join(base, 'lixeira-ficticia', 'manual-final-check')
    const service = cleanup({ trashWorkspace: async (workspace) => {
      writeFileSync(join(workspace.path, 'rascunho.txt'), 'conteúdo fictício trocado durante a confirmação\n')
      const target = join(base, 'lixeira-ficticia')
      mkdirSync(target, { recursive: true })
      await rename(workspace.path, trash)
    } })
    await service.remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: row.unsavedCount ?? 0, expectedConfirmationToken: row.confirmationToken })
    expect(existsSync(item.path)).toBe(false)
    expect(existsSync(join(trash, 'rascunho.txt'))).toBe(true)
    expect(readFileSync(join(trash, 'rascunho.txt'), 'utf8')).toBe('conteúdo fictício trocado durante a confirmação\n')
  })

  it('restaura a worktree se o conteúdo mudar durante a movimentação para staging', async () => {
    const item = await candidate('manual-staging-change', { integrated: true, dirty: true })
    const row = (await cleanup().list({ projectId }))[0]
    const trashWorkspace = vi.fn(async (workspace: { path: string }) => {
      const trash = join(base, 'lixeira-ficticia')
      mkdirSync(trash, { recursive: true })
      await rename(workspace.path, join(trash, 'manual-staging-change'))
    })
    const service = cleanup({
      moveWorkspace: async (workspace, destination) => {
        git(workspace.basePath, 'worktree', 'move', workspace.path, destination)
        writeFileSync(join(destination, 'rascunho.txt'), 'conteúdo fictício alterado durante o staging\n')
      },
      trashWorkspace
    })
    await expect(service.remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: row.unsavedCount ?? 0, expectedConfirmationToken: row.confirmationToken })).rejects.toThrow('mudou desde a confirmação')
    expect(trashWorkspace).not.toHaveBeenCalled()
    expect(existsSync(item.path)).toBe(true)
    expect(readFileSync(join(item.path, 'rascunho.txt'), 'utf8')).toBe('conteúdo fictício alterado durante o staging\n')
  })

  it('bloqueia separadamente uma execução ativa e uma entrega aguardando a pessoa', async () => {
    const active = await candidate('active', { integrated: true })
    const activeExecution: Execution = { id: 'active-follow-up', taskId: active.taskId, projectId, kind: 'review', agentId: 'reviewer', provider: 'codex-cli', status: 'running', attempt: 1 }
    await publish('execution.created', { execution: activeExecution })
    const waiting = await candidate('waiting', { integrated: true, taskStatus: 'awaiting_human' })

    const rows = await cleanup().list({ projectId })
    expect(rows.find((item) => item.executionId === active.executionId)).toMatchObject({ safe: false, blocked: 'Execução em andamento' })
    expect(rows.find((item) => item.executionId === waiting.executionId)).toMatchObject({ safe: false, blocked: 'Entrega aguardando a pessoa' })
  })

  it('grava refs/mirante/guardado antes de remover uma pasta confirmada', async () => {
    const item = await candidate('guarded', { integrated: true })
    const ref = `refs/mirante/guardado/${item.executionId}`
    let verified = false
    const service = cleanup({ trashWorkspace: async (workspace) => {
      expect(git(repo, 'rev-parse', ref)).toBe(item.appSha)
      verified = true
      await rename(workspace.path, join(base, 'guarded-na-lixeira'))
    } })
    const row = (await cleanup().list({ projectId }))[0]
    await service.remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: 0, expectedConfirmationToken: row.confirmationToken })
    expect(verified).toBe(true)
    expect(existsSync(item.path)).toBe(false)
  })

  it('a opção desligada impede sweep e uma falha em uma pasta não para as demais', async () => {
    const first = await candidate('first', { integrated: true })
    const second = await candidate('second', { integrated: true })
    await configureProject(bus, { projectId, name: 'Projeto fictício', goal: 'Testar limpeza', autoCleanupWorktree: false })
    expect(await cleanup().sweep(projectId)).toBe(0)
    expect(existsSync(first.path)).toBe(true)
    await configureProject(bus, { projectId, name: 'Projeto fictício', goal: 'Testar limpeza', autoCleanupWorktree: true })
    const firstCanonicalPath = realpathSync(first.path)
    const service = cleanup({ removeWorkspace: async (workspace) => {
      if (workspace.path === firstCanonicalPath) throw new Error('falha fictícia de remoção')
      await removeWriterWorkspace(workspace)
    } })
    expect(await service.sweep(projectId)).toBe(1)
    expect(existsSync(first.path)).toBe(true)
    expect(existsSync(second.path)).toBe(false)
  })

  it('enfileira um novo sweep solicitado enquanto outro ainda está removendo pastas', async () => {
    const first = await candidate('queued-first', { integrated: true })
    let entered!: () => void
    let release!: () => void
    const removing = new Promise<void>((resolve) => { entered = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    const firstCanonicalPath = realpathSync(first.path)
    const service = cleanup({ removeWorkspace: async (workspace) => {
      if (workspace.path === firstCanonicalPath) { entered(); await gate }
      await removeWriterWorkspace(workspace)
    } })
    const firstSweep = service.sweep(projectId)
    await removing
    const second = await candidate('queued-second', { integrated: true })
    expect((await service.list({ projectId })).find((item) => item.executionId === 'queued-second')).toMatchObject({ safe: true })
    const secondSweep = service.sweep(projectId)
    release()

    expect(await firstSweep).toBe(1)
    expect(await secondSweep).toBe(1)
    expect(existsSync(second.path)).toBe(false)
  })

  it('conta arquivos não salvos, não segue links e não considera o node_modules ligado pelo app', async () => {
    writeFileSync(join(repo, '.gitignore'), 'node_modules/\n')
    mkdirSync(join(repo, 'node_modules'))
    writeFileSync(join(repo, 'node_modules', 'package.json'), '{"name":"fixture-ficticia"}')
    git(repo, 'add', '.gitignore', 'README.md')
    git(repo, 'commit', '-qm', 'ignora dependências fictícias')
    const baseNodeModules = join(repo, 'node_modules')
    const item = await candidate('links', { integrated: true })
    const outside = join(base, 'outside-data')
    mkdirSync(outside)
    writeFileSync(join(outside, 'keep.txt'), 'x'.repeat(50_000))
    symlinkSync(outside, join(item.path, 'atalho-fora'), 'dir')
    const row = (await cleanup().list({ projectId })).find((folder) => folder.executionId === item.executionId)!
    expect(row.unsavedCount).toBe(1)
    expect(row.reasons).toContain('Tem arquivos não salvos')
    expect(row.bytes).toBeLessThan(50_000)
    await cleanup().remove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: 1, expectedConfirmationToken: row.confirmationToken })
    expect(existsSync(item.path)).toBe(false)
    expect(existsSync(baseNodeModules)).toBe(true)
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
  })

  it('bloqueia o sweep quando há arquivos ignorados do usuário na pasta', async () => {
    writeFileSync(join(repo, '.gitignore'), '.env\n')
    git(repo, 'add', '.gitignore')
    git(repo, 'commit', '-qm', 'ignora segredo fictício')
    baseSha = git(repo, 'rev-parse', 'HEAD')
    const item = await candidate('ignored', { integrated: true })
    const secret = join(item.path, '.env')
    writeFileSync(secret, 'segredo fictício de teste\n')

    const row = (await cleanup().list({ projectId })).find((folder) => folder.executionId === item.executionId)
    expect(row).toMatchObject({ safe: false, unsavedCount: 1, reasons: ['Tem arquivos não salvos'] })
    expect(await cleanup().sweep(projectId)).toBe(0)
    expect(existsSync(secret)).toBe(true)
    expect(existsSync(item.path)).toBe(true)
  })
})
