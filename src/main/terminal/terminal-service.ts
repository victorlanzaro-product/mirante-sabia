// Liga as sessões de terminal ao Electron: IPC, Event Log e lista de worktrees do projeto.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { isAbsolute, normalize } from 'node:path'
import { runGit } from '../git-check'
import type { EventBus } from '../../core/event-bus'
import { terminalHistory, TerminalSessions, type KnownWorktree, type ShellFactory } from './terminal-sessions'
import { registerTerminalIpc, TERMINAL_CHANNELS, type IpcLike } from './terminal-ipc'
import { createAgentSessionService, type SessionAgent } from './agent-session'
import { signalFromClaudeHook } from './claude-status-hooks'
import type { ActivitySignal } from './session-activity'

export const worktreeId = (path: string) => `wt-${createHash('sha256').update(path).digest('hex').slice(0, 16)}`

/** Worktrees do projeto: a pasta do projeto e os worktrees que o Git lista para ela. */
export async function listWorktrees(workspace: string, gitList: (cwd: string) => string | Promise<string> = defaultGitList): Promise<KnownWorktree[]> {
  const paths = new Set<string>()
  if (isAbsolute(workspace)) paths.add(normalize(workspace))
  let porcelain = ''
  try { porcelain = await gitList(workspace) } catch { /* pasta ou computador sem Git: só a própria pasta */ }
  for (const line of porcelain.split('\n')) if (line.startsWith('worktree ')) { const path = line.slice(9).trim(); if (isAbsolute(path)) paths.add(normalize(path)) }
  return [...paths].map((path) => ({ id: worktreeId(path), path }))
}
const defaultGitList = async (cwd: string) => (await runGit(['worktree', 'list', '--porcelain'], { cwd, timeout: 5000 })).stdout

/** getsid(2) é a syscall 310 no macOS. O Perl do sistema vem em todo Mac; Python só existe com as ferramentas da Apple. */
const DARWIN_SESSION_MEMBERS = 'my $sid = shift; for (split /\\s+/, `/bin/ps -u $< -o pid=`) { next unless /^\\d+$/; print "$_\\n" if syscall(310, $_ + 0) == $sid }'

/** Processos ainda vivos na sessão `sid`: `pgrep -s` no Linux; o `pgrep` do macOS não tem essa opção. */
export function sessionMembers(sid: number, platform: NodeJS.Platform = process.platform): number[] {
  if (!Number.isInteger(sid) || sid <= 0) return []
  const [command, args] = platform === 'darwin' ? ['/usr/bin/perl', ['-e', DARWIN_SESSION_MEMBERS, String(sid)]] as const : ['pgrep', ['-s', String(sid)]] as const
  try {
    return execFileSync(command, args, { encoding: 'utf8', timeout: 2000 }).split('\n').map(Number).filter((pid) => pid > 0 && pid !== sid)
  } catch (error) {
    // `pgrep` sai com 1 quando não há ninguém; qualquer outra falha deixaria processos órfãos sem aviso.
    if ((error as { status?: number }).status !== 1) console.error('Não foi possível listar os processos da sessão do terminal.', error)
    return []
  }
}

export interface TerminalServiceOptions {
  bus: EventBus; projectId: string | (() => string); workspace: () => Promise<string>; spawn: ShellFactory; ipc: IpcLike
  resolveAgentExecutable?: (agent: SessionAgent) => string | undefined | Promise<string | undefined>
  statusGateway?: { openStatus(sessionId: string): { token: string; url: string }; closeStatus(sessionId: string): void }
}

export function registerTerminalService({ bus, projectId, workspace, spawn, ipc, resolveAgentExecutable, statusGateway }: TerminalServiceOptions) {
  const activeId = () => typeof projectId === 'function' ? projectId() : projectId
  let owner: string | undefined
  let known: KnownWorktree[] = []
  const sessions = new TerminalSessions({
    projectId, spawn, knownWorktrees: () => owner === activeId() ? known : [], exists: existsSync, sourceEnv: process.env, kill: process.kill.bind(process), sessionMembers,
    publish: (event) => bus.publish({ id: randomUUID(), type: event.type, projectId: event.projectId, actorId: 'user', correlationId: event.payload.sessionId, occurredAt: new Date().toISOString(), payload: event.payload }),
    closeStatus: statusGateway?.closeStatus
  })
  const refreshWorktrees = async () => {
    const requested = activeId()
    const path = await workspace()
    if (requested !== activeId()) return []
    const found = await listWorktrees(path)
    if (requested !== activeId()) return []
    owner = requested
    known = found
    return known
  }
  ipc.handle(TERMINAL_CHANNELS.worktrees, async () => (await refreshWorktrees()).map(({ id, path }) => ({ id, path, sessionId: sessions.sessionFor(id) ?? null })))
  const agents = createAgentSessionService({
    terminal: sessions, projectId: activeId,
    worktrees: () => owner === activeId() ? known : [], exists: existsSync,
    resolveExecutable: resolveAgentExecutable ?? (() => undefined),
    listEvents: async (id) => await bus.list(id),
    statusGateway,
  })
  const agentApi = {
    open: (input: import('../../shared/domain').TerminalOpenRequest) => bus.track(activeId(), async () => {
      const shellOnly = Boolean(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 1 && 'worktreeId' in input)
      if (!shellOnly) await refreshWorktrees()
      return agents.open(input)
    }),
    sessions: async () => { await refreshWorktrees(); return agents.sessions() },
    canContinue: async (executionId: string) => { await refreshWorktrees(); return agents.canContinue(executionId) }
  }
  registerTerminalIpc(ipc, sessions, agentApi)
  return { sessions, agents, ready: closeInterrupted(bus, activeId()) }
}

/** Aceita apenas sinal da conversa Claude associada à sessão do terminal indicada pela rota. */
export function reportClaudeStatus(sessions: Pick<TerminalSessions, 'liveAgentSessions' | 'hookConversationId' | 'reportActivity'>, projectId: string, terminalSessionId: string, body: Record<string, unknown>, now: () => string = () => new Date().toISOString()): boolean {
  const session = sessions.liveAgentSessions(projectId).find((item) => item.sessionId === terminalSessionId && item.agent === 'claude-code')
  const signal = signalFromClaudeHook(body, now)
  if (!session || !signal || signal.sessionId !== sessions.hookConversationId(terminalSessionId)) return false
  sessions.reportActivity({ ...signal, sessionId: session.sessionId, source: 'hook' } satisfies ActivitySignal)
  return true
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
