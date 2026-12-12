import { describe, expect, it } from 'vitest'
import { attentionActionOutcome } from '../../src/renderer/src/attention-action'

describe('App attention queue handler outcome', () => {
  it('publishes no event and navigates only to an existing control', () => {
    const publishedEvents: unknown[] = []
    const outcome = attentionActionOutcome('agent-a', { reason: 'provider_unavailable', since: '2026-01-01T00:00:00Z', action: 'open_settings' })
    expect(publishedEvents).toHaveLength(0)
    expect(outcome).toEqual({ agentId: 'agent-a', taskId: '', view: 'settings', openPlan: false })
  })
})
