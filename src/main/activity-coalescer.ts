import type { RuntimeActivity } from '../runtimes/domain'

type Pending = { runId: string; activity: RuntimeActivity; timer: ReturnType<typeof setTimeout> }

/** Limits persisted activity to one item per agent and 500 ms, retaining the latest item in each window. */
export class ActivityCoalescer {
  private readonly lastAt = new Map<string, number>()
  private readonly pending = new Map<string, Pending>()

  constructor(private readonly publish: (agentId: string, activity: RuntimeActivity) => void, private readonly intervalMs = 500, private readonly now = () => Date.now()) {}

  submit(agentId: string, activity: RuntimeActivity): void {
    const old = this.pending.get(agentId)
    if (old) {
      clearTimeout(old.timer)
      old.activity = activity
      old.runId = activity.runId
      old.timer = setTimeout(() => this.flushAgent(agentId), Math.max(0, this.intervalMs - (this.now() - (this.lastAt.get(agentId) ?? 0))))
      return
    }
    const delay = this.intervalMs - (this.now() - (this.lastAt.get(agentId) ?? Number.NEGATIVE_INFINITY))
    if (delay <= 0) { this.flush(agentId, activity); return }
    const timer = setTimeout(() => this.flushAgent(agentId), delay)
    this.pending.set(agentId, { runId: activity.runId, activity, timer })
  }

  async flushRun(runId: string): Promise<void> {
    while ([...this.pending.values()].some((pending) => pending.runId === runId)) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.intervalMs))
    }
  }

  private flushAgent(agentId: string): void {
    const pending = this.pending.get(agentId)
    if (!pending) return
    this.pending.delete(agentId)
    this.flush(agentId, pending.activity)
  }

  private flush(agentId: string, activity: RuntimeActivity): void {
    this.lastAt.set(agentId, this.now())
    this.publish(agentId, activity)
  }
}
