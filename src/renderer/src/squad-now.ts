import type { DomainEvent, Execution, Task } from '../../shared/domain'
import { relativeTargetForExecution } from './activity-path'
import type { OfficeAgent, OfficeSceneModel } from './office-scene-model'
import type { NeedsYou } from './project-attention'

export interface SquadNowRow {
  agent: OfficeAgent
  activity: string
  activityAt?: string
  currentActivity?: { tool: string; target: string }
  activityCount: number
  needsYou?: NeedsYou
}

const executionActivity: Partial<Record<DomainEvent['type'], string>> = {
  'execution.created': 'Execução preparada',
  'execution.starting': 'Iniciando execução',
  'execution.started': 'Execução iniciada',
  'execution.succeeded': 'Execução concluída',
  'execution.failed': 'Execução falhou',
  'execution.cancelled': 'Execução cancelada',
  'execution.timed_out': 'Tempo de execução esgotado',
  'execution.commit.created': 'Alterações registradas',
  'execution.integrated': 'Entrega integrada'
}

function activityFor(event: DomainEvent, agent: OfficeAgent, executions: Map<string, Execution>, tasks: Map<string, Task>): string | undefined {
  const payload = event.payload as Record<string, unknown>
  const execution = typeof payload.executionId === 'string' ? executions.get(payload.executionId) : undefined
  if (execution?.agentId === agent.id) return executionActivity[event.type]
  if (event.type === 'execution.created' && (payload.execution as Execution | undefined)?.agentId === agent.id) return executionActivity[event.type]
  if (event.type === 'agent.instruction.issued' && payload.agentId === agent.id) return 'Instrução recebida'
  if (event.type === 'review.requested' && payload.reviewerId === agent.id) return 'Revisão solicitada'
  if (event.type === 'message.sent' && !payload.stream) {
    if (payload.from === agent.id) return 'Mensagem enviada'
    if (payload.to === agent.id) return 'Mensagem recebida'
  }
  if (event.type === 'task.started' || event.type === 'task.completed' || event.type === 'task.failed') {
    const task = typeof payload.taskId === 'string' ? tasks.get(payload.taskId) : undefined
    if (task?.assigneeId === agent.id) return event.type === 'task.started' ? 'Tarefa iniciada' : event.type === 'task.completed' ? 'Tarefa concluída' : 'Tarefa falhou'
  }
  if (event.actorId !== agent.id) return undefined
  if (event.type === 'plan.proposed') return 'Plano proposto'
  if (event.type === 'review.completed') return 'Revisão concluída'
  if (event.type === 'agent.created') return 'Entrou no squad'
  return undefined
}

export function projectSquadNow(scene: OfficeSceneModel, events: DomainEvent[], executions: Execution[], tasks: Task[], attention: Record<string, NeedsYou> = {}): SquadNowRow[] {
  const executionById = new Map(executions.map((execution) => [execution.id, execution]))
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const recentEvents = [...events].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
  return scene.agents.map((agent) => {
    const latest = recentEvents.find((event) => activityFor(event, agent, executionById, taskById))
    return {
      agent,
      activity: latest ? activityFor(latest, agent, executionById, taskById)! : 'Sem atividade registrada',
      ...(agent.currentActivity ? { currentActivity: { tool: agent.currentActivity.tool, target: relativeTargetForExecution(agent.currentActivity.target, executionById.get(agent.currentActivity.executionId)) } } : {}),
      activityCount: agent.activityCount,
      ...(attention[agent.id] ? { needsYou: attention[agent.id] } : {}),
      ...(latest ? { activityAt: latest.occurredAt } : {})
    }
  })
}
