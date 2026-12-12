import { randomUUID } from 'node:crypto'
import { EventBus } from '../core/event-bus'
import { projectEvents } from '../core/projector'
import { projectScope } from './project-context'
import type { Context, DomainEvent } from '../shared/domain'

const bounded = (value: string, max = 12_000) => value.length > max ? `${value.slice(0, max)}…` : value

export async function compactTaskMemory(bus: EventBus, taskId: string, requestedProjectId?: string): Promise<Context> {
  if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('taskId is required.')
  const { projectId, projection } = projectScope(bus, requestedProjectId)
  await projection(bus)
  const events = await bus.list(projectId)
  const state = projectEvents(events)
  const task = state.tasks[taskId]
  if (!task) throw new Error('Task does not exist.')
  const taskEvents = events.filter((event) => {
    if (!event.payload || typeof event.payload !== 'object') return false
    const payload = event.payload as Record<string, unknown>
    const context = payload.context as Record<string, unknown> | undefined
    if (context?.kind === 'memory_summary') return false
    return payload.taskId === taskId || (payload.task as Record<string, unknown> | undefined)?.id === taskId ||
      (payload.execution as Record<string, unknown> | undefined)?.taskId === taskId || context?.taskId === taskId
  })
  const throughEventId = taskEvents.at(-1)?.id ?? events.at(-1)?.id ?? `task:${taskId}`
  const existing = Object.values(state.contexts).find((context) => context.taskId === taskId && context.kind === 'memory_summary' && context.throughEventId === throughEventId)
  if (existing) return existing
  const contexts = Object.values(state.contexts).filter((context) => context.taskId === taskId && context.kind !== 'memory_summary').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-12)
  const messages = Object.values(state.messages).filter((message) => message.taskId === taskId && (message.executionId === undefined || message.act !== 'inform')).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)).slice(-12)
  const executions = Object.values(state.executions).filter((execution) => execution.taskId === taskId).slice(-8)
  const sections = [
    `TAREFA: ${task.title}\nOBJETIVO: ${task.objective}\nESTADO: ${task.status}\nCRITÉRIOS:\n${task.acceptanceCriteria.map((item) => `- ${item}`).join('\n')}`,
    contexts.length ? `CONTEXTO E DECISÕES:\n${contexts.map((context) => `- [${context.kind}] ${context.sourceAgentId}: ${context.content}`).join('\n')}` : undefined,
    messages.length ? `HANDOFFS E INSTRUÇÕES:\n${messages.map((message) => `- [${message.act}] ${message.from} → ${message.to}: ${message.body}`).join('\n')}` : undefined,
    executions.length ? `EXECUÇÕES:\n${executions.map((execution) => `- ${execution.kind}/${execution.agentId}: ${execution.status}${execution.result?.summary ? ` — ${execution.result.summary}` : execution.error ? ` — ${execution.error}` : ''}`).join('\n')}` : undefined
  ].filter(Boolean)
  const route = Object.values(state.connections).filter((connection) => connection.kind === 'reviews' && connection.sourceId === task.assigneeId).at(-1)
  const audienceIds = [...new Set([task.assigneeId, route?.targetId].filter((id): id is string => Boolean(id)))]
  const evidenceIds = [...new Set(executions.flatMap((execution) => execution.result?.evidenceIds ?? []))]
  const context: Context = {
    id: randomUUID(), projectId, taskId, sourceAgentId: 'maestro', kind: 'memory_summary', content: bounded(sections.join('\n\n')),
    audienceIds, evidenceIds, createdAt: new Date().toISOString(), throughEventId
  }
  const event: DomainEvent = {
    id: randomUUID(), type: 'context.shared', projectId, actorId: 'maestro', correlationId: `memory:${taskId}`, occurredAt: context.createdAt, payload: { context }
  }
  await bus.publish(event)
  return context
}

export async function shouldCompactTaskMemory(bus: EventBus, taskId: string, agentId: string, requestedProjectId?: string): Promise<boolean> {
  const { projectId, projection } = projectScope(bus, requestedProjectId)
  await projection(bus)
  const state = projectEvents(await bus.list(projectId))
  const relevantContexts = Object.values(state.contexts).filter((context) => context.taskId === taskId && context.audienceIds.includes(agentId))
  const relevantMessages = Object.values(state.messages).filter((message) => message.taskId === taskId && message.to === agentId && message.executionId === undefined)
  const latestMemory = relevantContexts.filter((context) => context.kind === 'memory_summary').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const itemsAfterMemory = [...relevantContexts.filter((context) => context.kind !== 'memory_summary'), ...relevantMessages]
    .filter((item) => !latestMemory || ('createdAt' in item ? item.createdAt : item.occurredAt) > latestMemory.createdAt)
  return itemsAfterMemory.length > 12
}
