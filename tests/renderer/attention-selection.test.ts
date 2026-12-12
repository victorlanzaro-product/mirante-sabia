import { describe, expect, it } from 'vitest'
import { attentionSelection } from '../../src/renderer/src/attention-selection'

describe('attention queue selection', () => {
  it('replaces agent A and its task with B and clears A task when B has none', () => {
    let selected = attentionSelection('agent-A', 'task-A')
    expect(selected).toEqual({ agentId: 'agent-A', taskId: 'task-A' })
    selected = attentionSelection('agent-B')
    expect(selected).toEqual({ agentId: 'agent-B', taskId: '' })
  })
})
