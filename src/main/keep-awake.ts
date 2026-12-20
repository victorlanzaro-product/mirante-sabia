import { projectEvents } from '../core/projector'
import type { DomainEvent } from '../shared/domain'

const LIVE_EXECUTION_STATUSES = new Set(['queued', 'starting', 'running'])
const MAX_SESSION_SIGNAL_AGE_MS = 30 * 60 * 1000

export interface PowerBlocker {
  start(type: 'prevent-app-suspension'): number
  stop(id: number): void
  isStarted(id: number): boolean
}
export interface WorkingCounts {
  liveExecutions: number
  workingSessions: number
}

export function agentsWorking(input: WorkingCounts): boolean {
  return input.liveExecutions > 0 || input.workingSessions > 0
}

function latestTerminalStates(events: readonly DomainEvent[]): Map<string, { state: string; at: number }> {
  const sessions = new Map<string, { state: string; at: number }>()
  for (const item of events) {
    if (item.type === 'terminal.activity.changed') {
      const payload = item.payload as { sessionId?: unknown; state?: unknown; at?: unknown }
      if (typeof payload.sessionId !== 'string' || typeof payload.state !== 'string') continue
      sessions.set(payload.sessionId, { state: payload.state, at: typeof payload.at === 'string' ? Date.parse(payload.at) : Number.NaN })
    } else if (item.type === 'terminal.closed') {
      const payload = item.payload as { sessionId?: unknown; closedAt?: unknown }
      if (typeof payload.sessionId !== 'string') continue
      sessions.set(payload.sessionId, { state: 'closed', at: typeof payload.closedAt === 'string' ? Date.parse(payload.closedAt) : Number.NaN })
    }
  }
  return sessions
}

/** Deriva atividade do log persistido, sem guardar texto de agente nem depender da janela ativa. */
export function workingCounts(events: readonly DomainEvent[], now = Date.now()): WorkingCounts {
  const state = projectEvents([...events])
  const pendingPermissions = new Set(Object.values(state.permissions)
    .filter((permission) => permission.status === 'pending')
    .map((permission) => permission.executionId))
  const pendingApprovals = new Set(Object.values(state.approvals)
    .filter((approval) => approval.status === 'pending')
    .map((approval) => approval.executionId))
  const liveExecutions = Object.values(state.executions).filter((execution) => {
    if (!LIVE_EXECUTION_STATUSES.has(execution.status)) return false
    if (pendingPermissions.has(execution.id) || pendingApprovals.has(execution.id)) return false
    return state.tasks[execution.taskId]?.status !== 'awaiting_human'
  }).length

  const sessions = latestTerminalStates(events)
  const workingSessions = [...sessions.values()].filter(({ state: activity, at }) => {
    const age = now - at
    return activity === 'working' && Number.isFinite(at) && age >= 0 && age <= MAX_SESSION_SIGNAL_AGE_MS
  }).length
  return { liveExecutions, workingSessions }
}

export function createKeepAwake(deps: {
  blocker: PowerBlocker
  enabled(): boolean
  warn(message: string, error?: unknown): void
}): { update(working: boolean): void; stop(): void; held(): boolean } {
  let blockerId: number | undefined
  const warn = (message: string, error?: unknown) => {
    try { deps.warn(message, error) } catch { /* logging cannot break quit or state changes */ }
  }
  const stop = () => {
    const id = blockerId
    blockerId = undefined
    if (id === undefined) return
    try { deps.blocker.stop(id) } catch (error) { warn('Não foi possível liberar o bloqueio de suspensão.', error) }
  }
  const held = () => {
    if (blockerId === undefined) return false
    try { return deps.blocker.isStarted(blockerId) } catch { return false }
  }

  return {
    update(working) {
      if (!working || !deps.enabled()) {
        stop()
        return
      }
      if (blockerId !== undefined) {
        const existingId = blockerId
        try {
          if (deps.blocker.isStarted(existingId)) return
          blockerId = undefined
        } catch (error) {
          blockerId = undefined
          try { deps.blocker.stop(existingId) } catch (stopError) { warn('Não foi possível liberar o bloqueio de suspensão.', stopError) }
          warn('Não foi possível conferir o bloqueio de suspensão.', error)
        }
      }
      let id: number
      try {
        id = deps.blocker.start('prevent-app-suspension')
      } catch (error) {
        warn('Não foi possível manter o app acordado durante o trabalho.', error)
        return
      }
      try {
        if (!deps.blocker.isStarted(id)) {
          warn('O sistema não iniciou o bloqueio de suspensão.')
          return
        }
        blockerId = id
      } catch (error) {
        try { deps.blocker.stop(id) } catch (stopError) { warn('Não foi possível liberar o bloqueio de suspensão.', stopError) }
        warn('Não foi possível confirmar o bloqueio de suspensão.', error)
      }
    },
    stop,
    held
  }
}

export function registerKeepAwakeShutdown(
  on: (event: 'before-quit' | 'will-quit', listener: () => void) => unknown,
  manager: { stop(): void }
): void {
  on('before-quit', () => manager.stop())
  on('will-quit', () => manager.stop())
}

export function countProjectWork(eventsByProject: readonly (readonly DomainEvent[])[], now = Date.now()): WorkingCounts {
  return eventsByProject.reduce<WorkingCounts>((total, events) => {
    const next = workingCounts(events, now)
    return { liveExecutions: total.liveExecutions + next.liveExecutions, workingSessions: total.workingSessions + next.workingSessions }
  }, { liveExecutions: 0, workingSessions: 0 })
}

/** Instante em que o sinal working mais próximo passa dos 30 minutos sem renovação. */
export function nextSessionExpiry(eventsByProject: readonly (readonly DomainEvent[])[], now = Date.now()): number | undefined {
  const expiries = eventsByProject.flatMap((events) => [...latestTerminalStates(events).values()]
    .filter(({ state, at }) => state === 'working' && Number.isFinite(at) && now - at >= 0 && now - at <= MAX_SESSION_SIGNAL_AGE_MS)
    .map(({ at }) => at + MAX_SESSION_SIGNAL_AGE_MS + 1))
  const next = Math.min(...expiries)
  return Number.isFinite(next) ? next : undefined
}
