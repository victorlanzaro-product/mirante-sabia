import type { DomainEvent } from '../../shared/domain'
import { projectEvents } from '../../core/projector'

export type AttentionReason = 'gate' | 'plan' | 'failed' | 'timed_out' | 'provider_unavailable' | 'missing_profile' | 'blocked'
export type AttentionAction = 'decide' | 'review_plan' | 'view_error' | 'open_settings' | 'view_block'
export interface NeedsYou { reason: AttentionReason; since: string; action: AttentionAction; taskId?: string; executionId?: string; approvalId?: string; planId?: string; detail?: string }

const priority: Record<AttentionReason, number> = { gate: 0, plan: 1, failed: 2, timed_out: 2, provider_unavailable: 3, missing_profile: 3, blocked: 4 }
const messageFor: Record<AttentionReason, string> = {
  gate: 'aprovação de entrega pendente', plan: 'plano proposto aguardando decisão', failed: 'execução falhou', timed_out: 'execução expirou',
  provider_unavailable: 'provider indisponível', missing_profile: 'sem perfil para o provider', blocked: 'agente bloqueado'
}

/** Pure, replayable attention projection; the event log is its only input. */
export function projectAttention(events: DomainEvent[]): Record<string, NeedsYou> {
  const state = projectEvents(events)
  const candidates: Array<{ agentId: string; value: NeedsYou }> = []
  for (const approval of Object.values(state.approvals).filter((item) => item.status === 'pending')) {
    const task = state.tasks[approval.taskId]
    const agentId = task?.assigneeId ?? approval.requestedBy
    candidates.push({ agentId, value: { reason: 'gate', since: approval.requestedAt, action: 'decide', taskId: approval.taskId, approvalId: approval.id } })
  }
  for (const plan of Object.values(state.plans).filter((item) => item.status === 'proposed')) {
    const agentId = events.find((event) => event.type === 'plan.proposed' && (event.payload as { plan?: { id?: string } }).plan?.id === plan.id)?.actorId ?? 'maestro'
    candidates.push({ agentId, value: { reason: 'plan', since: plan.createdAt, action: 'review_plan', planId: plan.id } })
  }
  for (const execution of Object.values(state.executions)) {
    if (execution.status === 'failed' || execution.status === 'timed_out') {
      const createdIndex = events.findIndex((event) => event.type === 'execution.created' && (event.payload as { execution?: { id?: string } }).execution?.id === execution.id)
      const recovered = Object.values(state.executions).some((later) => later.agentId === execution.agentId && later.id !== execution.id && later.status === 'succeeded' && (() => {
        const laterIndex = events.findIndex((event) => event.type === 'execution.created' && (event.payload as { execution?: { id?: string } }).execution?.id === later.id)
        const succeededIndex = events.findIndex((event) => event.type === 'execution.succeeded' && (event.payload as { executionId?: string }).executionId === later.id)
        return laterIndex > createdIndex && succeededIndex > laterIndex
      })())
      if (recovered) continue
      candidates.push({ agentId: execution.agentId, value: { reason: execution.status, since: execution.finishedAt ?? execution.startedAt ?? '', action: 'view_error', taskId: execution.taskId, executionId: execution.id, detail: execution.error } })
    }
  }
  for (const decision of Object.values(state.policyDecisions).filter((item) => !item.allowed)) {
    const text = decision.reason.toLowerCase()
    const reason: AttentionReason | undefined = /indispon|unavailable/.test(text) ? 'provider_unavailable' : /perfil|profile/.test(text) ? 'missing_profile' : undefined
    if (!reason || !decision.resourceId) continue
    const decisionIndex = events.findIndex((event) => event.type === 'policy.evaluated' && (event.payload as { decision?: { id?: string } }).decision?.id === decision.id)
    const later = events.slice(decisionIndex + 1)
    const runtimeChange = [...later].reverse().find((event) => event.type === 'agent.runtime.changed' && (event.payload as { agentId?: string }).agentId === decision.resourceId)
    const agent = state.agents[decision.resourceId]
    const provider = runtimeChange ? (runtimeChange.payload as { provider?: string }).provider : agent?.runtime
    const project = state.projects[decision.projectId]
    const configured = provider === 'codex-cli' ? project?.runtimeProfiles?.['codex-cli'] ?? project?.runtimeProfile : project?.runtimeProfiles?.[provider as keyof typeof project.runtimeProfiles]
    const profileSelected = later.some((event) => event.type === 'project.runtime.profile.selected' && (event.payload as { provider?: string; profile?: string }).provider === provider && Boolean((event.payload as { profile?: string }).profile))
    const recovered = later.some((created, index) => {
      if (created.type !== 'execution.created') return false
      const execution = (created.payload as { execution?: { id?: string; agentId?: string } }).execution
      const executionId = execution?.id
      if (execution?.agentId !== decision.resourceId || !executionId) return false
      const started = later.findIndex((event, after) => after > index && event.type === 'execution.started' && (event.payload as { executionId?: string }).executionId === executionId)
      const succeeded = later.findIndex((event, after) => after > started && event.type === 'execution.succeeded' && (event.payload as { executionId?: string }).executionId === executionId)
      return started >= 0 && succeeded > started
    })
    if (profileSelected || recovered || (reason === 'missing_profile' && configured)) continue
    if (runtimeChange) {
      if (configured) continue
      candidates.push({ agentId: decision.resourceId, value: { reason: 'missing_profile', since: runtimeChange.occurredAt, action: 'open_settings', detail: `Sem perfil para ${provider ?? 'provider selecionado'}` } })
      continue
    }
    candidates.push({ agentId: decision.resourceId, value: { reason, since: decision.occurredAt, action: 'open_settings', detail: decision.reason } })
  }
  for (const agent of Object.values(state.agents).filter((item) => item.status === 'blocked')) {
    const statusEvent = [...events].reverse().find((event) => event.type === 'agent.status.changed' && (event.payload as { agentId?: string }).agentId === agent.id && (event.payload as { status?: string }).status === 'blocked')
    const detail = statusEvent && (statusEvent.payload as { reason?: unknown }).reason
    if (typeof detail === 'string' && detail.trim()) candidates.push({ agentId: agent.id, value: { reason: 'blocked', since: statusEvent!.occurredAt, action: 'view_block', detail } })
  }
  const result: Record<string, NeedsYou> = {}
  for (const item of candidates) {
    const previous = result[item.agentId]
    if (!previous || priority[item.value.reason] < priority[previous.reason] || (priority[item.value.reason] === priority[previous.reason] && item.value.since < previous.since)) result[item.agentId] = item.value
  }
  return result
}

export function attentionReasonLabel(reason: AttentionReason): string { return messageFor[reason] }
export function attentionQueue(attention: Record<string, NeedsYou>): Array<{ agentId: string; needsYou: NeedsYou }> {
  return Object.entries(attention).map(([agentId, needsYou]) => ({ agentId, needsYou })).sort((a, b) => a.needsYou.since.localeCompare(b.needsYou.since) || a.agentId.localeCompare(b.agentId))
}
