import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActivityCoalescer } from '../../src/main/activity-coalescer'
import type { RuntimeActivity } from '../../src/runtimes/domain'

const activity = (sequence: number, target = `item-${sequence}`): RuntimeActivity => ({ runId: 'run-a', kind: 'tool_started', tool: 'read', target, sequence })

describe('ActivityCoalescer', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps only the latest activity for an agent inside each 500 ms window', () => {
    vi.useFakeTimers()
    const published: Array<{ activity: RuntimeActivity; actionCount: number }> = []
    const coalescer = new ActivityCoalescer((_agent, activity, actionCount) => published.push({ activity, actionCount }))
    coalescer.submit('dev', activity(1))
    vi.advanceTimersByTime(100)
    coalescer.submit('dev', activity(2))
    vi.advanceTimersByTime(100)
    coalescer.submit('dev', activity(3))
    expect(published.map(({ activity, actionCount }) => [activity.sequence, actionCount])).toEqual([[1, 1]])
    vi.advanceTimersByTime(300)
    expect(published.map(({ activity, actionCount }) => [activity.sequence, actionCount])).toEqual([[1, 1], [3, 2]])
  })

  it('publishes the latest pending activity before its run is finalized', async () => {
    vi.useFakeTimers()
    const published: Array<{ activity: RuntimeActivity; actionCount: number }> = []
    const coalescer = new ActivityCoalescer((_agent, activity, actionCount) => published.push({ activity, actionCount }))
    coalescer.submit('dev', activity(1))
    vi.advanceTimersByTime(10)
    coalescer.submit('dev', activity(2))
    const flushed = coalescer.flushRun('run-a')
    await vi.advanceTimersByTimeAsync(500)
    await flushed
    expect(published.map(({ activity, actionCount }) => [activity.sequence, actionCount])).toEqual([[1, 1], [2, 1]])
  })

  it('flushes pending state and resets the window when a new execution begins', () => {
    vi.useFakeTimers()
    const published: Array<{ runId: string; actionCount: number }> = []
    const coalescer = new ActivityCoalescer((_agent, item, actionCount) => published.push({ runId: item.runId, actionCount }))
    coalescer.submit('dev', { ...activity(1), kind: 'tool_started' })
    coalescer.submit('dev', { ...activity(2), target: 'pending-a', kind: 'tool_started' })
    coalescer.submit('dev', { ...activity(3), runId: 'run-b', kind: 'tool_started' })
    expect(published).toEqual([{ runId: 'run-a', actionCount: 1 }, { runId: 'run-a', actionCount: 1 }])
    vi.advanceTimersByTime(500)
    expect(published.at(-1)).toEqual({ runId: 'run-b', actionCount: 1 })
  })
})
