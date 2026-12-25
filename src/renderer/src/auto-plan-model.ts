import type { MiranteAction } from '../../shared/mirante-chat'
import type { MiranteChatMessage } from './mirante-chat-model'

/**
 * Pedido de mudança vira plano sem outro clique. Só vale para a resposta de uma mensagem que a pessoa
 * acabou de enviar neste projeto: reabrir o app ou trocar de projeto nunca dispara nada.
 * Com `quick_task` a escolha é da pessoa, porque o Rápido edita sem Revisor.
 */
export function autoPlanGoal(input: {
  sent?: { projectId: string; at: number }
  projectId?: string
  reply?: Pick<MiranteChatMessage, 'occurredAt' | 'actions' | 'outcome'>
  prepared: boolean
  planOpen: boolean
}): string | undefined {
  const { sent, reply } = input
  if (!sent || !reply || sent.projectId !== input.projectId || !input.prepared || input.planOpen || reply.outcome) return undefined
  if (!(Date.parse(reply.occurredAt) >= sent.at)) return undefined
  const actions = reply.actions ?? []
  if (actions.some((action) => action.type === 'quick_task')) return undefined
  return actions.find((action): action is Extract<MiranteAction, { type: 'propose_plan' }> => action.type === 'propose_plan')?.goal
}
