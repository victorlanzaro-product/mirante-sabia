import { describe, expect, it } from 'vitest'
import {
  autonomyModeForPolicy,
  autonomyModeFromMessage,
  autonomyRules,
  formatSquadStatus,
  resolveMaestroIntent,
  type MaestroIntentFacts
} from '../../src/shared/maestro-intent'

const idle: MaestroIntentFacts = {
  hasPendingPlan: false,
  hasPendingApproval: false,
  hasActiveExecution: false,
  hasWorkspace: true,
  hasTask: true,
  selectedAgentRole: 'maestro'
}

describe('Maestro intent router', () => {
  it('maps autonomy phrases to policy effects without touching other rules', () => {
    expect(autonomyRules('autonomous')).toEqual({
      implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow'
    })
    expect(autonomyRules('approval').implementation).toBe('ask')
    expect(autonomyModeForPolicy({ rules: { implementation: 'allow' } } as never)).toBe('autonomous')
    expect(autonomyModeFromMessage('Execute sozinho')).toBe('autonomous')
    expect(autonomyModeFromMessage('Sempre pedir minha aprovação')).toBe('approval')
  })

  it('routes confirmation of a pending plan before treating the text as a new mission', () => {
    const facts = { ...idle, hasPendingPlan: true }
    expect(resolveMaestroIntent('Aplique o plano atual', facts).kind).toBe('apply_plan')
    expect(resolveMaestroIntent('Aplicar este plano', facts).reply).toContain('Plano aplicado')
  })

  it('opens plan editing when the chief asks to adjust a pending proposal', () => {
    expect(resolveMaestroIntent('Quero ajustar o plano', { ...idle, hasPendingPlan: true }).kind).toBe('edit_plan')
  })

  it('approves or returns a human gate from chat', () => {
    expect(resolveMaestroIntent('Aprovar entrega', { ...idle, hasPendingApproval: true }).kind).toBe('approve_delivery')
    expect(resolveMaestroIntent('Peça ajustes nessa entrega', { ...idle, hasPendingApproval: true }).kind).toBe('request_adjustments')
  })

  it('pauses active work and shouts only at a focused operational agent', () => {
    expect(resolveMaestroIntent('Pause o fluxo atual', { ...idle, hasActiveExecution: true }).kind).toBe('pause_flow')
    expect(resolveMaestroIntent('Priorize autenticação', {
      ...idle, selectedAgentRole: 'developer', hasTask: true
    }).kind).toBe('shout')
    expect(resolveMaestroIntent('Priorize autenticação', { ...idle, selectedAgentRole: 'maestro' }).kind).not.toBe('shout')
  })

  it('reports squad status and otherwise proposes a mission', () => {
    expect(resolveMaestroIntent('Como está o fluxo?', idle).kind).toBe('status')
    expect(formatSquadStatus({ working: 2, blocked: 1, activeTasks: 3 })).toBe('2 em fluxo, 1 em atenção e 3 tarefas visíveis.')
    expect(resolveMaestroIntent('Crie uma área de membros', { ...idle, hasTask: false }).kind).toBe('propose_plan')
    expect(resolveMaestroIntent('Crie uma área de membros', { ...idle, hasWorkspace: false, hasTask: false }).reply).toContain('workspace')
  })

  it('records a note when no operational command matches', () => {
    expect(resolveMaestroIntent('Considere o prazo da sprint no próximo passo', idle).kind).toBe('note')
  })
})
