import type { Projection } from '../core/projector'
import type { ProviderId } from '../shared/domain'

const MAX_TIMER_MS = 24 * 60 * 60 * 1000

export interface UsageLimitPauseState {
  pausedAt: string
  resetsAt?: string
  message: string
}

interface TimerEntry { key: string; handle: unknown }

/** Agenda pausas persistidas sem confiar que um timer possa esperar mais de 24 horas. */
export function createUsageLimitPause(deps: {
  now(): Date
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(timer: unknown): void
  onTimer(provider: ProviderId): void | Promise<void>
}): { sync(state: Pick<Projection, 'usageLimits'>): void; stop(): void } {
  const timers = new Map<ProviderId, TimerEntry>()
  const clear = (provider: ProviderId) => {
    const entry = timers.get(provider)
    if (!entry) return
    timers.delete(provider)
    deps.clearTimer(entry.handle)
  }

  const sync = (state: Pick<Projection, 'usageLimits'>) => {
    const limits = state.usageLimits ?? {}
    for (const provider of [...timers.keys()]) {
      const pause = limits[provider]
      if (!pause?.resetsAt || timers.get(provider)?.key !== `${pause.pausedAt}|${pause.resetsAt}`) clear(provider)
    }
    for (const [provider, pause] of Object.entries(limits) as Array<[ProviderId, UsageLimitPauseState | undefined]>) {
      if (!pause?.resetsAt || !Number.isFinite(Date.parse(pause.resetsAt))) continue
      const key = `${pause.pausedAt}|${pause.resetsAt}`
      if (timers.get(provider)?.key === key) continue
      const remaining = Date.parse(pause.resetsAt) - deps.now().getTime()
      const delay = Math.min(MAX_TIMER_MS, Math.max(0, remaining))
      const entry: TimerEntry = { key, handle: undefined }
      entry.handle = deps.setTimer(() => {
        if (timers.get(provider) !== entry) return
        timers.delete(provider)
        void Promise.resolve(deps.onTimer(provider)).catch(() => undefined)
      }, delay)
      timers.set(provider, entry)
    }
  }

  return {
    sync,
    stop: () => { for (const provider of [...timers.keys()]) clear(provider) }
  }
}
