import type { SessionActivity, WaitingKind } from '../../shared/domain'
import type { TerminalEvent } from './terminal-sessions'

export type { SessionActivity, WaitingKind } from '../../shared/domain'

export interface ActivitySignal {
  sessionId: string
  state: Exclude<SessionActivity, 'closed'>
  kind?: WaitingKind
  source: 'hook' | 'osc'
  at: string
}

interface ActivitySession { projectId: string; worktreeId: string }
interface CurrentActivity { state: SessionActivity; kind?: WaitingKind; since: string }

const states = new Set<SessionActivity>(['working', 'waiting', 'turn_done', 'closed'])
const waitingKinds = new Set<WaitingKind>(['permission', 'question', 'auth'])

export function createSessionActivity(deps: { publish(event: TerminalEvent): void; now(): string; staleMs?: number }) {
  const sessions = new Map<string, ActivitySession>()
  const currentBySession = new Map<string, CurrentActivity>()

  function opened(sessionId: string, projectId: string, worktreeId: string): void {
    sessions.set(sessionId, { projectId, worktreeId })
  }

  function report(signal: ActivitySignal): void {
    const session = sessions.get(signal.sessionId)
    const state: string = signal.state
    if (!session || !states.has(state as SessionActivity) || state === 'closed' || !['hook', 'osc'].includes(signal.source)) return
    if (!Number.isFinite(Date.parse(signal.at))) return
    if (signal.kind !== undefined && !waitingKinds.has(signal.kind)) return
    const kind = signal.state === 'waiting' ? signal.kind : undefined
    const previous = currentBySession.get(signal.sessionId)
    if (previous?.state === 'closed' || (previous && Date.parse(signal.at) < Date.parse(previous.since))) return
    if (previous?.state === signal.state && previous.kind === kind) return

    currentBySession.set(signal.sessionId, { state: signal.state, ...(kind ? { kind } : {}), since: signal.at })
    deps.publish({
      type: 'terminal.activity.changed', projectId: session.projectId,
      payload: { sessionId: signal.sessionId, worktreeId: session.worktreeId, state: signal.state, ...(kind ? { kind } : {}), at: signal.at }
    })
  }

  function current(sessionId: string): CurrentActivity | undefined {
    const item = currentBySession.get(sessionId)
    return item ? { ...item } : undefined
  }

  function closed(sessionId: string): void {
    const session = sessions.get(sessionId)
    if (!session || currentBySession.get(sessionId)?.state === 'closed') return
    const at = deps.now()
    currentBySession.set(sessionId, { state: 'closed', since: at })
    deps.publish({ type: 'terminal.activity.changed', projectId: session.projectId, payload: { sessionId, worktreeId: session.worktreeId, state: 'closed', at } })
  }

  function forget(sessionId: string): void {
    sessions.delete(sessionId)
    currentBySession.delete(sessionId)
  }

  return { opened, report, current, closed, forget }
}
