import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import type { DomainEvent, Execution } from '../../src/shared/domain'
import { configureWorktreeRoot, LEGACY_WORKTREE_ROOT, prepareWriterWorkspace } from '../../src/main/git-workspace'
import { cleanupWriterWorkspaces, removableWorkspaces } from '../../src/main/worktree-cleanup'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

const projectId = 'projeto-ficticio'
let sequence = 0
const event = (type: DomainEvent['type'], payload: Record<string, unknown>): DomainEvent => ({
  id: `e${++sequence}`, type, projectId, actorId: 'system', correlationId: 'fixture', occurredAt: `2026-12-16T10:00:${String(sequence % 60).padStart(2, '0')}Z`, payload
})
function execution(id: string, taskId: string, path: string, over: Partial<Execution> = {}): DomainEvent[] {
  const base: Execution = { id, projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'queued', attempt: 1, workspacePath: path, baseWorkspacePath: '/repo-ficticio', isolation: 'git_worktree', ...over } as Execution
  const events = [event('execution.created', { execution: { ...base, status: 'queued' } })]
  if (over.status && over.status !== 'queued') {
    events.push(event('execution.starting', { executionId: id, taskId }), event('execution.started', { executionId: id, taskId }))
    if (over.status !== 'running') events.push(event(over.status === 'succeeded' ? 'execution.succeeded' : 'execution.failed', { executionId: id, taskId, finishedAt: '2026-12-16T10:01:00Z', reason: 'fixture' }))
  }
  if (over.integratedAt) events.push(event('execution.integrated', { executionId: id, taskId, integratedAt: over.integratedAt, targetBranch: 'main', targetHeadBefore: 'a', targetHeadAfter: 'b', commitSha: 'c' }))
  return events
}

describe('Limpeza das áreas isoladas · regra', () => {
  it('mantém a tentativa mais recente da tarefa e libera a tentativa substituída', () => {
    const events = [...execution('x1', 't1', '/tarefas/x1', { status: 'failed' }), ...execution('x2', 't1', '/tarefas/x2', { status: 'succeeded' })]
    expect(removableWorkspaces(events).map((item) => item.path)).toEqual(['/tarefas/x1'])
  })

  it('libera a área de entrega integrada, mesmo sendo a mais recente', () => {
    const events = execution('x1', 't1', '/tarefas/x1', { status: 'succeeded', integratedAt: '2026-12-16T11:00:00Z' })
    const state = removableWorkspaces(events)
    expect(state.map((item) => item.path)).toEqual(['/tarefas/x1'])
  })

  it('nunca libera área em uso por execução viva, nem a revisão que reaproveita a pasta do Dev', () => {
    const events = [
      ...execution('x1', 't1', '/tarefas/x1', { status: 'failed' }),
      ...execution('r1', 't1', '/tarefas/x1', { kind: 'review', status: 'running' }),
      ...execution('x2', 't1', '/tarefas/x2', { status: 'queued' })
    ]
    expect(removableWorkspaces(events)).toEqual([])
  })
})

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
let base: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'mirante-limpeza-')))
  configureWorktreeRoot(join(base, 'tarefas'))
})
afterEach(() => {
  configureWorktreeRoot(LEGACY_WORKTREE_ROOT)
  rmSync(base, { recursive: true, force: true })
})

describe('Limpeza das áreas isoladas · disco', () => {
  it('remove a área substituída, mantém a atual, não toca em worktree fora da raiz e limpa registro órfão', async () => {
    const repo = join(base, 'repo')
    mkdirSync(repo)
    git(repo, 'init', '-q')
    writeFileSync(join(repo, 'README.md'), 'fixture fictícia\n')
    git(repo, 'add', '.')
    git(repo, '-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', 'commit', '-qm', 'base')
    const antiga = await prepareWriterWorkspace(repo, 'antiga')
    const atual = await prepareWriterWorkspace(repo, 'atual')
    const manual = join(base, 'worktree-manual')
    git(repo, 'worktree', 'add', '-q', '--detach', manual)
    const sumida = await prepareWriterWorkspace(repo, 'sumida')
    rmSync(sumida.path, { recursive: true, force: true })

    const bus = new EventBus(new MemoryEventRepository())
    const withRepo = (events: DomainEvent[]) => events.map((item) => item.type === 'execution.created'
      ? { ...item, payload: { execution: { ...(item.payload as { execution: Execution }).execution, baseWorkspacePath: repo } } } : item)
    for (const item of withRepo([
      ...execution('manual', 't0', manual, { status: 'failed' }),
      ...execution('m2', 't0', join(base, 'outra'), { status: 'failed' }),
      ...execution('antiga', 't1', antiga.path, { status: 'failed' }),
      ...execution('atual', 't1', atual.path, { status: 'succeeded' })
    ])) await bus.publish(item)

    const removed = await cleanupWriterWorkspaces(bus, projectId, [join(base, 'tarefas')])
    expect(removed).toEqual([antiga.path])
    expect(existsSync(antiga.path)).toBe(false)
    expect(existsSync(atual.path)).toBe(true)
    expect(existsSync(manual)).toBe(true)
    const listed = git(repo, 'worktree', 'list', '--porcelain')
    // O porcelain do Git no Windows lista com `/`, enquanto o caminho do Node usa `\`.
    const { realpathSync } = await import('node:fs')
    const key = (path: string) => {
      try { return realpathSync.native(path).replace(/\\/g, '/').toLowerCase() }
      catch { return path.replace(/\\/g, '/').toLowerCase() }
    }
    const listedPaths = listed.split(/\r?\n/).filter((line) => line.startsWith('worktree ')).map((line) => key(line.slice(9)))
    expect(listedPaths).not.toContain(key(sumida.path))
    expect(listedPaths).toContain(key(atual.path))
  })
})
