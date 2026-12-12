import { describe, expect, it } from 'vitest'
import { modelChangeForAgent, modelFieldProps, runtimeChangeForAgent } from '../../src/renderer/src/Inspector'

describe('Inspector runtime edits', () => {
  it('keeps a blur edit attached to the selected agent after switching away from a modeled agent', () => {
    const specialist = { id: 'specialist-1', runtime: 'codex-cli' as const, model: 'modelo-de-exemplo' }
    const reviewer = { id: 'reviewer-2', runtime: 'claude-code' as const, model: undefined }
    const specialistField = modelFieldProps(specialist)
    const reviewerField = modelFieldProps(reviewer)
    expect(specialistField).toEqual({ key: 'specialist-1', defaultValue: 'modelo-de-exemplo' })
    expect(reviewerField).toEqual({ key: 'reviewer-2', defaultValue: '' })

    const writes: unknown[] = []
    const change = modelChangeForAgent(reviewer, 'modelo-do-reviewer')
    if (change) writes.push(change)
    expect(writes).toEqual([{ agentId: 'reviewer-2', provider: 'claude-code', model: 'modelo-do-reviewer' }])
    expect(modelChangeForAgent(specialist, 'modelo-de-exemplo')).toBeUndefined()
  })

  it('clears the model override when changing providers', () => {
    expect(runtimeChangeForAgent({ id: 'specialist-1' }, 'claude-code')).toEqual({ agentId: 'specialist-1', provider: 'claude-code', model: undefined })
  })
})
