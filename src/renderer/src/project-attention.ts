import type { DomainEvent } from '../../shared/domain'
import { projectEvents } from '../../core/projector'
import { collectRequests, primaryRequest, type OperationalRequest } from './operational-projection'

export type AttentionReason = 'permission' | 'gate' | 'integration' | 'plan' | 'failed' | 'timed_out' | 'ci_failed' | 'provider_unavailable' | 'missing_profile' | 'blocked' | 'ready_to_run' | 'session_waiting'
export type AttentionAction = 'decide' | 'integrate' | 'review_plan' | 'view_error' | 'open_settings' | 'view_block' | 'start_dev' | 'start_ci_fix' | 'open_session'
export interface NeedsYou { requestId?: string; reason: AttentionReason; since: string; action: AttentionAction; taskId?: string; executionId?: string; approvalId?: string; planId?: string; sessionId?: string; detail?: string }

const messageFor: Record<AttentionReason, string> = {
  permission: 'quer rodar um comando', gate: 'aprovação de entrega pendente', integration: 'entrega aprovada aguardando integração', plan: 'plano proposto aguardando decisão', failed: 'execução falhou', timed_out: 'execução expirou', ci_failed: 'CI do PR falhou',
  provider_unavailable: 'ferramenta indisponível', missing_profile: 'sem perfil para a ferramenta', blocked: 'agente bloqueado', ready_to_run: 'tarefa pronta, esperando você executar', session_waiting: 'espera você no terminal'
}

/**
 * Pure, replayable attention projection; the event log is its only input.
 * Desde o P2 deriva de `collectRequests` (projeção operacional) e guarda só o pedido
 * principal de cada agente — forma legada. A fila completa, com todos os pedidos do mesmo
 * agente, é `projectOperational(...).requests`.
 */
export function projectAttention(events: DomainEvent[]): Record<string, NeedsYou> {
  const byAgent = new Map<string, OperationalRequest[]>()
  for (const item of collectRequests(projectEvents(events))) byAgent.set(item.agentId, [...(byAgent.get(item.agentId) ?? []), item])
  const result: Record<string, NeedsYou> = {}
  for (const [agentId, requests] of byAgent) result[agentId] = primaryRequest(requests)!.needsYou
  return result
}

export function attentionReasonLabel(reason: AttentionReason): string { return messageFor[reason] }
export function attentionQueue(attention: Record<string, NeedsYou>): Array<{ agentId: string; needsYou: NeedsYou }> {
  return Object.entries(attention).map(([agentId, needsYou]) => ({ agentId, needsYou })).sort((a, b) => a.needsYou.since.localeCompare(b.needsYou.since) || a.agentId.localeCompare(b.agentId))
}
