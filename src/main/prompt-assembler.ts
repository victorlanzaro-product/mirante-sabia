import type { EventBus } from '../core/event-bus'
import { projectEvents } from '../core/projector'
import { compactTaskMemory, shouldCompactTaskMemory } from './memory-service'

/**
 * Monta o prompt final de uma execucao a partir do estado persistido.
 *
 * Regra de audiencia: um agente recebe apenas o contexto endereçado a ele e as
 * mensagens dirigidas a ele. Nada vaza entre especialistas por acidente de
 * montagem de prompt.
 *
 * Regra de memoria: quando existe um `memory_summary`, ele substitui tudo que o
 * antecede e so o que veio depois dele e anexado. E assim que a memoria
 * condensada evita reenviar a tarefa inteira a cada tentativa.
 */
export async function assembleAgentPrompt(
  bus: EventBus,
  projectId: string,
  taskId: string,
  agentId: string,
  prompt: string
): Promise<string> {
  if (await shouldCompactTaskMemory(bus, taskId, agentId, projectId)) await compactTaskMemory(bus, taskId, projectId)
  const state = projectEvents(await bus.list(projectId))

  const allContexts = Object.values(state.contexts)
    .filter((context) => context.taskId === taskId && context.audienceIds.includes(agentId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const latestMemory = allContexts.filter((context) => context.kind === 'memory_summary').at(-1)
  const contexts = latestMemory
    ? [latestMemory, ...allContexts.filter((context) => context.kind !== 'memory_summary' && context.createdAt > latestMemory.createdAt)]
    : allContexts

  const messages = Object.values(state.messages)
    .filter((message) => message.taskId === taskId && message.to === agentId && message.executionId === undefined && (!latestMemory || message.occurredAt > latestMemory.createdAt))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))

  const sections = [prompt]
  const instructions = state.projects[projectId]?.instructions
  if (instructions) sections.push(`REGRAS E INSTRUÇÕES DO PROJETO:\n${instructions}`)
  const mission = state.agents[agentId]?.mission
  if (mission) sections.push(`MISSÃO DESTE ESPECIALISTA:\n${mission}`)
  if (contexts.length) sections.push(`CONTEXTO COMPARTILHADO E PERSISTIDO PARA ESTE AGENTE:\n${contexts.map((context) => `- [${context.kind}] ${context.content}`).join('\n')}`)
  if (messages.length) sections.push(`MENSAGENS DA INBOX DESTE AGENTE:\n${messages.map((message) => `- [${message.act}] de ${message.from}: ${message.body}`).join('\n')}`)
  // Vale para quem faz e para quem revisa: a decisão mais nova da pessoa vence o plano original.
  const adjustments = Object.values(state.approvals)
    .filter((item) => item.taskId === taskId && item.status === 'rejected' && item.reason?.trim())
    .sort((a, b) => (a.decidedAt ?? '').localeCompare(b.decidedAt ?? ''))
  if (adjustments.length) sections.push(`AJUSTES PEDIDOS PELA PESSOA, do mais antigo ao mais novo. Quando um ajuste contradiz o objetivo, um critério de aceite ou um parecer de revisão, o ajuste mais novo vale:\n${adjustments.map((item) => `- ${item.reason!.trim()}`).join('\n')}`)
  return sections.join('\n\n')
}
