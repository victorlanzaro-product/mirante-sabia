import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { modelChangeForAgent, modelFieldProps, runtimeChangeForAgent } from '../../src/renderer/src/Inspector'

describe('Inspector runtime edits', () => {
  it('keeps a blur edit attached to the selected agent after switching away from a modeled agent', () => {
    const specialist = { id: 'specialist-1', runtime: 'codex-cli' as const, model: 'modelo-de-exemplo' }
    const reviewer = { id: 'reviewer-2', runtime: 'claude-code' as const, model: undefined }
    const specialistField = modelFieldProps(specialist)
    const reviewerField = modelFieldProps(reviewer)
    expect(specialistField).toEqual({ defaultValue: 'modelo-de-exemplo' })
    expect(reviewerField).toEqual({ defaultValue: '' })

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

describe('Inspector histórico de execução', () => {
  const source = readFileSync('src/renderer/src/Inspector.tsx', 'utf8')

  it('usa os formatadores honestos em vez de tratar ausência como zero ou perfil Claude como não registrado', () => {
    expect(source).toContain('formatExecutionProfile(execution.runtimeProfile)')
    expect(source).toContain('formatExecutionUsage(execution.usage)')
    expect(source).not.toContain('perfil não registrado')
    expect(source).not.toMatch(/usage\.(inputTokens|outputTokens|cachedInputTokens) \?\? 0/)
  })
})
