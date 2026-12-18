import { describe, expect, it } from 'vitest'
import { autonomyModeForPolicy, autonomyModeFromMessage, autonomyRules } from '../../src/shared/mirante-intent'

describe('modo de autonomia', () => {
  it('maps autonomy phrases to policy effects without touching other rules', () => {
    expect(autonomyRules('autonomous')).toEqual({
      implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow'
    })
    expect(autonomyRules('approval').implementation).toBe('ask')
    expect(autonomyModeForPolicy({ rules: { implementation: 'allow' } } as never)).toBe('autonomous')
    expect(autonomyModeFromMessage('Execute sozinho')).toBe('autonomous')
    expect(autonomyModeFromMessage('Sempre pedir minha aprovação')).toBe('approval')
  })
})
