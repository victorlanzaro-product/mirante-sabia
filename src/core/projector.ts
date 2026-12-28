import { isVerificationCommand } from '../shared/verification-command'
import { isOfficeAnimal, isOfficeSeat } from '../shared/animals'
import { sanitizeMiranteActions } from '../shared/mirante-chat'
import { isProjectBadgeColor, isProviderId, LEGACY_MIRANTE_NAME, MIRANTE_NAME, MIRANTE_ROLE, normalizeEventProjectId } from '../shared/domain'
import type {
  Agent, Approval, Artifact, Connection, Context, DomainEvent, Evidence, EvidenceFile, Execution, ExecutionStatus, Message, SpecialistDefinition,
  PlanProposal, PolicyConfig, PolicyDecision, Project, ProviderId, PullRequestChecks, SessionActivity, SessionAgent, Task, TaskStatus, UsageLimitPause, WaitingKind
} from '../shared/domain'
import { InvalidTransitionError, transitionExecutionStatus, transitionTaskStatus, type TaskTransition } from './state-machines'

export interface Projection {
  projects: Record<string, Project>
  specialists: Record<string, SpecialistDefinition>
  agents: Record<string, Agent>
  connections: Record<string, Connection>
  tasks: Record<string, Task>
  executions: Record<string, Execution>
  evidence: Record<string, Evidence>
  permissions: Record<string, import('../shared/domain').PermissionRequest>
  approvals: Record<string, Approval>
  contexts: Record<string, Context>
  artifacts: Record<string, Artifact>
  messages: Record<string, Message>
  plans: Record<string, PlanProposal>
  terminalSessions: Record<string, { projectId: string; worktreeId: string; opened: boolean; state?: SessionActivity; kind?: WaitingKind; since: string; agent?: SessionAgent }>
  policies: Record<string, PolicyConfig>
  policyDecisions: Record<string, PolicyDecision>
  usageLimits: Partial<Record<ProviderId, UsageLimitPause>>
  events: DomainEvent[]
  seenEventIds: Record<string, true>
}

export function emptyProjection(): Projection {
  return {
    projects: {}, specialists: {}, agents: {}, connections: {}, tasks: {}, executions: {}, evidence: {}, permissions: {}, approvals: {},
    contexts: {}, artifacts: {}, messages: {}, plans: {}, terminalSessions: {}, policies: {}, policyDecisions: {}, usageLimits: {}, events: [], seenEventIds: {}
  }
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
/**
 * Le o provider de um payload. Eventos gravados antes do harness multi-provider
 * nao trazem o campo: eles sao, por definicao, execucoes Codex. Um valor
 * desconhecido tambem cai no default em vez de quebrar o replay.
 */
const providerValue = (value: unknown, fallback: ProviderId = 'codex-cli'): ProviderId => isProviderId(value) ? value : fallback

const stringValue = (value: unknown): string | undefined => typeof value === 'string' && value.length > 0 ? value : undefined
/** Versões antigas gravavam um texto de exemplo como objetivo, e ele chegava aos agentes. */
const ownGoal = (value: unknown): string | undefined => typeof value !== 'string' ? undefined : value === 'Configure o projeto e crie sua primeira missão' ? '' : value
const stringArray = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
const statusValue = (value: unknown): TaskStatus | undefined => {
  const statuses: TaskStatus[] = ['draft', 'queued', 'in_progress', 'in_review', 'awaiting_human', 'completed', 'failed']
  return typeof value === 'string' && statuses.includes(value as TaskStatus) ? value as TaskStatus : undefined
}
const executionStatusValue = (value: unknown): ExecutionStatus | undefined => {
  const statuses: ExecutionStatus[] = ['queued', 'starting', 'running', 'succeeded', 'failed', 'cancelled', 'timed_out']
  return typeof value === 'string' && statuses.includes(value as ExecutionStatus) ? value as ExecutionStatus : undefined
}
const contextKindValue = (value: unknown): Context['kind'] => {
  const kinds: Context['kind'][] = ['operator_instruction', 'consultation_summary', 'implementation_summary', 'review_feedback', 'decision', 'memory_summary']
  return typeof value === 'string' && kinds.includes(value as Context['kind']) ? value as Context['kind'] : 'operator_instruction'
}
const nowFor = (event: DomainEvent) => event.occurredAt
const usageValue = (value: unknown): Execution['usage'] => {
  const source = record(value)
  if (source.outputBytes === undefined && source.outputLines === undefined && source.inputTokens === undefined && source.cachedInputTokens === undefined && source.outputTokens === undefined && source.estimatedCostUsd === undefined) return undefined
  const number = (item: unknown) => typeof item === 'number' && Number.isFinite(item) && item >= 0 ? item : undefined
  return {
    outputBytes: number(source.outputBytes) ?? 0,
    outputLines: number(source.outputLines) ?? 0,
    ...(number(source.inputTokens) !== undefined ? { inputTokens: number(source.inputTokens) } : {}),
    ...(number(source.cachedInputTokens) !== undefined ? { cachedInputTokens: number(source.cachedInputTokens) } : {}),
    ...(number(source.outputTokens) !== undefined ? { outputTokens: number(source.outputTokens) } : {}),
    ...(number(source.estimatedCostUsd) !== undefined ? { estimatedCostUsd: number(source.estimatedCostUsd) } : {})
  }
}

function taskIdFrom(event: DomainEvent): string | undefined {
  const payload = record(event.payload)
  const nested = record(payload.task)
  return stringValue(nested.id) ?? stringValue(payload.taskId)
}

function executionIdFrom(event: DomainEvent): string | undefined {
  const payload = record(event.payload)
  const nested = record(payload.execution)
  return stringValue(nested.id) ?? stringValue(payload.executionId)
}

function applyTaskTransition(state: Projection, taskId: string, transition: TaskTransition, occurredAt?: string): Projection {
  const task = state.tasks[taskId]
  if (!task) return state
  let status: TaskStatus
  try {
    status = transitionTaskStatus(task.status, transition)
  } catch (error) {
    // Commands are validated before publication. Replay is deliberately
    // tolerant so one legacy or corrupted transition cannot prevent startup.
    if (error instanceof InvalidTransitionError) return state
    throw error
  }
  return { ...state, tasks: { ...state.tasks, [taskId]: { ...task, status, updatedAt: occurredAt ?? task.updatedAt } } }
}

function updateExecution(state: Projection, executionId: string, eventType: 'execution.starting' | 'execution.started' | 'execution.succeeded' | 'execution.failed' | 'execution.cancelled' | 'execution.timed_out', payload: Record<string, unknown>, occurredAt: string): Projection {
  const execution = state.executions[executionId]
  if (!execution) return state
  let transition: ExecutionStatus
  try {
    transition = transitionExecutionStatus(execution.status, { type: eventType })
  } catch (error) {
    if (error instanceof InvalidTransitionError) return state
    throw error
  }
  const finished = ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(transition)
  const next: Execution = {
    ...execution,
    status: transition,
    startedAt: eventType === 'execution.started' ? stringValue(payload.startedAt) ?? occurredAt : execution.startedAt,
    finishedAt: finished ? stringValue(payload.finishedAt) ?? occurredAt : execution.finishedAt,
    error: eventType === 'execution.failed' || eventType === 'execution.cancelled' || eventType === 'execution.timed_out' ? stringValue(payload.reason) : execution.error,
    providerThreadId: stringValue(payload.providerThreadId) ?? execution.providerThreadId,
    usage: usageValue(payload.usage) ?? execution.usage,
    result: eventType === 'execution.succeeded'
      ? { summary: stringValue(payload.summary) ?? '', evidenceIds: stringArray(payload.evidenceIds) }
      : execution.result
  }
  return { ...state, executions: { ...state.executions, [executionId]: next } }
}

function createTask(event: DomainEvent): Task | undefined {
  const payload = record(event.payload)
  const source = record(payload.task)
  const id = stringValue(source.id) ?? stringValue(payload.taskId)
  if (!id) return undefined
  const title = stringValue(source.title) ?? stringValue(payload.title) ?? 'Untitled task'
  const assigneeId = stringValue(source.assigneeId) ?? stringValue(payload.assigneeId) ?? event.actorId
  const ciFixSource = record(source.ciFix)
  const ciFixExecutionId = stringValue(ciFixSource.executionId)
  const ciFixSha = stringValue(ciFixSource.sha)
  return {
    id,
    projectId: event.projectId,
    title,
    objective: stringValue(source.objective) ?? stringValue(payload.objective) ?? title,
    scope: stringValue(source.scope) ?? stringValue(payload.scope),
    acceptanceCriteria: stringArray(source.acceptanceCriteria ?? payload.acceptanceCriteria),
    dependencyIds: stringArray(source.dependencyIds ?? payload.dependencyIds),
    assigneeId,
    reviewerId: stringValue(source.reviewerId) ?? stringValue(payload.reviewerId),
    ...(ciFixExecutionId && ciFixSha && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(ciFixSha) ? { ciFix: { executionId: ciFixExecutionId, sha: ciFixSha } } : {}),
    ...(source.mode === 'quick' ? { mode: 'quick' as const } : {}),
    ...(source.skipReview === true ? { skipReview: true as const } : {}),
    status: statusValue(source.status) ?? statusValue(payload.status) ?? 'draft',
    artifactIds: stringArray(source.artifactIds ?? payload.artifactIds),
    executionIds: stringArray(source.executionIds),
    currentExecutionId: stringValue(source.currentExecutionId),
    createdAt: stringValue(source.createdAt) ?? nowFor(event),
    updatedAt: stringValue(source.updatedAt) ?? nowFor(event)
  }
}

function createExecution(event: DomainEvent): Execution | undefined {
  const payload = record(event.payload)
  const source = record(payload.execution)
  const id = stringValue(source.id) ?? stringValue(payload.executionId)
  const taskId = stringValue(source.taskId) ?? stringValue(payload.taskId)
  const agentId = stringValue(source.agentId) ?? stringValue(payload.agentId)
  if (!id || !taskId || !agentId) return undefined
  return {
    id,
    projectId: event.projectId,
    taskId,
    kind: source.kind === 'planning' ? 'planning' : source.kind === 'conversation' ? 'conversation' : source.kind === 'review' ? 'review' : source.kind === 'consultation' ? 'consultation' : 'implementation',
    agentId,
    provider: providerValue(source.provider),
    runtimeProfile: source.runtimeProfile === 'codex-personal' || source.runtimeProfile === 'claude-personal' || source.runtimeProfile === 'cursor-personal' || source.runtimeProfile === 'openai-api-key' ? source.runtimeProfile : undefined,
    model: stringValue(source.model),
    specialistId: stringValue(source.specialistId),
    specialistVersion: stringValue(source.specialistVersion),
    status: executionStatusValue(source.status) ?? 'queued',
    attempt: typeof source.attempt === 'number' ? source.attempt : 1,
    parentExecutionId: stringValue(source.parentExecutionId),
    verificationRetryOf: stringValue(source.verificationRetryOf),
    workspacePath: stringValue(source.workspacePath),
    baseWorkspacePath: stringValue(source.baseWorkspacePath),
    isolation: source.isolation === 'git_worktree' ? 'git_worktree' : source.isolation === 'shared' ? 'shared' : undefined,
    isolationBaseSha: stringValue(source.isolationBaseSha),
    commitSha: stringValue(source.commitSha),
    integratedAt: stringValue(source.integratedAt),
    startedAt: stringValue(source.startedAt),
    finishedAt: stringValue(source.finishedAt),
    providerThreadId: stringValue(source.providerThreadId),
    usage: usageValue(source.usage),
    result: record(source.result).summary !== undefined
      ? { summary: stringValue(record(source.result).summary) ?? '', evidenceIds: stringArray(record(source.result).evidenceIds) }
      : undefined,
    error: stringValue(source.error)
  }
}

function createEvidence(event: DomainEvent): Evidence | undefined {
  const payload = record(event.payload)
  const source = record(payload.evidence)
  const id = stringValue(source.id) ?? stringValue(payload.evidenceId)
  const taskId = stringValue(source.taskId) ?? stringValue(payload.taskId)
  const executionId = stringValue(source.executionId) ?? stringValue(payload.executionId)
  if (!id || !taskId || !executionId) return undefined
  const kind = source.kind === 'file' || source.kind === 'test' || source.kind === 'log' ? source.kind : 'summary'
  return {
    id, projectId: event.projectId, taskId, executionId, kind,
    label: stringValue(source.label) ?? stringValue(source.name) ?? id,
    uri: stringValue(source.uri), command: stringValue(source.command), content: stringValue(source.content),
    ...evidenceExtras(source),
    createdAt: stringValue(source.createdAt) ?? nowFor(event)
  }
}

/** Campos opcionais da evidência rica; ausentes em eventos antigos e ignorados se malformados. */
function evidenceExtras(source: Record<string, unknown>): Pick<Evidence, 'files' | 'status' | 'exitCode'> {
  const files: EvidenceFile[] = []
  if (Array.isArray(source.files)) {
    for (const raw of source.files) {
      const item = record(raw)
      const path = stringValue(item.path)
      if (!path || !(item.status === 'added' || item.status === 'modified' || item.status === 'deleted')) continue
      const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined
      const additions = count(item.additions)
      const deletions = count(item.deletions)
      files.push({ path, status: item.status, ...(additions !== undefined ? { additions } : {}), ...(deletions !== undefined ? { deletions } : {}) })
    }
  }
  return {
    ...(Array.isArray(source.files) ? { files } : {}),
    ...(source.status === 'ok' || source.status === 'error' ? { status: source.status } : {}),
    ...(typeof source.exitCode === 'number' && Number.isInteger(source.exitCode) ? { exitCode: source.exitCode } : {})
  }
}

function createApproval(event: DomainEvent): Approval | undefined {
  const payload = record(event.payload)
  const source = record(payload.approval)
  const id = stringValue(source.id) ?? stringValue(payload.approvalId)
  const taskId = stringValue(source.taskId) ?? stringValue(payload.taskId)
  const executionId = stringValue(source.executionId) ?? stringValue(payload.executionId)
  if (!id || !taskId || !executionId) return undefined
  const status = source.status === 'granted' || source.status === 'rejected' || source.status === 'expired' ? source.status : 'pending'
  return {
    id, projectId: event.projectId, taskId, executionId, status,
    requestedBy: stringValue(source.requestedBy) ?? event.actorId,
    decidedBy: stringValue(source.decidedBy), reason: stringValue(source.reason),
    requestedAt: stringValue(source.requestedAt) ?? nowFor(event), decidedAt: stringValue(source.decidedAt)
  }
}

function withTaskExecution(state: Projection, execution: Execution): Projection {
  const task = state.tasks[execution.taskId]
  if (!task) return state
  const executionIds = task.executionIds.includes(execution.id) ? task.executionIds : [...task.executionIds, execution.id]
  const recordedEvidenceIds = Object.values(state.evidence)
    .filter((item) => item.executionId === execution.id)
    .map((item) => item.id)
  const nextExecution = recordedEvidenceIds.length
    ? { ...execution, result: { summary: execution.result?.summary ?? '', evidenceIds: [...new Set([...(execution.result?.evidenceIds ?? []), ...recordedEvidenceIds])] } }
    : execution
  return {
    ...state,
    executions: { ...state.executions, [execution.id]: nextExecution },
    tasks: { ...state.tasks, [task.id]: { ...task, executionIds, ...(execution.kind === 'consultation' ? {} : { currentExecutionId: execution.id }) } }
  }
}

export function reduceProjection(state: Projection, event: DomainEvent): Projection {
  if (state.seenEventIds[event.id]) return state
  let next: Projection = {
    ...state,
    events: [...state.events, event],
    seenEventIds: { ...state.seenEventIds, [event.id]: true }
  }
  const payload = record(event.payload)

  switch (event.type) {
    case 'terminal.opened': {
      const sessionId = stringValue(payload.sessionId)
      const worktreeId = stringValue(payload.worktreeId)
      if (!sessionId || !worktreeId) return next
      const agent = payload.agent === 'claude-code' || payload.agent === 'codex-cli' || payload.agent === 'cursor-agent' ? payload.agent : undefined
      return { ...next, terminalSessions: { ...next.terminalSessions, [sessionId]: {
        projectId: event.projectId, worktreeId, opened: true, since: stringValue(payload.openedAt) ?? event.occurredAt, ...(agent ? { agent } : {})
      } } }
    }
    case 'terminal.activity.changed': {
      const sessionId = stringValue(payload.sessionId)
      const worktreeId = stringValue(payload.worktreeId)
      const state = payload.state === 'working' || payload.state === 'waiting' || payload.state === 'turn_done' || payload.state === 'closed' ? payload.state : undefined
      if (!sessionId || !worktreeId || !state) return next
      const kind = payload.kind === 'permission' || payload.kind === 'question' || payload.kind === 'auth' ? payload.kind : undefined
      const current = next.terminalSessions[sessionId]
      if (current?.state === 'closed') return next
      return { ...next, terminalSessions: { ...next.terminalSessions, [sessionId]: {
        ...current, projectId: event.projectId, worktreeId, opened: current?.opened ?? false, state, since: stringValue(payload.at) ?? event.occurredAt,
        kind: state === 'waiting' ? kind : undefined,
        ...(current?.agent ? { agent: current.agent } : {})
      } } }
    }
    case 'terminal.closed': {
      const sessionId = stringValue(payload.sessionId)
      const worktreeId = stringValue(payload.worktreeId)
      if (!sessionId || !worktreeId) return next
      const current = next.terminalSessions[sessionId]
      return { ...next, terminalSessions: { ...next.terminalSessions, [sessionId]: {
        ...current, projectId: event.projectId, worktreeId, opened: current?.opened ?? false, state: 'closed', since: stringValue(payload.closedAt) ?? event.occurredAt,
        ...(current?.agent ? { agent: current.agent } : {})
      } } }
    }
    case 'project.created': {
      const source = record(payload.project)
      const project: Project = {
        id: event.projectId,
        name: stringValue(source.name) ?? stringValue(payload.name) ?? event.projectId,
        goal: ownGoal(source.goal) ?? ownGoal(payload.goal) ?? '',
        status: source.status === 'completed' || payload.status === 'completed' ? 'completed' : 'active',
        createdAt: stringValue(source.createdAt) ?? stringValue(payload.createdAt) ?? nowFor(event),
        workspacePath: stringValue(source.workspacePath) ?? stringValue(payload.workspacePath),
        ...(isProjectBadgeColor(source.badgeColor) ? { badgeColor: source.badgeColor } : {}),
        ...(stringValue(source.shortCode) ? { shortCode: stringValue(source.shortCode) } : {}),
        ...(stringValue(source.instructions) ? { instructions: stringValue(source.instructions) } : {}),
        ...(stringValue(source.commitPrefix) ? { commitPrefix: stringValue(source.commitPrefix) } : {}),
        ...(typeof source.autoCleanupWorktree === 'boolean' ? { autoCleanupWorktree: source.autoCleanupWorktree } : {}),
        ...(source.runtimeProfile === 'codex-personal' || source.runtimeProfile === 'claude-personal' || source.runtimeProfile === 'cursor-personal' || source.runtimeProfile === 'openai-api-key' ? { runtimeProfile: source.runtimeProfile } : {}),
        ...(source.runtimeProfiles && Object.keys(record(source.runtimeProfiles)).length ? { runtimeProfiles: record(source.runtimeProfiles) as Project['runtimeProfiles'] } : {}),
        ...(source.reviewPreference === 'always' || source.reviewPreference === 'as-needed' ? { reviewPreference: source.reviewPreference } : payload.reviewPreference === 'always' || payload.reviewPreference === 'as-needed' ? { reviewPreference: payload.reviewPreference } : {})
      }
      return { ...next, projects: { ...next.projects, [project.id]: project } }
    }
    case 'project.workspace.selected': {
      const project = next.projects[event.projectId]
      const workspacePath = stringValue(payload.workspacePath)
      if (!project || !workspacePath) return next
      const sameWorkspace = project.workspacePath === workspacePath
      return { ...next, projects: { ...next.projects, [project.id]: { ...project, workspacePath, ...(sameWorkspace ? {} : { runtimeProfile: undefined, runtimeProfiles: undefined, verificationCommand: undefined, allowedCommands: undefined }) } } }
    }
    case 'project.runtime.profile.selected': {
      const project = next.projects[event.projectId]
      if (!project || project.workspacePath !== payload.workspacePath || (payload.profile !== 'codex-personal' && payload.profile !== 'claude-personal' && payload.profile !== 'cursor-personal' && payload.profile !== 'openai-api-key')) return next
      const provider = payload.provider === 'claude-code' || payload.provider === 'cursor-agent' || payload.provider === 'openai-compatible' ? payload.provider : 'codex-cli'
      return { ...next, projects: { ...next.projects, [project.id]: { ...project, runtimeProfiles: { ...project.runtimeProfiles, [provider]: payload.profile }, runtimeProfile: provider === 'codex-cli' ? payload.profile : project.runtimeProfile } } }
    }
    case 'project.allowed_commands.changed': {
      const project = next.projects[event.projectId]
      if (!project || event.actorId !== 'human') return next
      return { ...next, projects: { ...next.projects, [project.id]: { ...project, allowedCommands: stringArray(payload.commands) } } }
    }
    case 'permission.requested': {
      const request = payload.request as import('../shared/domain').PermissionRequest
      if (!request?.id || request.projectId !== event.projectId) return next
      const run = next.executions[request.executionId]
      const expired = run && !['queued', 'starting', 'running'].includes(run.status)
      return { ...next, permissions: { ...next.permissions, [request.id]: expired ? { ...request, status: 'expired' } : request } }
    }
    case 'permission.decided': {
      const r = next.permissions[stringValue(payload.requestId) ?? '']
      if (!r || r.status !== 'pending' || r.projectId !== event.projectId) return next
      const status = payload.decision === 'expired' ? 'expired' : payload.decision === 'allow_once' || payload.decision === 'allow_always' ? 'allowed' : 'denied'
      return { ...next, permissions: { ...next.permissions, [r.id]: { ...r, status, decidedAt: event.occurredAt } } }
    }
    case 'project.models.changed': {
      const project = next.projects[event.projectId]
      if (!project || event.actorId !== 'human') return next
      return { ...next, projects: { ...next.projects, [project.id]: { ...project, models: record(payload.models) as Project['models'] } } }
    }
    case 'project.verification.changed': {
      const project = next.projects[event.projectId]
      if (!project || event.actorId !== 'human' || project.workspacePath !== payload.workspacePath) return next
      const verificationCommand = isVerificationCommand(payload.command) ? payload.command : undefined
      return { ...next, projects: { ...next.projects, [project.id]: { ...project, verificationCommand } } }
    }
    case 'project.configured': {
      const project = next.projects[event.projectId]
      const name = stringValue(payload.name)
      const goal = ownGoal(payload.goal)
      if (!project || !name || goal === undefined) return next
      const updated: Project = { ...project, name, goal }
      if ('badgeColor' in payload) updated.badgeColor = isProjectBadgeColor(payload.badgeColor) ? payload.badgeColor : undefined
      if ('shortCode' in payload) updated.shortCode = stringValue(payload.shortCode)
      if ('instructions' in payload) updated.instructions = stringValue(payload.instructions)
      if ('commitPrefix' in payload) updated.commitPrefix = stringValue(payload.commitPrefix)
      if (typeof payload.autoCleanupWorktree === 'boolean') updated.autoCleanupWorktree = payload.autoCleanupWorktree
      if (payload.reviewPreference === 'always' || payload.reviewPreference === 'as-needed') updated.reviewPreference = payload.reviewPreference
      return { ...next, projects: { ...next.projects, [project.id]: updated } }
    }
    case 'specialist.registered': {
      const source = record(payload.specialist)
      const id = stringValue(source.id)
      const version = stringValue(source.version)
      const name = stringValue(source.name)
      const mission = stringValue(source.mission)
      if (!id || !version || !name || !mission) return next
      const role = source.role === 'developer' || source.role === 'reviewer' || source.role === 'specialist' ? source.role : undefined
      if (!role) return next
      const specialist: SpecialistDefinition = {
        id, projectId: event.projectId, version, name, role, mission,
        provider: providerValue(source.provider), model: stringValue(source.model), createdAt: stringValue(source.createdAt) ?? nowFor(event)
      }
      return { ...next, specialists: { ...next.specialists, [id]: specialist } }
    }
    case 'agent.created': {
      const source = record(payload.agent)
      const id = stringValue(source.id) ?? stringValue(payload.agentId)
      if (!id) return next
      // Papel desconhecido (e o 'maestro' gravado) é o orquestrador. Logs antigos o chamavam de "Maestro".
      const role = source.role === 'developer' || source.role === 'reviewer' || source.role === 'specialist' || source.role === 'human' ? source.role : MIRANTE_ROLE
      const storedName = stringValue(source.name) ?? stringValue(payload.name) ?? id
      const agent: Agent = {
        id, projectId: event.projectId,
        name: role === MIRANTE_ROLE && storedName === LEGACY_MIRANTE_NAME ? MIRANTE_NAME : storedName,
        role,
        runtime: source.runtime === 'human' ? 'human' : source.runtime === undefined ? 'codex-cli' : isProviderId(source.runtime) ? source.runtime : 'unsupported',
        model: stringValue(source.model) ?? stringValue(payload.model),
        specialistId: stringValue(source.specialistId) ?? stringValue(payload.specialistId),
        specialistVersion: stringValue(source.specialistVersion) ?? stringValue(payload.specialistVersion),
        status: source.status === 'working' || source.status === 'reviewing' || source.status === 'waiting' || source.status === 'blocked' ? source.status : 'idle',
        mission: stringValue(source.mission) ?? stringValue(payload.mission),
        ...(isOfficeAnimal(source.animal) ? { animal: source.animal } : {}),
        ...(isOfficeSeat(source.seat) ? { seat: source.seat } : {})
      }
      return { ...next, agents: { ...next.agents, [id]: agent } }
    }
    case 'connection.created': {
      const connection = record(payload.connection) as unknown as Connection
      if (!stringValue(connection.id)) return next
      return { ...next, connections: { ...next.connections, [connection.id]: { ...connection, projectId: event.projectId } } }
    }
    case 'task.created': {
      const task = createTask(event)
      return task ? { ...next, tasks: { ...next.tasks, [task.id]: task } } : next
    }
    case 'task.queued': {
      const taskId = taskIdFrom(event)
      return taskId ? applyTaskTransition(next, taskId, { type: 'task.queued', reason: payload.reason === 'rework' || payload.reason === 'usage_limit' ? payload.reason : 'created' }, event.occurredAt) : next
    }
    case 'task.started': {
      const taskId = taskIdFrom(event)
      return taskId ? applyTaskTransition(next, taskId, { type: 'task.started' }, event.occurredAt) : next
    }
    case 'task.completed': {
      const taskId = taskIdFrom(event)
      if (!taskId) return next
      next = applyTaskTransition(next, taskId, { type: 'task.completed' }, event.occurredAt)
      const task = next.tasks[taskId]
      const artifactIds = stringArray(payload.artifactIds)
      return task ? { ...next, tasks: { ...next.tasks, [taskId]: { ...task, artifactIds: [...new Set([...task.artifactIds, ...artifactIds])] } } } : next
    }
    case 'task.failed': {
      const taskId = taskIdFrom(event)
      return taskId ? applyTaskTransition(next, taskId, { type: 'task.failed' }, event.occurredAt) : next
    }
    case 'execution.created': {
      const execution = createExecution(event)
      if (!execution) return next
      next = { ...next, executions: { ...next.executions, [execution.id]: execution } }
      const owner = next.agents[execution.agentId]
      if (owner) next = { ...next, agents: { ...next.agents, [owner.id]: { ...owner, activityCount: 0, currentActivity: undefined } } }
      return withTaskExecution(next, execution)
    }
    case 'execution.activity': {
      const agentId = stringValue(payload.agentId)
      const executionId = stringValue(payload.executionId)
      const taskId = stringValue(payload.taskId)
      const agent = agentId ? next.agents[agentId] : undefined
      if (!agent || !executionId || !taskId) return next
      const kind = ['tool_started', 'tool_finished', 'thinking', 'message'].includes(String(payload.kind)) ? payload.kind as NonNullable<Agent['currentActivity']>['kind'] : 'message'
      const tool = ['shell', 'edit', 'read', 'search', 'web', 'other'].includes(String(payload.tool)) ? payload.tool as NonNullable<Agent['currentActivity']>['tool'] : 'other'
      const actionCount = typeof payload.actionCount === 'number' && Number.isFinite(payload.actionCount) ? Math.max(0, Math.floor(payload.actionCount)) : 0
      const activityCount = (agent.activityCount ?? 0) + actionCount
      return { ...next, agents: { ...next.agents, [agent.id]: { ...agent, activityCount, currentActivity: { kind, tool, target: stringValue(payload.target) ?? '', since: event.occurredAt, executionId, ...(stringValue(payload.command) ? { command: stringValue(payload.command) } : {}), ...(payload.status === 'ok' || payload.status === 'error' ? { status: payload.status } : {}) } } } }
    }
    case 'execution.starting':
    case 'execution.started':
    case 'execution.succeeded':
    case 'execution.failed':
    case 'execution.cancelled':
    case 'execution.timed_out': {
      const executionId = executionIdFrom(event)
      if (!executionId) return next
      try { next = updateExecution(next, executionId, event.type, payload, nowFor(event)) } catch { return next }
      const execution = next.executions[executionId]
      if (!execution) return next
      if (['execution.succeeded', 'execution.failed', 'execution.cancelled', 'execution.timed_out'].includes(event.type)) {
        for (const r of Object.values(next.permissions)) {
          if (r.executionId === executionId && r.status === 'pending') {
            next.permissions = { ...next.permissions, [r.id]: { ...r, status: 'expired', decidedAt: event.occurredAt } }
          }
        }
        const owner = next.agents[execution.agentId]
        if (owner?.currentActivity?.executionId === executionId) next = { ...next, agents: { ...next.agents, [owner.id]: { ...owner, currentActivity: undefined } } }
      }
      if (event.type === 'execution.started' && execution.kind === 'implementation') {
        try { next = applyTaskTransition(next, execution.taskId, { type: 'execution.started', kind: execution.kind }, event.occurredAt) } catch { /* projector remains tolerant of old/out-of-order logs */ }
      }
      if (event.type === 'execution.succeeded' && execution.kind === 'implementation') {
        const task = next.tasks[execution.taskId]
        const evidenceIds = stringArray(payload.evidenceIds)
        if (task && evidenceIds.length) next = { ...next, tasks: { ...next.tasks, [task.id]: { ...task, artifactIds: [...new Set([...task.artifactIds, ...evidenceIds])] } } }
      }
      if ((event.type === 'execution.failed' || event.type === 'execution.cancelled' || event.type === 'execution.timed_out') && execution.kind === 'implementation' && !(event.type === 'execution.cancelled' && payload.usageLimit)) {
        try { next = applyTaskTransition(next, execution.taskId, { type: 'task.failed' }, event.occurredAt) } catch { /* see comment above */ }
      }
      return next
    }
    case 'execution.commit.created':
    case 'execution.integrated': {
      const executionId = executionIdFrom(event)
      const execution = executionId ? next.executions[executionId] : undefined
      const commitSha = stringValue(payload.commitSha)
      if (!execution || !commitSha) return next
      const targetBranch = stringValue(payload.targetBranch)
      const targetHeadAfter = stringValue(payload.targetHeadAfter)
      return { ...next, executions: { ...next.executions, [execution.id]: {
        ...execution,
        commitSha,
        ...(event.type === 'execution.integrated' ? {
          integratedAt: stringValue(payload.integratedAt) ?? event.occurredAt,
          ...(targetBranch ? { integratedBranch: targetBranch } : {}),
          ...(targetHeadAfter ? { integratedHeadSha: targetHeadAfter } : {}),
          lastIntegrationError: undefined
        } : {})
      } } }
    }
    case 'execution.pull_request.opened':
    case 'execution.pull_request.updated':
    case 'execution.pull_request.failed': {
      const execution = next.executions[executionIdFrom(event) ?? '']
      if (!execution || execution.projectId !== event.projectId) return next
      const patch = event.type === 'execution.pull_request.failed'
        ? { lastPullRequestError: { reason: stringValue(payload.reason) ?? '', occurredAt: event.occurredAt } }
        : { pullRequest: payload.pullRequest as Execution['pullRequest'], lastPullRequestError: undefined }
      return { ...next, executions: { ...next.executions, [execution.id]: { ...execution, ...patch } } }
    }
    case 'execution.pull_request.checked': {
      const execution = next.executions[executionIdFrom(event) ?? '']
      const checks = record(payload.checks)
      const state = checks.state
      if (!execution || execution.projectId !== event.projectId || !execution.pullRequest ||
          typeof checks.sha !== 'string' || typeof checks.checkedAt !== 'string' ||
          !['pending', 'passed', 'failed', 'none'].includes(String(state)) || !Array.isArray(checks.failed)) return next
      const failed = checks.failed.flatMap((item) => {
        const entry = record(item)
        if (typeof entry.name !== 'string') return []
        return [{ name: entry.name, ...(typeof entry.url === 'string' ? { url: entry.url } : {}) }]
      })
      const pullRequest = { ...execution.pullRequest, headSha: checks.sha, checks: { sha: checks.sha, state: state as PullRequestChecks['state'], failed, checkedAt: checks.checkedAt } }
      return { ...next, executions: { ...next.executions, [execution.id]: { ...execution, pullRequest } } }
    }
    case 'execution.pull_request.commit_added': {
      const originalId = stringValue(payload.executionId)
      const fixExecutionId = stringValue(payload.fixExecutionId)
      const taskId = stringValue(payload.taskId)
      const headSha = stringValue(payload.headSha)
      const original = originalId ? next.executions[originalId] : undefined
      const fix = fixExecutionId ? next.executions[fixExecutionId] : undefined
      const fixTask = fix ? next.tasks[fix.taskId] : undefined
      if (!original || original.projectId !== event.projectId || !original.pullRequest || !fix || fix.projectId !== event.projectId ||
          !taskId || original.taskId !== taskId || !headSha || !fixTask || fixTask.ciFix?.executionId !== original.id ||
          fixTask.ciFix.sha !== fix.isolationBaseSha) return next
      const { checks: _oldChecks, ...basePullRequest } = original.pullRequest
      const pullRequest = { ...basePullRequest, headSha }
      const { checks: _fixChecks, ...fixPullRequest } = fix.pullRequest ?? original.pullRequest
      return { ...next, executions: {
        ...next.executions,
        [original.id]: { ...original, pullRequest },
        [fix.id]: { ...fix, pullRequest: { ...fixPullRequest, headSha } }
      } }
    }
    case 'execution.integration.failed': {
      const executionId = executionIdFrom(event)
      const execution = executionId ? next.executions[executionId] : undefined
      const reason = stringValue(payload.reason)
      if (!execution || !reason) return next
      return { ...next, executions: { ...next.executions, [execution.id]: {
        ...execution,
        lastIntegrationError: {
          reason,
          targetBranch: stringValue(payload.targetBranch) ?? '',
          targetHeadSha: stringValue(payload.targetHeadSha) ?? '',
          sourceCommitSha: stringValue(payload.sourceCommitSha) ?? execution.commitSha ?? '',
          occurredAt: stringValue(payload.occurredAt) ?? event.occurredAt
        }
      } } }
    }
    case 'evidence.recorded': {
      const evidence = createEvidence(event)
      if (!evidence) return next
      const execution = next.executions[evidence.executionId]
      if (execution) {
        const ids = execution.result?.evidenceIds ?? []
        const result = { summary: execution.result?.summary ?? '', evidenceIds: ids.includes(evidence.id) ? ids : [...ids, evidence.id] }
        next = { ...next, executions: { ...next.executions, [execution.id]: { ...execution, result } } }
      }
      return { ...next, evidence: { ...next.evidence, [evidence.id]: evidence } }
    }
    case 'review.requested': {
      const taskId = taskIdFrom(event)
      if (!taskId) return next
      try { next = applyTaskTransition(next, taskId, { type: 'review.requested' }, event.occurredAt) } catch { return next }
      const reviewExecutionId = stringValue(payload.reviewExecutionId)
      const subjectExecutionId = stringValue(payload.subjectExecutionId)
      if (reviewExecutionId && next.executions[reviewExecutionId]) {
        const review = next.executions[reviewExecutionId]
        next = { ...next, executions: { ...next.executions, [review.id]: { ...review, parentExecutionId: subjectExecutionId ?? review.parentExecutionId } } }
      }
      return next
    }
    case 'review.completed': {
      const taskId = taskIdFrom(event)
      if (!taskId) return next
      try { next = applyTaskTransition(next, taskId, { type: 'review.completed', approved: payload.approved === true }, event.occurredAt) } catch { return next }
      if (payload.approved === true) return next
      const task = next.tasks[taskId]
      return task ? { ...next, tasks: { ...next.tasks, [taskId]: { ...task, currentExecutionId: undefined } } } : next
    }
    case 'approval.requested': {
      const approval = createApproval(event)
      if (!approval) return next
      try { next = applyTaskTransition(next, approval.taskId, { type: 'approval.requested' }, event.occurredAt) } catch { return next }
      return { ...next, approvals: { ...next.approvals, [approval.id]: approval } }
    }
    case 'human.approval.requested': {
      const taskId = taskIdFrom(event)
      const approvalId = stringValue(payload.approvalId) ?? `approval:${event.id}`
      if (!taskId) return next
      try { next = applyTaskTransition(next, taskId, { type: 'approval.requested' }, event.occurredAt) } catch { return next }
      const approval: Approval = {
        id: approvalId, projectId: event.projectId, taskId,
        executionId: stringValue(payload.executionId) ?? next.tasks[taskId]?.currentExecutionId ?? '',
        status: 'pending', requestedBy: event.actorId, requestedAt: nowFor(event)
      }
      return { ...next, approvals: { ...next.approvals, [approval.id]: approval } }
    }
    case 'approval.granted':
    case 'human.approval.granted':
    case 'approval.rejected':
    case 'approval.expired': {
      const taskId = taskIdFrom(event)
      if (!taskId) return next
      const approvalId = stringValue(payload.approvalId)
      const approval = approvalId ? next.approvals[approvalId] : Object.values(next.approvals).find((item) => item.taskId === taskId && item.status === 'pending')
      if (!approval || approval.status !== 'pending') return next
      const isGranted = event.type === 'approval.granted' || event.type === 'human.approval.granted'
      const status = isGranted ? 'granted' : event.type === 'approval.rejected' ? 'rejected' : 'expired'
      try { next = applyTaskTransition(next, taskId, { type: isGranted ? 'approval.granted' : status === 'rejected' ? 'approval.rejected' : 'approval.expired' }, event.occurredAt) } catch { return next }
      return { ...next, approvals: { ...next.approvals, [approval.id]: { ...approval, status, decidedBy: event.actorId, reason: stringValue(payload.reason), decidedAt: nowFor(event) } } }
    }
    case 'agent.runtime.changed': {
      const agentId = stringValue(payload.agentId)
      const agent = agentId ? next.agents[agentId] : undefined
      if (!agent || !isProviderId(payload.provider)) return next
      const model = stringValue(payload.model)
      return { ...next, agents: { ...next.agents, [agent.id]: { ...agent, runtime: payload.provider, model } } }
    }
    case 'agent.configured': {
      const agentId = stringValue(payload.agentId)
      const agent = agentId ? next.agents[agentId] : undefined
      if (!agent || agent.runtime === 'human' || agent.role === 'human') return next
      const updated: Agent = { ...agent }
      const name = stringValue(payload.name)
      if (name) updated.name = name
      if ('mission' in payload) updated.mission = stringValue(payload.mission)
      if (isProviderId(payload.provider)) updated.runtime = payload.provider
      if ('model' in payload) updated.model = stringValue(payload.model)
      if (isOfficeAnimal(payload.animal)) updated.animal = payload.animal
      return { ...next, agents: { ...next.agents, [agent.id]: updated } }
    }
    case 'agent.status.changed': {
      const agentId = stringValue(payload.agentId)
      const status = payload.status
      if (!agentId || !next.agents[agentId]) return next
      const allowed = status === 'idle' || status === 'working' || status === 'reviewing' || status === 'waiting' || status === 'blocked'
      return { ...next, agents: { ...next.agents, [agentId]: { ...next.agents[agentId], status: allowed ? status : 'idle' } } }
    }
    case 'context.shared': {
      const source = record(payload.context)
      const id = stringValue(source.id) ?? stringValue(payload.contextId)
      if (!id) return next
      const context: Context = {
        id,
        projectId: event.projectId,
        taskId: stringValue(source.taskId) ?? stringValue(payload.taskId) ?? '',
        sourceAgentId: stringValue(source.sourceAgentId) ?? stringValue(payload.sourceAgentId) ?? event.actorId,
        kind: contextKindValue(source.kind ?? payload.kind),
        content: stringValue(source.content) ?? stringValue(payload.content) ?? '',
        audienceIds: stringArray(source.audienceIds ?? payload.audienceIds),
        executionId: stringValue(source.executionId) ?? stringValue(payload.executionId),
        evidenceIds: stringArray(source.evidenceIds ?? payload.evidenceIds),
        createdAt: stringValue(source.createdAt) ?? stringValue(payload.createdAt) ?? event.occurredAt,
        throughEventId: stringValue(source.throughEventId) ?? stringValue(payload.throughEventId)
      }
      return { ...next, contexts: { ...next.contexts, [id]: context } }
    }
    case 'plan.proposed': {
      const plan = record(payload.plan) as unknown as PlanProposal
      if (!plan.id || !Array.isArray(plan.specialists) || !Array.isArray(plan.tasks)) return next
      return { ...next, plans: { ...next.plans, [plan.id]: plan } }
    }
    case 'plan.edited': {
      const edited = record(payload.plan) as unknown as PlanProposal
      if (!edited.id || !Array.isArray(edited.specialists) || !Array.isArray(edited.tasks)) return next
      const current = next.plans[edited.id]
      if (!current || current.status !== 'proposed') return next
      return { ...next, plans: { ...next.plans, [edited.id]: edited } }
    }
    case 'plan.applied':
    case 'plan.rejected': {
      const planId = stringValue(payload.planId)
      const plan = planId ? next.plans[planId] : undefined
      if (!plan || plan.status !== 'proposed') return next
      return { ...next, plans: { ...next.plans, [plan.id]: {
        ...plan, status: event.type === 'plan.applied' ? 'applied' : 'rejected', decidedAt: stringValue(payload.decidedAt) ?? event.occurredAt
      } } }
    }
    case 'policy.configured': {
      const policy = record(payload.policy) as unknown as PolicyConfig
      if (!policy.id || !policy.rules) return next
      return { ...next, policies: { ...next.policies, [policy.id]: policy } }
    }
    case 'policy.evaluated': {
      const decision = record(payload.decision) as unknown as PolicyDecision
      if (!decision.id || !decision.action) return next
      return { ...next, policyDecisions: { ...next.policyDecisions, [decision.id]: decision } }
    }
    case 'provider.usage_limit.paused': {
      const provider = providerValue(payload.provider)
      const pausedAt = stringValue(payload.pausedAt)
      const message = stringValue(payload.message)
      if (!pausedAt || !message) return next
      const resetsAt = stringValue(payload.resetsAt)
      return { ...next, usageLimits: { ...next.usageLimits, [provider]: { pausedAt, ...(resetsAt ? { resetsAt } : {}), message } } }
    }
    case 'provider.usage_limit.cleared': {
      const provider = providerValue(payload.provider)
      const { [provider]: _cleared, ...usageLimits } = next.usageLimits
      return { ...next, usageLimits }
    }
    case 'message.sent': {
      const from = stringValue(payload.from)
      const to = stringValue(payload.to)
      const outcome = payload.outcome === 'failed' || payload.outcome === 'stopped' ? payload.outcome : undefined
      // Resposta que falhou antes de escrever qualquer coisa ainda é registrada: tem motivo e "Tentar de novo".
      const body = stringValue(payload.body) ?? (outcome && typeof payload.body === 'string' ? '' : undefined)
      if (!from || !to || body === undefined) return next
      const act = payload.act === 'request' || payload.act === 'query' || payload.act === 'propose' || payload.act === 'done' ? payload.act : 'inform'
      const actions = sanitizeMiranteActions(payload.actions, { allowSystem: true })
      const failureReason = outcome ? stringValue(payload.failureReason) : undefined
      return { ...next, messages: { ...next.messages, [event.id]: {
        id: event.id, projectId: event.projectId, taskId: stringValue(payload.taskId) ?? '',
        threadId: stringValue(payload.threadId) ?? event.correlationId, from, to, act, body,
        occurredAt: event.occurredAt, replyTo: stringValue(payload.replyTo),
        executionId: stringValue(payload.executionId) ?? stringValue(payload.runId),
        ...(actions.length ? { actions } : {}), ...(outcome ? { outcome } : {}), ...(failureReason ? { failureReason } : {})
      } } }
    }
    default:
      return next
  }
}

export function projectEvents(events: DomainEvent[]): Projection {
  return events.map(normalizeEventProjectId).reduce(reduceProjection, emptyProjection())
}

export interface HumanStopInfo {
  execution?: Execution
}

export function hasHumanStopRequest(state: Projection, executionId: string): boolean {
  return state.events.some((event) =>
    event.type === 'execution.stop.requested'
    && event.actorId === 'human'
    && stringValue(record(event.payload).executionId) === executionId
  )
}

/**
 * Deriva do Event Log se a tarefa terminou em `failed` por parada explícita do humano.
 * Retorna `undefined` para falhas comuns, cancelamentos de shutdown ou erro interno,
 * logs legados sem `actorId: 'human'` e tarefas já retomadas posteriormente.
 */
export function findHumanStop(state: Projection, taskId: string): HumanStopInfo | undefined {
  const task = state.tasks[taskId]
  if (!task || task.status !== 'failed') return undefined
  const latestExecution = task.executionIds
    .map((id) => state.executions[id])
    .filter((item): item is Execution => Boolean(item) && item.kind !== 'consultation' && item.kind !== 'planning')
    .at(-1)
  if (latestExecution) {
    if (hasHumanStopRequest(state, latestExecution.id)) return { execution: latestExecution }
    const cancelledByHuman = state.events.some((event) =>
      event.type === 'execution.cancelled'
      && event.actorId === 'human'
      && stringValue(record(event.payload).executionId) === latestExecution.id
    )
    if (cancelledByHuman) return { execution: latestExecution }
    if (['failed', 'cancelled', 'timed_out'].includes(latestExecution.status)) return undefined
  }
  for (let index = state.events.length - 1; index >= 0; index -= 1) {
    const event = state.events[index]
    const payload = record(event.payload)
    if (event.type === 'task.queued' || event.type === 'task.started' || event.type === 'task.completed') {
      if (stringValue(payload.taskId) === taskId) return undefined
      continue
    }
    if (event.type === 'task.failed' && stringValue(payload.taskId) === taskId && event.actorId === 'human') {
      return { execution: latestExecution }
    }
  }
  return undefined
}

export function isTaskStoppedByHuman(state: Projection, taskId: string): boolean {
  return Boolean(findHumanStop(state, taskId))
}
