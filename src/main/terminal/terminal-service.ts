// Liga as sessões de terminal ao Electron: IPC, Event Log e lista de worktrees do projeto.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { isAbsolute, normalize } from 'node:path'
import type { EventBus } from '../../core/event-bus'
import { terminalHistory, TerminalSessions, type KnownWorktree, type ShellFactory } from './terminal-sessions'
import { registerTerminalIpc, TERMINAL_CHANNELS, type IpcLike } from './terminal-ipc'

export const worktreeId = (path: string) => `wt-${createHash('sha256').update(path).digest('hex').slice(0, 16)}`

/** Worktrees do projeto: a pasta do projeto e os worktrees que o Git lista para ela. */
export function listWorktrees(workspace: string, gitList: (cwd: string) => string = defaultGitList): KnownWorktree[] {
  const paths = new Set<string>()
  if (isAbsolute(workspace)) paths.add(normalize(workspace))
  let porcelain = ''
  try { porcelain = gitList(workspace) } catch { /* pasta sem Git: só a própria pasta */ }
  for (const line of porcelain.split('\n')) if (line.startsWith('worktree ')) { const path = line.slice(9).trim(); if (isAbsolute(path)) paths.add(normalize(path)) }
  return [...paths].map((path) => ({ id: worktreeId(path), path }))
}
const defaultGitList = (cwd: string) => execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd, encoding: 'utf8', timeout: 5000 })

const DARWIN_SESSION_MEMBERS = `
import os, subprocess, sys
sid = int(sys.argv[1])
for raw in subprocess.check_output(['ps', '-u', str(os.getuid()), '-o', 'pid='], text=True).split():
  try:
    pid = int(raw)
    if pid != sid and os.getsid(pid) == sid:
      print(pid)
  except OSError:
    pass
`

/** Processos ainda vivos na sessão `sid`: `pgrep -s` no Linux; no macOS o `pgrep` BSD não tem `-s`, então consultamos `os.getsid`. */
export function sessionMembers(sid: number, platform: NodeJS.Platform = process.platform): number[] {
  if (!Number.isInteger(sid) || sid <= 0) return []
  try {
    const out = platform === 'darwin'
      ? execFileSync('python3', ['-c', DARWIN_SESSION_MEMBERS, String(sid)], { encoding: 'utf8', timeout: 2000 })
      : execFileSync('pgrep', ['-s', String(sid)], { encoding: 'utf8', timeout: 2000 })
    return out.split('\n').map(Number).filter((pid) => pid > 0 && pid !== sid)
  } catch { return [] }
}

export interface TerminalServiceOptions { bus: EventBus; projectId: string | (() => string); workspace: () => Promise<string>; spawn: ShellFactory; ipc: IpcLike }

export function registerTerminalService({ bus, projectId, workspace, spawn, ipc }: TerminalServiceOptions) {
  const activeId = () => typeof projectId === 'function' ? projectId() : projectId
  let owner: string | undefined
  let known: KnownWorktree[] = []
  const sessions = new TerminalSessions({
    projectId, spawn, knownWorktrees: () => owner === activeId() ? known : [], exists: existsSync, sourceEnv: process.env, kill: process.kill.bind(process), sessionMembers,
    publish: (event) => bus.publish({ id: randomUUID(), type: event.type, projectId: event.projectId, actorId: 'user', correlationId: event.payload.sessionId, occurredAt: new Date().toISOString(), payload: event.payload })
  })
  ipc.handle(TERMINAL_CHANNELS.worktrees, async () => {
    const requested = activeId()
    const path = await workspace()
    if (requested !== activeId()) return []
    owner = requested
    known = listWorktrees(path)
    return known.map(({ id, path }) => ({ id, path, sessionId: sessions.sessionFor(id) ?? null }))
  })
  registerTerminalIpc(ipc, sessions)
  return { sessions, ready: closeInterrupted(bus, activeId()) }
}

/**
 * Replay na abertura do app: `terminal.opened` sem `terminal.closed` (o app caiu) ganha um
 * `terminal.closed` com motivo `app_crashed`. Nenhum processo é recriado. Rodar de novo não duplica.
 */
export async function closeInterrupted(bus: EventBus, projectId: string): Promise<number> {
  const events = await bus.list(projectId)
  const closedIds = new Set(events.filter((e) => e.type === 'terminal.closed').map((e) => (e.payload as { sessionId?: string }).sessionId))
  let count = 0
  for (const [sessionId, item] of terminalHistory(events)) {
    if (closedIds.has(sessionId)) continue
    await bus.publish({ id: `terminal-crashed-${sessionId}`, type: 'terminal.closed', projectId, actorId: 'system', correlationId: sessionId, occurredAt: new Date().toISOString(),
      payload: { sessionId, worktreeId: item.worktreeId, closedAt: new Date().toISOString(), exitCode: null, reason: 'app_crashed' } })
    count++
  }
  return count
}
