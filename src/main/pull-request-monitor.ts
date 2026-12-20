import type { DomainEvent } from '../shared/domain'

export type PullRequestMonitorResult = 'pending' | 'settled' | 'done'
export interface PullRequestMonitorItem { projectId: string; executionId: string }
export interface PullRequestMonitorDeps {
  list: () => Promise<PullRequestMonitorItem[]>
  check: (item: PullRequestMonitorItem) => Promise<PullRequestMonitorResult>
  schedule?: typeof setTimeout
  now?: () => number
}

const PENDING_INTERVAL = 60_000
const SETTLED_INTERVAL = 5 * 60_000
const MAX_ERROR_INTERVAL = 15 * 60_000
const MIN_NUDGE_INTERVAL = 30_000

export function createPullRequestMonitor(deps: PullRequestMonitorDeps) {
  const now = deps.now ?? Date.now
  const schedule = deps.schedule ?? setTimeout
  let started = false
  let stopped = false
  let running = false
  let nudgePending = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let timerAt: number | undefined
  let lastQueryAt: number | undefined
  let interval = SETTLED_INTERVAL
  let errorInterval = 0

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    timerAt = undefined
  }
  const scheduleAt = (at: number) => {
    if (stopped || !started || (timer !== undefined && timerAt !== undefined && timerAt <= at)) return
    clearTimer()
    timerAt = at
    timer = schedule(() => { timer = undefined; timerAt = undefined; void tick() }, Math.max(0, at - now()))
  }

  const tick = async () => {
    if (stopped || running) return
    clearTimer()
    running = true
    nudgePending = false
    let failed = false
    let pending = false
    let hasOpen = false
    try {
      const items = await deps.list()
      for (const item of items) {
        if (stopped) break
        lastQueryAt = now()
        try {
          const result = await deps.check(item)
          if (result !== 'done') hasOpen = true
          if (result === 'pending') pending = true
        } catch { failed = true }
      }
    } catch { failed = true }
    running = false
    if (stopped) return

    const base = pending ? PENDING_INTERVAL : interval
    if (failed) errorInterval = Math.min(MAX_ERROR_INTERVAL, Math.max(errorInterval, base) * 2)
    else {
      errorInterval = 0
      interval = pending ? PENDING_INTERVAL : SETTLED_INTERVAL
    }
    const retry = failed || hasOpen || nudgePending
    if (!retry) return
    const standardAt = now() + (errorInterval || interval)
    let nextAt = standardAt
    if (nudgePending) {
      const nudgeAt = lastQueryAt === undefined ? now() : lastQueryAt + MIN_NUDGE_INTERVAL
      nextAt = errorInterval ? Math.max(standardAt, nudgeAt) : Math.min(standardAt, nudgeAt)
    }
    scheduleAt(nextAt)
  }

  return {
    start() {
      if (started || stopped) return
      started = true
      scheduleAt(now())
    },
    nudge() {
      if (!started || stopped) return
      nudgePending = true
      if (running) return
      const earliest = lastQueryAt === undefined ? now() : lastQueryAt + MIN_NUDGE_INTERVAL
      const due = errorInterval ? Math.max(earliest, now() + errorInterval) : earliest
      scheduleAt(due)
    },
    stop() {
      stopped = true
      clearTimer()
    }
  }
}

export function subscribePullRequestMonitorEvents(
  bus: { subscribe(listener: (event: DomainEvent) => void): () => void },
  monitor: { nudge(): void }
): () => void {
  return bus.subscribe((event) => {
    if (event.type === 'execution.pull_request.opened' || event.type === 'execution.pull_request.commit_added') monitor.nudge()
  })
}
