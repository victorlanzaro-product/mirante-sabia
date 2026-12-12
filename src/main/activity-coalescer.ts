import type { RuntimeActivity } from '../runtimes/domain'

type Pending = { runId: string; activity: RuntimeActivity; actionCount: number; timer: ReturnType<typeof setTimeout> }

/** Limits persisted activity to one item per agent and 500 ms, retaining the latest item and total tool starts per window. */
export class ActivityCoalescer {
  private readonly lastAt = new Map<string, number>()
  private readonly pending = new Map<string, Pending>()

  constructor(private readonly publish: (agentId: string, activity: RuntimeActivity, actionCount: number) => void, private readonly intervalMs = 500, private readonly now = () => Date.now()) {}

  beginRun(agentId: string): void {
    const pending = this.pending.get(agentId)
    if (pending) {
      clearTimeout(pending.timer)
      this.pending.delete(agentId)
      this.flush(agentId, pending.activity, pending.actionCount)
    }
    this.lastAt.delete(agentId)
  }

  submit(agentId: string, activity: RuntimeActivity): void {
    const actionCount = activity.kind === 'tool_started' ? 1 : 0
    const old = this.pending.get(agentId)
    if (old) {
      if (old.runId !== activity.runId) {
        clearTimeout(old.timer)
        this.pending.delete(agentId)
        this.flush(agentId, old.activity, old.actionCount)
        const delay = Math.max(0, this.intervalMs - (this.now() - (this.lastAt.get(agentId) ?? 0)))
        if (delay === 0) this.flush(agentId, activity, actionCount)
        else {
          const timer = setTimeout(() => this.flushAgent(agentId), delay)
          this.pending.set(agentId, { runId: activity.runId, activity, actionCount, timer })
        }
        return
      }
      clearTimeout(old.timer)
      old.activity = activity
      old.runId = activity.runId
      old.actionCount += actionCount
      old.timer = setTimeout(() => this.flushAgent(agentId), Math.max(0, this.intervalMs - (this.now() - (this.lastAt.get(agentId) ?? 0))))
      return
    }
    const delay = this.intervalMs - (this.now() - (this.lastAt.get(agentId) ?? Number.NEGATIVE_INFINITY))
    if (delay <= 0) { this.flush(agentId, activity, actionCount); return }
    const timer = setTimeout(() => this.flushAgent(agentId), delay)
    this.pending.set(agentId, { runId: activity.runId, activity, actionCount, timer })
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
    this.flush(agentId, pending.activity, pending.actionCount)
  }

  private flush(agentId: string, activity: RuntimeActivity, actionCount: number): void {
    this.lastAt.set(agentId, this.now())
    this.publish(agentId, activity, actionCount)
  }
}
