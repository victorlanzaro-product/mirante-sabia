import type { PolicyAction, PolicyConfig, PolicyEffect } from './domain'

export type AutonomyMode = 'autonomous' | 'approval'

export function normalizeIntentText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function autonomyRules(mode: AutonomyMode): Partial<Record<PolicyAction, PolicyEffect>> {
  const effect: PolicyEffect = mode === 'autonomous' ? 'allow' : 'ask'
  return { implementation: effect, batch_dispatch: effect, integration: effect, plan_apply: effect }
}

export function autonomyModeForPolicy(current?: Pick<PolicyConfig, 'rules'>): AutonomyMode {
  return current?.rules.implementation === 'allow' ? 'autonomous' : 'approval'
}

export function autonomyModeFromMessage(value: string): AutonomyMode | undefined {
  const text = normalizeIntentText(value)
  if (/(modo|agir|execut|rodar|operar).*(sozinh|autonom|automatic)/.test(text) || /^(sozinh|autonom|automatic)/.test(text)) return 'autonomous'
  if (/(modo|agir|execut|rodar|operar).*(aprov|confirm)/.test(text) || /(sempre|precis).*(aprov|confirm)/.test(text)) return 'approval'
  return undefined
}
