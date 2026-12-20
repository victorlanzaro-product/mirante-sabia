import { describe, expect, it, vi } from 'vitest'
import { createUsageLimitPause } from '../../src/main/usage-limit-pause'
import type { Projection } from '../../src/core/projector'

const projection = (usageLimits: Projection['usageLimits']): Projection => ({
  projects: {}, specialists: {}, agents: {}, connections: {}, tasks: {}, executions: {}, evidence: {}, permissions: {}, approvals: {},
  contexts: {}, artifacts: {}, messages: {}, plans: {}, policies: {}, policyDecisions: {}, usageLimits, events: [], seenEventIds: {}
})

describe('createUsageLimitPause', () => {
  it('limits a timer to 24 hours, rereads the pause, and rearms while time remains', async () => {
    let now = new Date('2026-12-20T12:00:00.000Z')
    const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = []
    let pause: ReturnType<typeof createUsageLimitPause>
    const onTimer = vi.fn(() => pause.sync(projection({ 'codex-cli': { pausedAt: '2026-12-20T11:59:00.000Z', resetsAt: '2026-12-22T13:00:00.000Z', message: 'limite atingido' } })))
    pause = createUsageLimitPause({
      now: () => now,
      setTimer: (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer },
      clearTimer: (timer) => { (timer as typeof timers[number]).cleared = true },
      onTimer
    })
    const pausedAt = '2026-12-20T11:59:00.000Z'
    const resetsAt = '2026-12-22T13:00:00.000Z'
    pause.sync(projection({ 'codex-cli': { pausedAt, resetsAt, message: 'limite atingido' } }))
    expect(timers[0].ms).toBe(24 * 60 * 60 * 1000)
    now = new Date('2026-12-21T12:00:00.000Z')
    timers[0].fn()
    await vi.waitFor(() => expect(timers).toHaveLength(2))
    expect(onTimer).toHaveBeenCalledWith('codex-cli')
    expect(onTimer).toHaveBeenCalledTimes(1)
    expect(timers[1].ms).toBe(24 * 60 * 60 * 1000)
    pause.stop()
    expect(timers[1].cleared).toBe(true)
  })

  it('does not schedule without a reset time and clears timers when the pause disappears', () => {
    const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = []
    const pause = createUsageLimitPause({
      now: () => new Date('2026-12-20T12:00:00.000Z'),
      setTimer: (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer },
      clearTimer: (timer) => { (timer as typeof timers[number]).cleared = true },
      onTimer: vi.fn()
    })
    pause.sync(projection({ 'codex-cli': { pausedAt: '2026-12-20T12:00:00.000Z', message: 'sem previsão' } }))
    expect(timers).toHaveLength(0)
    pause.sync(projection({ 'codex-cli': { pausedAt: '2026-12-20T12:00:00.000Z', resetsAt: '2026-12-20T13:00:00.000Z', message: 'limite' } }))
    pause.sync(projection({}))
    expect(timers[0].cleared).toBe(true)
    pause.stop()
  })
})
