import type { Agent, Approval, Connection, Execution, Message, PolicyConfig, Task } from '../../shared/domain'
import { relativeTargetForExecution } from './activity-path'
import type { NeedsYou } from './project-attention'

export type OfficeVisualState =
  | 'orchestrating'
  | 'available'
  | 'idle'
  | 'delegating'
  | 'starting'
  | 'working'
  | 'consulting'
  | 'reviewing'
  | 'blocked'
  | 'awaiting_human'
  | 'failed'
  | 'completed'
  | 'offline'

export type OfficeZone = 'orchestrator-office' | 'circulation' | 'rest-area' | 'hot-desk' | 'collaboration-room'
export type OfficeCommandKind = 'inspect' | 'send_instruction' | 'assign_task' | 'consult_agent' | 'cancel_execution'

export interface AgentAppearance {
  skin: string
  hair: string
  shirt: string
  trousers: string
  accessory: 'glasses' | 'headphones' | 'lanyard' | 'none'
  badge: Agent['role']
}

export interface OfficeCommand {
  kind: OfficeCommandKind
  label: string
  enabled: boolean
  reason?: string
  executionId?: string
}

export interface OfficeAgent {
  id: string
  name: string
  runtimeLabel?: string
  role: Agent['role']
  visualState: OfficeVisualState
  zone: OfficeZone
  destinationId: string
  taskId?: string
  taskLabel?: string
  executionId?: string
  appearance: AgentAppearance
  secondaryConsultations: number
  commands: OfficeCommand[]
  currentActivity?: Agent['currentActivity']
  activityCount: number
  needsYou?: NeedsYou
  readableState: 'trabalhando' | 'aguardando você' | 'pronto' | 'falhou' | 'ocioso' | 'desconhecido'
  stateSince?: string
}

export interface OfficeStation {
  id: string
  slot: number
  taskId: string
  taskLabel: string
  status: Task['status']
  occupantAgentId?: string
  executionId?: string
  alert: 'none' | 'gate' | 'blocked'
}

export interface OfficeRoom {
  id: string
  slot: number
  taskId: string
  taskLabel: string
  sessionKind: 'consultation' | 'review'
  executionIds: string[]
  participantAgentIds: string[]
  remoteParticipantAgentIds: string[]
}

/** Pulso mais recente: a última instrução do Mirante a um agente, usada para o voo até a mesa. */
export function latestPulse(pulses: readonly OfficePulse[]): OfficePulse | undefined {
  let latest: OfficePulse | undefined
  for (const pulse of pulses) {
    if (!latest || latest.occurredAt.localeCompare(pulse.occurredAt) < 0 || (latest.occurredAt === pulse.occurredAt && latest.id.localeCompare(pulse.id) < 0)) latest = pulse
  }
  return latest
}

export interface OfficeSceneModel {
  agents: OfficeAgent[]
  stations: OfficeStation[]
  rooms: OfficeRoom[]
  pulses: OfficePulse[]
  summary: { working: number; blocked: number; activeTasks: number }
}

export interface OfficePulse { id: string; agentId: string; body: string; occurredAt: string }

export interface OfficeSceneInput {
  agents: Agent[]
  tasks: Task[]
  executions: Execution[]
  connections?: Connection[]
  approvals?: Approval[]
  messages?: Message[]
  policy?: PolicyConfig
  /** Optional adapter hint for runtimes that report availability separately. */
  offlineAgentIds?: string[]
  attention?: Record<string, NeedsYou>
  events?: import('../../shared/domain').DomainEvent[]
  now?: string
}

const activeExecutionStatuses = new Set<Execution['status']>(['queued', 'starting', 'running'])
const stationTaskStatuses = new Set<Task['status']>(['in_progress', 'in_review', 'awaiting_human', 'failed', 'completed'])
const skinPalette = ['#F2C9A5', '#DFA77E', '#B97855', '#8D5238', '#5D3628']
const hairPalette = ['#201B1A', '#4B3028', '#7A4A2D', '#C28B4D', '#D8D0C2']
const shirtPalette = ['#3A8FB7', '#5B8FA8', '#6B7C9A', '#4A7A8C', '#7F9BB0', '#5C7A92']
const trouserPalette = ['#3E4A55', '#4B5A67', '#5C6B7A', '#3A4552', '#546270']
const accessories: AgentAppearance['accessory'][] = ['glasses', 'headphones', 'lanyard', 'none']

function stableHash(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function paletteValue<T>(values: readonly T[], hash: number, shift: number): T {
  return values[Math.floor(hash / Math.max(1, shift)) % values.length]
}

export function appearanceForAgent(agent: Agent): AgentAppearance {
  const hash = stableHash(agent.id)
  return {
    skin: paletteValue(skinPalette, hash, 1),
    hair: paletteValue(hairPalette, hash, 7),
    shirt: paletteValue(shirtPalette, hash, 31),
    trousers: paletteValue(trouserPalette, hash, 131),
    accessory: paletteValue(accessories, hash, 521),
    badge: agent.role
  }
}

function shortLabel(title: string): string {
  return title.length <= 28 ? title : `${title.slice(0, 27).trimEnd()}…`
}

function compareExecutions(left: Execution, right: Execution): number {
  const statusRank: Record<Execution['status'], number> = { running: 3, starting: 2, queued: 1, succeeded: 0, failed: 0, cancelled: 0, timed_out: 0 }
  const kindRank: Record<Execution['kind'], number> = { implementation: 4, review: 3, planning: 2, consultation: 1, conversation: 0 }
  return statusRank[right.status] - statusRank[left.status]
    || kindRank[right.kind] - kindRank[left.kind]
    || right.id.localeCompare(left.id)
}

function commandsFor(agent: Agent, activeExecution: Execution | undefined, policy?: PolicyConfig): OfficeCommand[] {
  const isRuntimeAgent = agent.runtime !== 'human'
  const consultationDenied = policy?.rules.consultation === 'deny'
  return [
    { kind: 'inspect', label: 'Inspecionar', enabled: true },
    {
      kind: 'send_instruction', label: 'Enviar instrucao', enabled: isRuntimeAgent,
      reason: isRuntimeAgent ? undefined : 'Este membro nao possui inbox de runtime.'
    },
    {
      kind: 'assign_task', label: 'Atribuir tarefa', enabled: isRuntimeAgent && agent.role === 'developer',
      reason: agent.role === 'maestro' ? 'O orquestrador recebe objetivos, nao tarefas do squad.' : agent.role !== 'developer' ? 'Atribuicao direta exige um agente developer.' : isRuntimeAgent ? undefined : 'Este membro nao executa tarefas.'
    },
    {
      kind: 'consult_agent', label: 'Consultar agente', enabled: isRuntimeAgent && agent.role !== 'maestro' && !consultationDenied,
      reason: consultationDenied ? 'Consultas estao bloqueadas pela policy.' : agent.role === 'maestro' ? 'Consulte especialistas do squad.' : isRuntimeAgent ? undefined : 'Este membro nao aceita consultas.'
    },
    {
      kind: 'cancel_execution', label: 'Cancelar execucao', enabled: Boolean(activeExecution),
      reason: activeExecution ? undefined : 'Nao ha execucao cancelavel.', executionId: activeExecution?.id
    }
  ]
}

function stationAlert(task: Task, agent?: Agent): OfficeStation['alert'] {
  if (task.status === 'awaiting_human') return 'gate'
  if (task.status === 'failed' || agent?.status === 'blocked') return 'blocked'
  return 'none'
}

function visualStateFor(agent: Agent, task: Task | undefined, execution: Execution | undefined, offline: boolean, visitorSlot?: number): OfficeVisualState {
  if (agent.role === 'maestro') return 'orchestrating'
  if (offline) return 'offline'
  if (task?.status === 'completed') return 'completed'
  if (task?.status === 'failed') return 'failed'
  if (agent.status === 'blocked') return 'blocked'
  if (task?.status === 'awaiting_human') return 'awaiting_human'
  if (execution?.kind === 'consultation') return 'consulting'
  if (execution?.kind === 'review') return 'reviewing'
  if (typeof visitorSlot === 'number') return 'delegating'
  if (execution?.status === 'queued' || execution?.status === 'starting') return 'starting'
  if (execution?.status === 'running' || agent.status === 'working') return 'working'
  if (agent.status === 'reviewing') return 'reviewing'
  if (agent.status === 'waiting') return 'available'
  return 'idle'
}

function taskForAgent(agent: Agent, principal: Execution | undefined, tasks: Task[]): Task | undefined {
  if (principal) return tasks.find((task) => task.id === principal.taskId)
  return tasks
    .filter((task) => task.assigneeId === agent.id && stationTaskStatuses.has(task.status))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))[0]
}

export function projectOfficeScene(input: OfficeSceneInput): OfficeSceneModel {
  const now = Date.parse(input.now ?? new Date().toISOString())
  const sceneAgents = input.agents.filter((agent) => agent.role !== 'human').sort((left, right) => left.id.localeCompare(right.id))
  // Conversa com o Mirante não é trabalho do squad: não move ninguém no Escritório.
  const activeExecutions = input.executions.filter((execution) => activeExecutionStatuses.has(execution.status) && execution.kind !== 'conversation')
  const principalByAgent = new Map<string, Execution>()
  for (const agent of sceneAgents) {
    const principal = activeExecutions.filter((execution) => execution.agentId === agent.id).sort(compareExecutions)[0]
    if (principal) principalByAgent.set(agent.id, principal)
  }
  const visitorSlotByAgent = new Map(
    sceneAgents
      .filter((agent) => {
        const principal = principalByAgent.get(agent.id)
        return principal?.status === 'queued' && (principal.kind === 'implementation' || principal.kind === 'planning')
      })
      .sort((left, right) => left.id.localeCompare(right.id))
      .slice(0, 3)
      .map((agent, slot) => [agent.id, slot] as const)
  )

  const tasksById = new Map(input.tasks.map((task) => [task.id, task]))
  const offlineAgentIds = new Set(input.offlineAgentIds ?? [])
  const agentById = new Map(sceneAgents.map((agent) => [agent.id, agent]))
  const pulses: OfficePulse[] = []
  const latestPulseByAgent = new Map<string, Message>()
  for (const message of input.messages ?? []) {
    if (message.from !== 'maestro' || message.to === 'human') continue
    const previous = latestPulseByAgent.get(message.to)
    if (!previous || previous.occurredAt.localeCompare(message.occurredAt) < 0 || (previous.occurredAt === message.occurredAt && previous.id.localeCompare(message.id) < 0)) latestPulseByAgent.set(message.to, message)
  }
  for (const message of [...latestPulseByAgent.values()].sort((left, right) => left.to.localeCompare(right.to))) pulses.push({ id: message.id, agentId: message.to, body: message.body, occurredAt: message.occurredAt })
  const stationTasks = input.tasks
    .filter((task) => stationTaskStatuses.has(task.status) || activeExecutions.some((execution) => execution.taskId === task.id && execution.kind !== 'consultation'))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))

  const stations: OfficeStation[] = stationTasks.map((task, slot) => {
    const principalExecution = activeExecutions
      .filter((execution) => execution.taskId === task.id && principalByAgent.get(execution.agentId)?.id === execution.id && execution.kind !== 'consultation')
      .sort(compareExecutions)[0]
    const occupantAgentId = principalExecution?.agentId ?? (agentById.get(task.assigneeId)?.status === 'blocked' || ['awaiting_human', 'failed'].includes(task.status) ? task.assigneeId : undefined)
    return {
      id: `station-${task.id}`,
      slot,
      taskId: task.id,
      taskLabel: shortLabel(task.title),
      status: task.status,
      occupantAgentId,
      executionId: principalExecution?.id,
      alert: stationAlert(task, occupantAgentId ? agentById.get(occupantAgentId) : undefined)
    }
  })
  const stationByTask = new Map(stations.map((station) => [station.taskId, station]))

  const roomSessions = activeExecutions
    .filter((execution) => execution.kind === 'consultation' || execution.kind === 'review')
    .sort((left, right) => left.taskId.localeCompare(right.taskId) || left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id))
    .reduce<Map<string, Execution[]>>((sessions, execution) => {
      const key = `${execution.taskId}:${execution.kind}`
      sessions.set(key, [...(sessions.get(key) ?? []), execution])
      return sessions
    }, new Map())

  const roomByExecution = new Map<string, OfficeRoom>()
  const rooms: OfficeRoom[] = Array.from(roomSessions.values()).map((executions, slot) => {
    const first = executions[0]
    const task = tasksById.get(first.taskId)
    const candidateIds = new Set(executions.map((execution) => execution.agentId))
    if (task?.assigneeId) candidateIds.add(task.assigneeId)
    const participantAgentIds = Array.from(candidateIds).filter((agentId) => {
      const principal = principalByAgent.get(agentId)
      return principal ? executions.some((execution) => execution.id === principal.id) : false
    }).sort()
    const room: OfficeRoom = {
      id: `collaboration-${slot + 1}`,
      slot,
      taskId: first.taskId,
      taskLabel: shortLabel(task?.title ?? first.taskId),
      sessionKind: first.kind === 'review' ? 'review' : 'consultation',
      executionIds: executions.map((execution) => execution.id).sort(),
      participantAgentIds,
      remoteParticipantAgentIds: Array.from(candidateIds).filter((agentId) => !participantAgentIds.includes(agentId)).sort()
    }
    for (const execution of executions) roomByExecution.set(execution.id, room)
    return room
  })

  const agents: OfficeAgent[] = sceneAgents.map((agent) => {
    const principal = principalByAgent.get(agent.id)
    const task = taskForAgent(agent, principal, input.tasks)
    const visitorSlot = visitorSlotByAgent.get(agent.id)
    const visualState = visualStateFor(agent, task, principal, offlineAgentIds.has(agent.id), visitorSlot)
    const room = principal ? roomByExecution.get(principal.id) : undefined
    const station = task ? stationByTask.get(task.id) : undefined
    const zone: OfficeZone = agent.role === 'maestro' ? 'orchestrator-office'
      : visualState === 'delegating' ? 'circulation'
      : room ? 'collaboration-room'
        : station && ['starting', 'working', 'reviewing', 'blocked', 'awaiting_human', 'failed'].includes(visualState) ? 'hot-desk'
          : ['idle', 'offline'].includes(visualState) ? 'rest-area'
            : 'circulation'
    const destinationId = zone === 'orchestrator-office' ? 'orchestrator-desk'
      : visualState === 'delegating' && typeof visitorSlot === 'number' ? `mirante-visitor-${visitorSlot}`
      : zone === 'collaboration-room' ? room!.id
        : zone === 'hot-desk' ? station!.id
          : zone === 'rest-area' ? 'rest-area'
            : 'circulation'
    const secondaryConsultations = activeExecutions.filter((execution) => execution.agentId === agent.id && execution.kind === 'consultation' && execution.id !== principal?.id).length
    const latestMessage = input.messages?.filter((message) => message.from === agent.id || message.to === agent.id).map((message) => message.occurredAt).sort().at(-1)
    const lastSignal = [agent.currentActivity?.since, latestMessage].filter((value): value is string => Boolean(value)).sort().at(-1)
    const executionStart = principal?.startedAt ?? (principal ? input.events?.filter((event) => (event.type === 'execution.started' || event.type === 'execution.created') && ((event.payload as { executionId?: string; execution?: { id?: string } }).executionId === principal.id || (event.payload as { execution?: { id?: string } }).execution?.id === principal.id)).at(-1)?.occurredAt : undefined)
    const staleRunning = principal?.status === 'running' && now - Date.parse(executionStart ?? '') > 120000 && (!lastSignal || now - Date.parse(lastSignal) > 120000)
    const stateSince = lastSignal ?? executionStart ?? task?.updatedAt
    const activityExecution = agent.currentActivity ? input.executions.find((item) => item.id === agent.currentActivity?.executionId) : undefined
    const currentActivity = agent.currentActivity ? { ...agent.currentActivity, target: relativeTargetForExecution(agent.currentActivity.target, activityExecution) } : undefined
    return {
      id: agent.id,
      name: agent.name,
      runtimeLabel: agent.runtime === 'codex-cli' ? 'Codex' : agent.runtime === 'claude-code' ? 'Claude Code' : agent.runtime === 'cursor-agent' ? 'Cursor CLI' : undefined,
      role: agent.role,
      visualState,
      zone,
      destinationId,
      taskId: task?.id,
      taskLabel: task ? shortLabel(task.title) : undefined,
      executionId: principal?.id,
      appearance: appearanceForAgent(agent),
      secondaryConsultations,
      currentActivity,
      activityCount: agent.activityCount ?? 0,
      ...(input.attention?.[agent.id] ? { needsYou: input.attention[agent.id] } : {}),
      readableState: input.attention?.[agent.id] ? 'aguardando você'
        : task?.status === 'failed' || principal?.status === 'failed' || principal?.status === 'timed_out' ? 'falhou'
          : task?.status === 'completed' || principal?.status === 'succeeded' ? 'pronto'
            : staleRunning ? 'desconhecido'
              : ['queued', 'starting', 'running'].includes(principal?.status ?? '') || agent.status === 'working' || agent.status === 'reviewing' ? 'trabalhando'
                : agent.status === 'waiting' || visualState === 'available' ? 'pronto' : 'ocioso',
      ...(stateSince ? { stateSince } : {}),
      commands: commandsFor(agent, principal, input.policy)
    }
  })

  return {
    agents,
    stations,
    rooms,
    pulses,
    summary: {
      working: agents.filter((agent) => ['delegating', 'starting', 'working', 'consulting', 'reviewing'].includes(agent.visualState)).length,
      blocked: agents.filter((agent) => ['blocked', 'failed'].includes(agent.visualState)).length,
      activeTasks: stations.length
    }
  }
}
