import { describe, expect, it, vi } from 'vitest'
import { handleAttentionAction } from '../../src/renderer/src/attention-action'

describe('App attention queue handler', () => {
  it('selects agent and task, opens settings and invokes only UI callbacks', () => {
    const ui = {
      selectAgent: vi.fn(), showInspector: vi.fn(), selectTask: vi.fn(),
      openPlan: vi.fn(), navigate: vi.fn()
    }
    handleAttentionAction('agent-a', { reason: 'provider_unavailable', since: '2026-01-01T00:00:00Z', action: 'open_settings', taskId: 'task-a' }, ui)
    expect(ui.selectAgent.mock.calls).toEqual([['agent-a']])
    expect(ui.showInspector.mock.calls).toEqual([[]])
    expect(ui.selectTask.mock.calls).toEqual([['task-a']])
    expect(ui.navigate.mock.calls).toEqual([['settings']])
    expect(ui.openPlan).not.toHaveBeenCalled()
  })
})
