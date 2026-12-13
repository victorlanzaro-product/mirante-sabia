import { randomUUID } from 'node:crypto'
import { EventBus } from '../core/event-bus'
import { projectScope } from './project-context'
import type { PolicyAction, PolicyConfig, PolicyDecision, PolicyEffect, ResourceLimits } from '../shared/domain'

export const defaultPolicyRules: Record<PolicyAction, PolicyEffect> = {
  planning: 'allow', consultation: 'allow', implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask'
}
export const defaultResourceLimits: ResourceLimits = { timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 }

export async function configurePolicy(bus: EventBus, rawRules: Partial<Record<PolicyAction, PolicyEffect>>, rawLimits?: Partial<ResourceLimits>, requestedProjectId?: string): Promise<PolicyConfig> {
  const { projectId, projection, emit } = projectScope(bus, requestedProjectId)
  const state = await projection(bus)
  const policyId = `policy:${projectId}`
  const current = state.policies[policyId]?.rules ?? defaultPolicyRules
  const rules = { ...current }
  for (const [action, effect] of Object.entries(rawRules ?? {})) {
    if (!(action in defaultPolicyRules)) throw new Error(`Unknown policy action: ${action}`)
    if (effect !== 'allow' && effect !== 'ask' && effect !== 'deny') throw new Error(`Invalid policy effect for ${action}.`)
    rules[action as PolicyAction] = effect
  }
  const limits = { ...(state.policies[policyId]?.limits ?? defaultResourceLimits), ...(rawLimits ?? {}) }
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isInteger(value) || value < 1) throw new Error(`Invalid resource limit for ${key}.`)
  }
  if (limits.timeoutMinutes > 240 || limits.maxConcurrentExecutions > 20 || limits.consecutiveFailureLimit > 20) throw new Error('Resource limit exceeds the supported maximum.')
  const policy: PolicyConfig = { id: policyId, projectId, rules, limits, updatedAt: new Date().toISOString() }
  await emit(bus, 'policy.configured', 'human', { policy }, policyId)
  return policy
}

export async function getResourceLimits(bus: EventBus, requestedProjectId?: string): Promise<ResourceLimits> {
  const { projectId, projection } = projectScope(bus, requestedProjectId)
  const state = await projection(bus)
  return state.policies[`policy:${projectId}`]?.limits ?? defaultResourceLimits
}

export async function enforceResourceLimits(bus: EventBus, input: { action: PolicyAction; actorId: string; resourceId?: string; requestedExecutions?: number }, requestedProjectId?: string): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, requestedProjectId)
  const state = await projection(bus)
  const limits = state.policies[`policy:${projectId}`]?.limits ?? defaultResourceLimits
  const active = Object.values(state.executions).filter((execution) => ['queued', 'starting', 'running'].includes(execution.status)).length
  const requested = input.requestedExecutions ?? 1
  let reason: string | undefined
  if (active + requested > limits.maxConcurrentExecutions) reason = `Limite de ${limits.maxConcurrentExecutions} execuções simultâneas atingido.`
  const terminalImplementations = Object.values(state.executions)
    .filter((execution) => execution.kind === 'implementation' && ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(execution.status))
    .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
  const failures = terminalImplementations.slice(0, limits.consecutiveFailureLimit)
  if (!reason && failures.length === limits.consecutiveFailureLimit && failures.every((execution) => execution.status !== 'succeeded')) {
    reason = `Circuit breaker aberto após ${limits.consecutiveFailureLimit} falhas consecutivas de implementação.`
  }
  if (!reason) return
  const decision: PolicyDecision = {
    id: randomUUID(), projectId, action: input.action, effect: 'deny', allowed: false, actorId: input.actorId,
    ...(input.resourceId ? { resourceId: input.resourceId } : {}), reason, occurredAt: new Date().toISOString()
  }
  await emit(bus, 'policy.evaluated', input.actorId, { decision }, `limit:${input.action}:${input.resourceId ?? projectId}`)
  throw new Error(reason)
}

export async function evaluatePolicy(bus: EventBus, input: { action: PolicyAction; actorId: string; resourceId?: string; humanConfirmed?: boolean }, requestedProjectId?: string): Promise<PolicyDecision> {
  const { projectId, projection, emit } = projectScope(bus, requestedProjectId)
  const state = await projection(bus)
  const effect = state.policies[`policy:${projectId}`]?.rules[input.action] ?? defaultPolicyRules[input.action]
  const allowed = effect === 'allow' || (effect === 'ask' && input.humanConfirmed === true)
  const reason = effect === 'allow' ? 'Permitido pela política do projeto.' : effect === 'ask' && allowed ? 'Confirmado explicitamente pelo operador.' : effect === 'ask' ? 'Confirmação humana necessária.' : 'Negado pela política do projeto.'
  const decision: PolicyDecision = {
    id: randomUUID(), projectId, action: input.action, effect, allowed, actorId: input.actorId,
    ...(input.resourceId ? { resourceId: input.resourceId } : {}), reason, occurredAt: new Date().toISOString()
  }
  await emit(bus, 'policy.evaluated', input.actorId, { decision }, `policy:${input.action}:${input.resourceId ?? projectId}`)
  if (!allowed) throw new Error(reason)
  return decision
}
