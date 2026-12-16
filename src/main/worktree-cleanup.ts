import { existsSync } from 'node:fs'
import { sep } from 'node:path'
import { projectEvents } from '../core/projector'
import type { EventBus } from '../core/event-bus'
import { LEGACY_WORKTREE_ROOT, pruneWorktreeRegistrations, removeWriterWorkspace, worktreeRootPath } from './git-workspace'

const LIVE = new Set(['queued', 'starting', 'running'])

/**
 * Áreas isoladas que podem sair do disco sem perder trabalho:
 * - a entrega já foi integrada;
 * - a tarefa ganhou uma tentativa mais nova em outra pasta, e esta não é mais a que recebe ajustes.
 * Fica sempre a área da tentativa mais recente não integrada de cada tarefa e qualquer área em uso
 * por execução viva. Puro: decide a partir do Event Log.
 */
export function removableWorkspaces(events: Parameters<typeof projectEvents>[0]): Array<{ path: string; basePath: string }> {
  const state = projectEvents(events)
  const isolated = Object.values(state.executions).filter((execution) => execution.isolation === 'git_worktree' && execution.workspacePath && execution.baseWorkspacePath)
  const keep = new Set<string>()
  for (const execution of isolated) if (LIVE.has(execution.status)) keep.add(execution.workspacePath!)
  const latestByTask = new Map<string, (typeof isolated)[number]>()
  for (const execution of isolated) if (execution.kind === 'implementation') latestByTask.set(execution.taskId, execution)
  for (const execution of latestByTask.values()) if (!execution.integratedAt) keep.add(execution.workspacePath!)
  const removable = new Map<string, string>()
  for (const execution of isolated) if (!keep.has(execution.workspacePath!)) removable.set(execution.workspacePath!, execution.baseWorkspacePath!)
  return [...removable].map(([path, basePath]) => ({ path, basePath }))
}

const insideManagedRoot = (path: string, roots: string[]) => roots.some((root) => path.startsWith(root.endsWith(sep) ? root : root + sep))

/**
 * Limpa as áreas isoladas que já não servem e os registros órfãos no Git. Nunca toca em pasta fora
 * das raízes do Mirante, então worktrees criados à mão pela pessoa ficam onde estão.
 */
export async function cleanupWriterWorkspaces(bus: EventBus, projectId: string, roots = [worktreeRootPath(), LEGACY_WORKTREE_ROOT]): Promise<string[]> {
  const removed: string[] = []
  const bases = new Set<string>()
  for (const { path, basePath } of removableWorkspaces(await bus.list(projectId))) {
    bases.add(basePath)
    if (!insideManagedRoot(path, roots) || !existsSync(path)) continue
    try {
      await removeWriterWorkspace({ path, basePath, isolation: 'git_worktree' })
      removed.push(path)
    } catch (error) { console.warn('Não foi possível remover uma área isolada antiga.', error) }
  }
  const state = projectEvents(await bus.list(projectId))
  for (const execution of Object.values(state.executions)) if (execution.baseWorkspacePath && execution.isolation === 'git_worktree') bases.add(execution.baseWorkspacePath)
  for (const base of bases) if (existsSync(base)) await pruneWorktreeRegistrations(base).catch(() => undefined)
  return removed
}
