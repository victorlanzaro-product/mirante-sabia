import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { existsSync, realpathSync } from 'node:fs'
import { lstat, readFile, readlink, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

const samePath = (left: string, right: string) => process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
const realNative = async (path: string) => realpathSync.native(path)
import type { EventBus } from '../core/event-bus'
import { projectEvents } from '../core/projector'
import type { Execution } from '../shared/domain'
import type { WorkFolder } from '../shared/bridge'
import { runGit } from './git-check'
import { projectScope } from './project-context'
import { guardWorktreeHead, parseWorktreeInclude, pruneWorktreeRegistrations, removeWriterWorkspace, repositoryFolder, worktreeRootPath } from './git-workspace'
import { stageInSentence } from '../renderer/src/stage-names'

const ACTIVE = new Set<Execution['status']>(['queued', 'starting', 'running'])
const FAILED = new Set<Execution['status']>(['failed', 'cancelled', 'timed_out'])
const INCLUDED_RECORD = 'mirante-materialized'

export interface WorkspaceCleanupOptions {
  rootPath?: () => string
  hasRunningTerminalSessionInFolder?: (folder: string, projectId: string) => boolean
  removeWorkspace?: typeof removeWriterWorkspace
  moveWorkspace?: (workspace: { path: string; basePath: string; isolation: 'git_worktree' }, destination: string) => Promise<void>
  trashWorkspace?: (workspace: { path: string; basePath: string; isolation: 'git_worktree' }) => Promise<void>
  git?: (cwd: string, args: string[]) => Promise<string>
}

const defaultGit = async (cwd: string, args: string[]) => {
  const result = await runGit(['-C', cwd, ...args], { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 })
  return result.stdout
}

function inside(root: string, path: string) {
  const rel = relative(root, path)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

async function directoryBytes(path: string): Promise<number> {
  let bytes = 0
  const visit = async (current: string): Promise<void> => {
    const info = await lstat(current)
    if (info.isSymbolicLink()) { bytes += info.size; return }
    if (info.isFile()) { bytes += info.size; return }
    if (!info.isDirectory()) return
    for (const name of await readdir(current)) await visit(join(current, name))
  }
  await visit(path)
  return bytes
}

function porcelainFileCount(value: string): number {
  const parts = value.split('\0')
  let count = 0
  for (let index = 0; index < parts.length; index += 1) {
    const record = parts[index]
    if (record.length < 4) continue
    const status = record.slice(0, 2)
    if (record.slice(3)) count += 1
    if (status.includes('R') || status.includes('C')) {
      // O formato -z também lista o nome anterior; é uma mudança em um arquivo.
      index += 1
    }
  }
  return count
}

function porcelainPaths(value: string): string[] {
  const parts = value.split('\0')
  const paths: string[] = []
  for (let index = 0; index < parts.length; index += 1) {
    const record = parts[index]
    if (record.length < 4) continue
    if (record.slice(3)) paths.push(record.slice(3))
    if (record.slice(0, 2).includes('R') || record.slice(0, 2).includes('C')) {
      if (parts[index + 1]) paths.push(parts[index + 1])
      index += 1
    }
  }
  return paths
}

async function hashChangedPath(root: string, pathValue: string, hash: ReturnType<typeof createHash>): Promise<void> {
  const path = pathValue.replace(/[\\/]+$/, '')
  if (!path || path === '.' || isAbsolute(path) || path.split(/[\\/]/).includes('..')) throw new Error('Caminho inválido na lista de arquivos alterados.')
  const target = join(root, path)
  if (!inside(root, target)) throw new Error('Caminho fora da pasta de trabalho.')
  let info
  try { info = await lstat(target) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') { hash.update(`missing\0${path}\0`); return }
    throw error
  }
  hash.update(`${path}\0${info.mode}\0${info.size}\0`)
  if (info.isSymbolicLink()) { hash.update(await readlink(target)); return }
  if (info.isFile()) {
    for await (const chunk of createReadStream(target)) hash.update(chunk)
    return
  }
  if (!info.isDirectory()) return
  for (const name of (await readdir(target)).sort()) await hashChangedPath(root, join(path, name), hash)
}

function workFolderConfirmationToken(head: string, fingerprint: string): string {
  return createHash('sha256').update(head).update('\0').update(fingerprint).digest('hex')
}

export function createWorkspaceCleanup(bus: EventBus, options: WorkspaceCleanupOptions = {}) {
  const git = options.git ?? defaultGit
  const rootPath = options.rootPath ?? worktreeRootPath
  const remove = options.removeWorkspace ?? removeWriterWorkspace
  const sweeps = new Map<string, Promise<number>>()

  async function stateFor(projectId: string) {
    return projectEvents(await bus.list(projectId))
  }

  async function registeredWorktrees(basePath: string): Promise<Set<string>> {
    const output = await git(basePath, ['worktree', 'list', '--porcelain'])
    const paths = new Set<string>()
    for (const line of output.split(/\r?\n/)) {
      if (!line.startsWith('worktree ')) continue
      try { paths.add(await realNative(line.slice(9))) } catch { /* desapareceu antes da leitura */ }
    }
    return paths
  }

  async function managedPaths(execution: Execution): Promise<{ path: string; basePath: string } | undefined> {
    if (execution.kind !== 'implementation' || execution.isolation !== 'git_worktree' || !execution.workspacePath || !execution.baseWorkspacePath) return undefined
    try {
      const path = await realNative(execution.workspacePath)
      const basePath = await realNative(execution.baseWorkspacePath)
      const repoRoot = await realNative(join(rootPath(), repositoryFolder(basePath)))
      if (!inside(repoRoot, path) || !samePath(dirname(path), repoRoot) || !existsSync(path)) return undefined
      const registered = await registeredWorktrees(basePath)
      if (![...registered].some((item) => samePath(item, path))) return undefined
      return { path, basePath }
    } catch { return undefined }
  }

  async function unsavedState(path: string, basePath: string): Promise<{ count: number; fingerprint: string }> {
    const excludes: string[] = []
    const nodeModules = join(path, 'node_modules')
    try {
      const linked = await realNative(nodeModules)
      const source = await realNative(join(basePath, 'node_modules'))
      if (samePath(linked, source)) {
        excludes.push(':(exclude,top,literal)node_modules')
      }
    } catch { /* sem link compartilhado */ }
    try {
      const gitDir = await git(path, ['rev-parse', '--absolute-git-dir'])
      const entries = parseWorktreeInclude(await readFile(join(gitDir.trim(), INCLUDED_RECORD), 'utf8'))
      for (const entry of entries) excludes.push(`:(exclude,top,literal)${entry}`)
    } catch { /* sem cópias do .worktreeinclude */ }
    const output = await git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--', '.', ...excludes])
    const hash = createHash('sha256').update(output)
    for (const changedPath of porcelainPaths(output)) await hashChangedPath(path, changedPath, hash)
    return { count: porcelainFileCount(output), fingerprint: hash.digest('hex') }
  }

  async function describe(projectId: string, executionId: string, includeBytes: boolean): Promise<WorkFolder | undefined> {
    const state = await stateFor(projectId)
    const execution = state.executions[executionId]
    const task = execution ? state.tasks[execution.taskId] : undefined
    if (!execution || execution.projectId !== projectId || !task || task.projectId !== projectId) return undefined
    const managed = await managedPaths(execution)
    if (!managed) return undefined

    let head: string
    let changedFiles: number
    let confirmationToken: string
    try {
      head = (await git(managed.path, ['rev-parse', 'HEAD'])).trim()
      const unsaved = await unsavedState(managed.path, managed.basePath)
      changedFiles = unsaved.count
      confirmationToken = workFolderConfirmationToken(head, unsaved.fingerprint)
    } catch {
      return { executionId, taskTitle: task.title, safe: false, blocked: 'Não foi possível verificar esta pasta.', reasons: [], confirmationToken: '' }
    }

    const reasons: string[] = []
    if (changedFiles) reasons.push('Tem arquivos não salvos')
    if (!execution.integratedAt) reasons.push('Entrega ainda não mergeada')
    if (!execution.commitSha || head !== execution.commitSha) reasons.push('Tem commit feito à mão')
    if (task.status === 'failed' || FAILED.has(execution.status)) reasons.push('Tarefa falhou ou foi parada')

    const blockers: string[] = []
    try {
      if (options.hasRunningTerminalSessionInFolder?.(managed.path, projectId) || options.hasRunningTerminalSessionInFolder?.(execution.workspacePath!, projectId)) blockers.push('Terminal aberto')
    } catch { blockers.push('Não foi possível verificar o terminal') }
    if (Object.values(state.executions).some((item) => item.taskId === task.id && ACTIVE.has(item.status))) blockers.push(`Agente ${stageInSentence('doing')}`)
    if (task.status === 'awaiting_human' || Object.values(state.approvals).some((item) => item.taskId === task.id && item.status === 'pending')) blockers.push(`Entrega ${stageInSentence('needsYou')}`)

    const item: WorkFolder = {
      executionId, taskTitle: task.title, safe: reasons.length === 0 && blockers.length === 0,
      ...(blockers.length ? { blocked: blockers.join(' · ') } : {}), reasons,
      unsavedCount: changedFiles, confirmationToken
    }
    if (includeBytes) {
      try { item.bytes = await directoryBytes(managed.path) } catch { /* tamanho indisponível */ }
    }
    return item
  }

  async function list(input: { projectId?: string }): Promise<WorkFolder[]> {
    const { projectId } = projectScope(bus, input?.projectId)
    const state = await stateFor(projectId)
    const rows: WorkFolder[] = []
    const executions = Object.values(state.executions).filter((execution) => execution.projectId === projectId && execution.kind === 'implementation' && execution.isolation === 'git_worktree')
    for (const execution of executions) {
      try {
        const row = await describe(projectId, execution.id, true)
        if (row) rows.push(row)
      } catch { /* uma pasta corrompida não esconde as demais */ }
    }
    return rows
  }

  async function safeCount(input: { projectId?: string }): Promise<number> {
    const { projectId } = projectScope(bus, input?.projectId)
    const state = await stateFor(projectId)
    let count = 0
    for (const execution of Object.values(state.executions)) {
      if (execution.projectId !== projectId || execution.kind !== 'implementation' || execution.isolation !== 'git_worktree') continue
      try { if ((await describe(projectId, execution.id, false))?.safe) count += 1 } catch { /* uma pasta não esconde as demais */ }
    }
    return count
  }

  async function removeWorkFolder(input: { projectId?: string; executionId: string; confirmed: true; expectedUnsavedCount?: number; expectedConfirmationToken: string }): Promise<void> {
    if (input?.confirmed !== true || typeof input.executionId !== 'string' || !input.executionId.trim()) throw new Error('Confirme a remoção da pasta de trabalho.')
    const { projectId } = projectScope(bus, input.projectId)
    const row = await describe(projectId, input.executionId, false)
    if (!row) throw new Error('Esta pasta não é mais uma pasta de trabalho gerenciada pelo Mirante.')
    if (row.blocked) throw new Error(row.blocked)
    const currentUnsavedCount = row.unsavedCount ?? 0
    if (input.expectedUnsavedCount === undefined || input.expectedUnsavedCount !== currentUnsavedCount ||
        !/^[a-f0-9]{64}$/.test(input.expectedConfirmationToken) || input.expectedConfirmationToken !== row.confirmationToken) {
      throw new Error('A pasta mudou desde a confirmação. Atualize a lista e confirme novamente.')
    }

    const state = await stateFor(projectId)
    const execution = state.executions[input.executionId]
    const managed = execution && await managedPaths(execution)
    if (!execution || !managed) throw new Error('Esta pasta não é mais uma pasta de trabalho gerenciada pelo Mirante.')
    const head = (await git(managed.path, ['rev-parse', 'HEAD'])).trim()
    await guardWorktreeHead(managed.basePath, execution.id, head)
    const latestState = await stateFor(projectId)
    const latestExecution = latestState.executions[input.executionId]
    const latestManaged = latestExecution && await managedPaths(latestExecution)
    if (!latestExecution || !latestManaged || latestManaged.path !== managed.path || latestManaged.basePath !== managed.basePath) throw new Error('Esta pasta mudou durante a remoção. Atualize a lista e confirme novamente.')
    const latest = await describe(projectId, execution.id, false)
    if (!latest || latest.blocked) throw new Error(latest?.blocked ?? 'Esta pasta não é mais uma pasta de trabalho gerenciada pelo Mirante.')
    if ((latest.unsavedCount ?? 0) !== input.expectedUnsavedCount || latest.confirmationToken !== input.expectedConfirmationToken) throw new Error('A pasta mudou desde a confirmação. Atualize a lista e confirme novamente.')
    if ((await git(latestManaged.path, ['rev-parse', 'HEAD'])).trim() !== head) throw new Error('O HEAD mudou durante a remoção. Atualize a lista e confirme novamente.')
    if (!options.trashWorkspace) throw new Error('A Lixeira do sistema não está disponível para remover esta pasta com segurança.')
    const stagedPath = join(dirname(latestManaged.path), `.${basename(latestManaged.path)}.removing-${randomUUID()}`)
    const workspace = { path: latestManaged.path, basePath: latestManaged.basePath, isolation: 'git_worktree' as const }
    let staged = false
    try {
      if (options.moveWorkspace) await options.moveWorkspace(workspace, stagedPath)
      else await git(latestManaged.basePath, ['worktree', 'move', latestManaged.path, stagedPath])
      staged = true
      const stagedHead = (await git(stagedPath, ['rev-parse', 'HEAD'])).trim()
      const stagedUnsaved = await unsavedState(stagedPath, latestManaged.basePath)
      if (stagedHead !== head || stagedUnsaved.count !== input.expectedUnsavedCount ||
          workFolderConfirmationToken(stagedHead, stagedUnsaved.fingerprint) !== input.expectedConfirmationToken) {
        throw new Error('A pasta mudou desde a confirmação. Atualize a lista e confirme novamente.')
      }
      await options.trashWorkspace({ path: stagedPath, basePath: latestManaged.basePath, isolation: 'git_worktree' })
      staged = false
    } catch (error) {
      if (staged && existsSync(stagedPath)) {
        try {
          await git(latestManaged.basePath, ['worktree', 'move', stagedPath, latestManaged.path])
        } catch {
          throw new Error(`A remoção foi interrompida; a pasta continua preservada em ${stagedPath}.`)
        }
      }
      throw error
    }
    await pruneWorktreeRegistrations(managed.basePath).catch(() => undefined)
  }

  async function sweep(projectId: string): Promise<number> {
    const perform = async () => {
      const initial = await stateFor(projectId)
      if (initial.projects[projectId]?.autoCleanupWorktree === false) return 0
      const ids = Object.values(initial.executions).filter((execution) => execution.projectId === projectId && execution.kind === 'implementation' && execution.isolation === 'git_worktree').map((execution) => execution.id)
      let removed = 0
      for (const id of ids) {
        try {
          const item = await describe(projectId, id, false)
          if (!item?.safe) continue
          const refreshed = await describe(projectId, id, false)
          if (!refreshed?.safe) continue
          const latest = await stateFor(projectId)
          if (latest.projects[projectId]?.autoCleanupWorktree === false) break
          const execution = latest.executions[id]
          const managed = execution && await managedPaths(execution)
          if (!execution || !managed) continue
          await remove({ path: managed.path, basePath: managed.basePath, isolation: 'git_worktree' }, {
            force: false,
            ensureClean: async () => {
              const finalState = await stateFor(projectId)
              if (finalState.projects[projectId]?.autoCleanupWorktree === false) return false
              return Boolean((await describe(projectId, id, false))?.safe)
            }
          })
          await pruneWorktreeRegistrations(managed.basePath).catch(() => undefined)
          removed += 1
        } catch { /* uma pasta inacessível não impede a limpeza das demais */ }
      }
      return removed
    }
    const previous = sweeps.get(projectId) ?? Promise.resolve(0)
    const pending = previous.catch(() => 0).then(perform)
    sweeps.set(projectId, pending)
    try { return await pending } finally { if (sweeps.get(projectId) === pending) sweeps.delete(projectId) }
  }

  return { list, safeCount, remove: removeWorkFolder, sweep }
}
