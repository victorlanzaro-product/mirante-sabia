import { describe, expect, it } from 'vitest'
import {
  autonomyModeForPolicy,
  autonomyModeFromMessage,
  autonomyRules,
  formatSquadStatus,
  resolveMiranteIntent,
  type MiranteIntentFacts
} from '../../src/shared/mirante-intent'

const idle: MiranteIntentFacts = {
  hasPendingPlan: false,
  hasPendingApproval: false,
  hasActiveExecution: false,
  hasWorkspace: true,
  hasTask: true,
  selectedAgentRole: 'maestro'
}

describe('Mirante intent router', () => {
  it('maps autonomy phrases to policy effects without touching other rules', () => {
    expect(autonomyRules('autonomous')).toEqual({
      implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow'
    })
    expect(autonomyRules('approval').implementation).toBe('ask')
    expect(autonomyModeForPolicy({ rules: { implementation: 'allow' } } as never)).toBe('autonomous')
    expect(autonomyModeFromMessage('Execute sozinho')).toBe('autonomous')
    expect(autonomyModeFromMessage('Sempre pedir minha aprovação')).toBe('approval')
  })

  it('guides the chief to "Precisa de você" instead of applying a pending plan from chat', () => {
    const facts = { ...idle, hasPendingPlan: true }
    for (const phrase of ['Aplique o plano atual', 'Aplicar o plano', 'Aplicar este plano']) {
      const resolved = resolveMiranteIntent(phrase, facts)
      expect(resolved.kind).toBe('note')
      expect(resolved.reply).toContain('Precisa de você')
      expect(resolved.reply).not.toMatch(/plano aplicado|delegação/i)
    }
  })

  it('opens plan editing when the chief asks to adjust a pending proposal', () => {
    expect(resolveMiranteIntent('Quero ajustar o plano', { ...idle, hasPendingPlan: true }).kind).toBe('edit_plan')
  })

  it('guides the chief to delivery review instead of approving or requesting adjustments from chat', () => {
    const facts = { ...idle, hasPendingApproval: true }
    for (const phrase of ['Aprovar entrega', 'Pode liberar', 'Pedir ajustes', 'Peça ajustes nessa entrega', 'Não aprove ainda']) {
      const resolved = resolveMiranteIntent(phrase, facts)
      expect(resolved.kind).toBe('note')
      expect(resolved.reply).toContain('Precisa de você')
      expect(resolved.reply).toMatch(/revisão da entrega/i)
      expect(resolved.reply).not.toMatch(/entrega aprovada|pedi ajustes|devolveu/i)
    }
  })

  it('pauses active work and shouts only at a focused operational agent', () => {
    expect(resolveMiranteIntent('Pause o fluxo atual', { ...idle, hasActiveExecution: true }).kind).toBe('pause_flow')
    expect(resolveMiranteIntent('Priorize autenticação', {
      ...idle, selectedAgentRole: 'developer', hasTask: true
    }).kind).toBe('shout')
    expect(resolveMiranteIntent('Priorize autenticação', { ...idle, selectedAgentRole: 'maestro' }).kind).not.toBe('shout')
  })

  it('reports squad status and otherwise proposes a mission', () => {
    expect(resolveMiranteIntent('Como está o fluxo?', idle).kind).toBe('status')
    expect(formatSquadStatus({ working: 2, blocked: 1, activeTasks: 3 })).toBe('2 em fluxo, 1 em atenção e 3 tarefas visíveis.')
    expect(resolveMiranteIntent('Crie uma área de membros', { ...idle, hasTask: false }).kind).toBe('propose_plan')
    expect(resolveMiranteIntent('Crie uma área de membros', { ...idle, hasWorkspace: false, hasTask: false }).reply).toContain('workspace')
  })

  it('records a note when no operational command matches', () => {
    expect(resolveMiranteIntent('Considere o prazo da sprint no próximo passo', idle).kind).toBe('note')
  })
})
