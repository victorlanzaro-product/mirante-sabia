import type { ProjectModels } from '../shared/work-models'
import { redactBounded } from './redaction'
import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { isProjectBadgeColor, isProviderId, LEGACY_PROJECT_ID } from '../shared/domain'
import { isOfficeAnimal, isOfficeSeat } from '../shared/animals'
import { evaluateApprovalDiff } from '../shared/approval-diff'
import { resolvePlanSpecialistAgents } from '../shared/plan-agents'
import { EventBus } from '../core/event-bus'
import { projectScope, requestedProjectId } from './project-context'
import type { Agent, Approval, Connection, ConnectionKind, EventType, Context, PlanProposal, PlanTask, PolicyAction, PolicyEffect, Project, ProjectBadgeColor, ResourceLimits, SpecialistDefinition, Task, ProviderId } from '../shared/domain'
import type { AgentInstructionInput, CreateAgentInput, IntegrateExecutionInput, IntegrateExecutionResult, IntegrationPreview, NotificationPreferences, PlanEditInput, PlanEditResult, PreviewIntegrationInput, WorktreeSettingsInfo } from '../shared/bridge'
import { inspectIntegrationTarget, integrateWriterCommitVerified, readWorktreeInclude, worktreeRootPath, writeWorktreeInclude } from './git-workspace'
import type { createWorkspaceCleanup } from './workspace-cleanup'
import { getNotificationPreferences, saveNotificationPreferences } from './preferences-store'
import { assertDistinctResolvedPlanAgents, topologicalTasks, validatePlanDraft } from './plan'
import { compactTaskMemory } from './memory-service'
import { configurePolicy, evaluatePolicy } from './policy-service'
import { exportAuditBundle } from './audit-service'
import { ipcProjectId, ipcScoped } from './active-project'
import { isVerificationCommand } from '../shared/verification-command'
import { CURSOR_WRITE_BLOCK_MESSAGE, providerCanImplement } from '../shared/provider-capabilities'

const taskId = 'task-calculator'
const correlationId = 'run-calculator'

const now = () => new Date().toISOString()

export interface ReviewDecisionInput {
  projectId?: string
  taskId: string
  reviewExecutionId: string
  subjectExecutionId: string
  approved: boolean
  notes: string
  evidenceIds?: string[]
}

export interface ApprovalDecisionInput {
  projectId?: string
  approvalId: string
  approved: boolean
  reason?: string
}
export interface PlanDecisionInput { planId: string; approved: boolean; reason?: string; projectId?: string }

export interface ShareContextInput {
  projectId?: string
  taskId: string
  content: string
  /** Additional recipients; task assignee and its connected reviewers are automatic. */
  audienceIds?: string[]
}

export interface CreateTaskInput {
  projectId?: string
  title: string
  objective: string
  scope?: string
  acceptanceCriteria: string[]
  assigneeId?: string
  reviewerId?: string
  dependencyIds?: string[]
  /** Só o Main define: o IPC descarta este campo. */
  mode?: 'quick'
  /** Só o Main define ao criar uma tarefa de correção de CI. */
  ciFix?: { executionId: string; sha: string }
}

export interface ConfigureProjectInput { name: string; goal: string; badgeColor?: ProjectBadgeColor | ''; shortCode?: string; instructions?: string; commitPrefix?: string; autoCleanupWorktree?: boolean; reviewPreference?: 'always' | 'as-needed'; projectId?: string }
export interface ConfigureAgentInput { agentId: string; name?: string; mission?: string; provider?: ProviderId; model?: string; animal?: string; projectId?: string }
export interface CreateProjectInput { name: string; workspacePath: string }
export interface SendMessageInput { taskId: string; to: string; body: string; act?: 'request' | 'query' | 'propose' | 'inform'; projectId?: string }
export type { CreateAgentInput } from '../shared/bridge'
export interface CreateConnectionInput { sourceId: string; targetId: string; kind: ConnectionKind; projectId?: string }

const requireText = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} is required.`)
  return value.trim()
}

export const optionalModel = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined
  const model = requireText(value, 'model')
  if (model.length > 120) throw new Error('model must be at most 120 characters.')
  if (/\s/.test(model)) throw new Error('model must not contain whitespace.')
  return model
}

export async function shareTaskContext(bus: EventBus, raw: ShareContextInput): Promise<Context> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const taskIdValue = requireText(raw?.taskId, 'taskId')
  const content = requireText(raw?.content, 'content')
  const additionalAudienceIds = Array.isArray(raw?.audienceIds)
    ? [...new Set(raw.audienceIds.map((id) => requireText(id, 'audienceId')))]
    : []
  const state = await projection(bus)
  const task = state.tasks[taskIdValue]
  if (!task) throw new Error('Task does not exist.')
  const routedReviewerIds = Object.values(state.connections)
    .filter((connection) => connection.kind === 'reviews' && connection.sourceId === task.assigneeId)
    .map((connection) => connection.targetId)
  const audienceIds = [...new Set([task.assigneeId, ...routedReviewerIds, ...additionalAudienceIds])]
  for (const audienceId of audienceIds) if (!state.agents[audienceId]) throw new Error(`Audience agent does not exist: ${audienceId}`)
  const context: Context = {
    id: randomUUID(), projectId, taskId: taskIdValue, sourceAgentId: 'human', kind: 'operator_instruction',
    content, audienceIds, evidenceIds: [], createdAt: now()
  }
  await emit(bus, 'context.shared', 'human', { context }, taskIdValue)
  return context
}

export async function createTask(bus: EventBus, raw: CreateTaskInput): Promise<{ taskId: string }> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const title = requireText(raw?.title, 'title')
  const objective = requireText(raw?.objective, 'objective')
  const scope = typeof raw?.scope === 'string' && raw.scope.trim() ? raw.scope.trim() : undefined
  const acceptanceCriteria = Array.isArray(raw?.acceptanceCriteria)
    ? raw.acceptanceCriteria.map((item) => requireText(item, 'acceptanceCriterion')).filter(Boolean)
    : []
  if (!acceptanceCriteria.length) throw new Error('At least one acceptance criterion is required.')
  const state = await projection(bus)
  if (!state.projects[projectId]) throw new Error('Project does not exist.')
  const requestedAssigneeId = typeof raw?.assigneeId === 'string' && raw.assigneeId.trim() && raw.assigneeId.trim() !== 'auto' ? raw.assigneeId.trim() : undefined
  // Quem revisa não implementa: um plano aplicado liga o revisor ao Mirante por último, e ele recebia o próximo pedido.
  const reviewerIds = new Set(Object.values(state.connections).filter((connection) => connection.kind === 'reviews').map((connection) => connection.targetId))
  const isExecutor = (agent: Agent) => agent.runtime !== 'human' && agent.role !== 'maestro' && agent.role !== 'human' && agent.role !== 'reviewer'
  const canImplement = (agent: Agent) => isExecutor(agent) && (agent.role === 'developer' || !reviewerIds.has(agent.id))
  // Especialistas que revisam uns aos outros também executam: só quem tem revisor próprio entra aqui.
  const reviewedIds = new Set(Object.values(state.connections).filter((connection) => connection.kind === 'reviews').map((connection) => connection.sourceId))
  const delegatedDeveloper = Object.values(state.connections)
    .filter((connection) => connection.kind === 'delegates' && connection.sourceId === 'maestro')
    .map((connection) => state.agents[connection.targetId])
    .filter((agent): agent is Agent => Boolean(agent) && canImplement(agent))
    .at(-1)
  const assigneeId = requestedAssigneeId ?? delegatedDeveloper?.id ?? Object.values(state.agents).find(canImplement)?.id ?? Object.values(state.agents).find((agent) => isExecutor(agent) && reviewedIds.has(agent.id))?.id
  if (!assigneeId) throw new Error('Falta no time quem execute este pedido: quem só revisa não recebe tarefas. Adicione um agente com o papel de Dev e envie de novo.')
  if (!state.agents[assigneeId] || state.agents[assigneeId].role === 'maestro' || state.agents[assigneeId].role === 'human' || state.agents[assigneeId].runtime === 'human') throw new Error('Executable specialist agent does not exist.')
  const connectedReviewerId = Object.values(state.connections).find((connection) => connection.kind === 'reviews' && connection.sourceId === assigneeId)?.targetId
  const reviewerId = typeof raw?.reviewerId === 'string' && raw.reviewerId.trim() ? raw.reviewerId.trim() : connectedReviewerId
  if (reviewerId && (!state.agents[reviewerId] || reviewerId === assigneeId || state.agents[reviewerId].role === 'maestro' || state.agents[reviewerId].role === 'human' || state.agents[reviewerId].runtime === 'human')) throw new Error('Reviewer must be a distinct executable specialist.')
  if (state.projects[projectId].reviewPreference === 'always' && !reviewerId) throw new Error('Este projeto exige revisor em cada tarefa.')
  const dependencyIds = Array.isArray(raw?.dependencyIds) ? [...new Set(raw.dependencyIds.map((id) => requireText(id, 'dependencyId')))] : []
  for (const dependencyId of dependencyIds) if (!state.tasks[dependencyId]) throw new Error(`Dependency task does not exist: ${dependencyId}`)
  const ciFix = raw?.ciFix
  if (ciFix && (typeof ciFix.executionId !== 'string' || !ciFix.executionId.trim() || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(ciFix.sha))) throw new Error('Correção de CI inválida.')
  const createdAt = now()
  const createdTaskId = randomUUID()
  const task: Task = {
    id: createdTaskId, projectId, title, objective, scope, acceptanceCriteria, dependencyIds,
    assigneeId, ...(reviewerId ? { reviewerId } : {}), ...(raw?.mode === 'quick' ? { mode: 'quick' as const } : {}), ...(ciFix ? { ciFix: { executionId: ciFix.executionId, sha: ciFix.sha } } : {}), status: 'draft', artifactIds: [], executionIds: [], createdAt, updatedAt: createdAt
  }
  await emit(bus, 'task.created', 'human', { task }, createdTaskId)
  if (!dependencyIds.length || dependencyIds.every((dependencyId) => isDependencyReadyForDependents(state, dependencyId))) {
    await emit(bus, 'task.queued', 'maestro', { taskId: createdTaskId, reason: 'created' }, createdTaskId)
  }
  return { taskId: createdTaskId }
}

export async function configureProject(bus: EventBus, raw: ConfigureProjectInput): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const name = requireText(raw?.name, 'name')
  if (typeof raw?.goal !== 'string') throw new Error('O objetivo do projeto deve ser um texto.')
  const goal = raw.goal.trim()
  const state = await projection(bus)
  if (!state.projects[projectId]) throw new Error('Project does not exist.')
  const payload: { name: string; goal: string; badgeColor?: ProjectBadgeColor | null; shortCode?: string | null; instructions?: string | null; commitPrefix?: string | null; autoCleanupWorktree?: boolean; reviewPreference?: 'always' | 'as-needed' } = { name, goal }
  if (raw && 'badgeColor' in raw && raw.badgeColor !== undefined) {
    if (raw.badgeColor === '') payload.badgeColor = null
    else if (isProjectBadgeColor(raw.badgeColor)) payload.badgeColor = raw.badgeColor
    else throw new Error(`Cor do projeto inválida: ${String(raw.badgeColor)}.`)
  }
  if (raw && 'shortCode' in raw && raw.shortCode !== undefined) {
    if (typeof raw.shortCode !== 'string') throw new Error('Sigla do projeto deve ser um texto.')
    const trimmed = raw.shortCode.trim().toLocaleUpperCase('pt-BR')
    if (trimmed.length > 3) throw new Error('A sigla do projeto deve ter no máximo 3 caracteres.')
    payload.shortCode = trimmed || null
  }
  if (raw && 'instructions' in raw && raw.instructions !== undefined) {
    if (typeof raw.instructions !== 'string') throw new Error('Instruções do projeto devem ser um texto.')
    const trimmed = raw.instructions.trim()
    if (trimmed.length > 4000) throw new Error('As instruções do projeto devem ter no máximo 4000 caracteres.')
    payload.instructions = trimmed || null
  }
  if (raw && 'commitPrefix' in raw && raw.commitPrefix !== undefined) {
    if (typeof raw.commitPrefix !== 'string') throw new Error('Prefixo de commit deve ser um texto.')
    const trimmed = raw.commitPrefix.trim()
    if (/[\r\n]/.test(trimmed) || trimmed.length > 30) throw new Error('O prefixo de commit deve ter até 30 caracteres em uma única linha.')
    payload.commitPrefix = trimmed || null
  }
  if (raw && typeof raw.autoCleanupWorktree === 'boolean') {
    payload.autoCleanupWorktree = raw.autoCleanupWorktree
  }
  if (raw && raw.reviewPreference !== undefined) {
    if (raw.reviewPreference !== 'always' && raw.reviewPreference !== 'as-needed') throw new Error('Review preference must be always or as-needed.')
    payload.reviewPreference = raw.reviewPreference
  }
  await emit(bus, 'project.configured', 'human', payload, `project:${projectId}`)
}

export async function selectRuntimePersonalProfile(bus: EventBus, provider: ProviderId, requestedProjectId?: string): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, requestedProjectId)
  const profile = provider === 'codex-cli' ? 'codex-personal' : provider === 'claude-code' ? 'claude-personal' : provider === 'cursor-agent' ? 'cursor-personal' : undefined
  if (!profile) throw new Error(`Não há perfil pessoal suportado para ${provider}.`)
  const state = await projection(bus)
  const workspacePath = state.projects[projectId]?.workspacePath
  if (!workspacePath) throw new Error('Escolha um workspace antes de declarar o perfil pessoal.')
  await emit(bus, 'project.runtime.profile.selected', 'human', { provider, profile, workspacePath }, `project:${projectId}`)
}

/** Libera um único comando para o agente escritor rodar sem perguntar. Texto vazio retira a permissão. */
export async function setProjectModels(bus: EventBus, input: { projectId?: string; models: ProjectModels }) {
  const { projectId, projection, emit } = projectScope(bus, input.projectId)
  await projection(bus)
  if (!input.models || typeof input.models !== 'object' || Array.isArray(input.models)) throw new Error('Escolha modelos válidos.')
  const models: ProjectModels = {}
  for (const key of ['quick', 'standard', 'review'] as const) {
    const choice = input.models[key]
    if (choice === undefined) continue
    if (!choice || !['claude-code', 'codex-cli', 'cursor-agent'].includes(choice.provider) || typeof choice.model !== 'string' ||
        /\s/.test(choice.model) || choice.model.length > 120 || redactBounded(choice.model) !== choice.model) throw new Error('Informe um modelo válido, sem espaços.')
    const model = optionalModel(choice.model)
    if (model) models[key] = { provider: choice.provider, model }
  }
  await emit(bus, 'project.models.changed', 'human', { models }, 'project:' + projectId)
}

export async function setVerificationCommand(bus: EventBus, rawCommand: string, requestedProjectId?: string): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, requestedProjectId)
  if (typeof rawCommand !== 'string') throw new Error('O comando de verificação deve ser um texto. Envie texto vazio para retirar a permissão.')
  const command = rawCommand.trim()
  if (command && !isVerificationCommand(command)) throw new Error('Informe um comando único, sem encadear, redirecionar ou usar curinga. Exemplo: npm test.')
  const workspacePath = (await projection(bus)).projects[projectId]?.workspacePath
  if (!workspacePath) throw new Error('Escolha um workspace antes de definir o comando de verificação.')
  await emit(bus, 'project.verification.changed', 'human', { ...(command ? { command } : {}), workspacePath }, `project:${projectId}`)
}

export const selectCodexPersonalProfile = (bus: EventBus, projectId?: string) => selectRuntimePersonalProfile(bus, 'codex-cli', projectId ?? LEGACY_PROJECT_ID)

export async function setAgentRuntime(bus: EventBus, raw: { agentId: string; provider: string; model?: string; projectId?: string }): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const agentId = requireText(raw?.agentId, 'agentId')
  if (!isProviderId(raw?.provider) || raw.provider === 'openai-compatible') throw new Error(`Provider não registrado: ${String(raw?.provider)}.`)
  const model = optionalModel(raw?.model)
  const state = await projection(bus)
  const agent = state.agents[agentId]
  if (!agent) throw new Error(`Agente não encontrado: ${agentId}.`)
  if (agent.runtime === 'human' || agent.role === 'human') throw new Error('Não é possível configurar runtime para o agente humano.')
  if (agent.role === 'developer' && !providerCanImplement(raw.provider)) throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)
  if (Object.values(state.executions).some((execution) => execution.agentId === agentId && ['queued', 'starting', 'running'].includes(execution.status))) throw new Error(`O agente ${agent.name} tem uma execução ativa; aguarde o término para trocar o runtime.`)
  // ProviderId is a compile-time union; runtime registration is verified by the app registry before dispatch.
  await emit(bus, 'agent.runtime.changed', 'human', { agentId, provider: raw.provider, ...(model ? { model } : {}) }, `agent:${agentId}`)
}

export async function configureAgent(bus: EventBus, raw: ConfigureAgentInput): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const agentId = requireText(raw?.agentId, 'agentId')
  const state = await projection(bus)
  const agent = state.agents[agentId]
  if (!agent) throw new Error(`Agente não encontrado: ${agentId}.`)
  if (agent.runtime === 'human' || agent.role === 'human') throw new Error('Não é possível configurar o agente humano.')
  if (agent.role === 'developer' && raw.provider !== undefined && !providerCanImplement(raw.provider)) throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)

  const payload: { agentId: string; name?: string; mission?: string | null; provider?: ProviderId; model?: string | null; animal?: string } = { agentId }
  const hasRuntimeChange = raw.provider !== undefined || 'model' in raw
  if (hasRuntimeChange && Object.values(state.executions).some((execution) => execution.agentId === agentId && ['queued', 'starting', 'running'].includes(execution.status))) {
    throw new Error(`O agente ${agent.name} tem uma execução ativa; aguarde o término para trocar ferramenta ou modelo.`)
  }

  if (raw.name !== undefined) {
    const name = requireText(raw.name, 'name')
    if (name.length > 60) throw new Error('O nome do agente deve ter no máximo 60 caracteres.')
    payload.name = name
  }
  if ('mission' in raw && raw.mission !== undefined) {
    if (typeof raw.mission !== 'string') throw new Error('A missão do agente deve ser um texto.')
    const trimmed = raw.mission.trim()
    if (trimmed.length > 2000) throw new Error('A missão do agente deve ter no máximo 2000 caracteres.')
    payload.mission = trimmed || null
  }
  if (raw.provider !== undefined) {
    if (!isProviderId(raw.provider) || raw.provider === 'openai-compatible') throw new Error(`Provider não registrado: ${String(raw.provider)}.`)
    payload.provider = raw.provider
  }
  if ('model' in raw && raw.model !== undefined) {
    payload.model = optionalModel(raw.model) ?? null
  }
  if (raw.animal !== undefined) {
    if (!isOfficeAnimal(raw.animal)) throw new Error(`Bicho desconhecido: ${String(raw.animal)}.`)
    payload.animal = raw.animal
  }
  await emit(bus, 'agent.configured', 'human', payload, `agent:${agentId}`)
}


export async function createAgent(bus: EventBus, raw: CreateAgentInput): Promise<{ agentId: string }> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const name = requireText(raw?.name, 'name')
  const mission = requireText(raw?.mission, 'mission')
  const model = optionalModel(raw?.model)
  // Ausente significa o provider padrao: rosters criados antes do harness
  // multi-provider continuam validos sem migracao.
  if (raw?.provider !== undefined && !isProviderId(raw.provider)) throw new Error(`Provider desconhecido: ${String(raw.provider)}.`)
  const provider: ProviderId = raw?.provider ?? 'codex-cli'
  if (raw?.role !== 'developer' && raw?.role !== 'reviewer' && raw?.role !== 'specialist') throw new Error('Agent role must be developer, reviewer or specialist.')
  if (raw.role === 'developer' && !providerCanImplement(provider)) throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)
  if (raw.animal !== undefined && !isOfficeAnimal(raw.animal)) throw new Error(`Bicho desconhecido: ${String(raw.animal)}.`)
  if (raw.seat !== undefined && !isOfficeSeat(raw.seat)) throw new Error('Mesa inválida.')
  const state = await projection(bus)
  if (!state.projects[projectId]) throw new Error('Project does not exist.')
  const agentId = randomUUID()
  const specialistId = `specialist:${agentId}`
  const specialist: SpecialistDefinition = { id: specialistId, projectId, version: '1.0.0', name, role: raw.role, mission, provider, ...(model ? { model } : {}), createdAt: now() }
  await emit(bus, 'specialist.registered', 'human', { specialist }, `specialist:${specialistId}`)
  const agent: Agent = { id: agentId, projectId, name, role: raw.role, runtime: provider, status: 'idle', mission, specialistId, specialistVersion: specialist.version, ...(model ? { model } : {}), ...(raw.animal !== undefined ? { animal: raw.animal } : {}), ...(raw.seat !== undefined ? { seat: raw.seat } : {}) }
  await emit(bus, 'agent.created', 'human', { agent }, `agent:${agentId}`)
  if (raw.autoReviewRoute) await linkReviewRoutes(bus, projectId, agentId, raw.role)
  return { agentId }
}

/**
 * Sem papéis na tela: a revisão continua por rotas "reviews" ligadas sozinhas.
 * Um revisor novo recebe os agentes ainda sem rota; um agente novo vai para o revisor mais recente.
 */
async function linkReviewRoutes(bus: EventBus, projectId: string, agentId: string, role: 'developer' | 'reviewer' | 'specialist'): Promise<void> {
  const { projection } = projectScope(bus, projectId)
  const state = await projection(bus)
  const agents = Object.values(state.agents).filter((agent) => agent.runtime !== 'human' && agent.role !== 'maestro')
  const routed = new Set(Object.values(state.connections).filter((connection) => connection.kind === 'reviews').map((connection) => connection.sourceId))
  if (role === 'reviewer') {
    for (const source of agents.filter((agent) => agent.id !== agentId && !routed.has(agent.id))) {
      await createConnection(bus, { projectId, sourceId: source.id, targetId: agentId, kind: 'reviews' })
    }
    return
  }
  const reviewer = agents.filter((agent) => agent.id !== agentId && agent.role === 'reviewer').at(-1)
  if (reviewer) await createConnection(bus, { projectId, sourceId: agentId, targetId: reviewer.id, kind: 'reviews' })
}

export async function createConnection(bus: EventBus, raw: CreateConnectionInput): Promise<{ connectionId: string }> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const sourceId = requireText(raw?.sourceId, 'sourceId')
  const targetId = requireText(raw?.targetId, 'targetId')
  if (raw?.kind !== 'delegates' && raw?.kind !== 'reviews' && raw?.kind !== 'approves') throw new Error('Connection kind must be delegates, reviews or approves.')
  const state = await projection(bus)
  const source = state.agents[sourceId]
  const target = state.agents[targetId]
  if (!source) throw new Error('Connection source agent does not exist.')
  if (!target) throw new Error('Connection target agent does not exist.')
  if (raw.kind === 'reviews' && (sourceId === targetId || source.runtime === 'human' || target.runtime === 'human' || source.role === 'maestro' || target.role === 'maestro')) throw new Error('Review route must connect two distinct executable specialists.')
  if (raw.kind === 'delegates' && (source.role !== 'maestro' || target.runtime === 'human' || target.role === 'maestro')) throw new Error('Delegation must connect the Mirante to a runtime specialist.')
  if (raw.kind === 'approves' && (source.runtime === 'human' || source.role === 'maestro' || target.role !== 'human')) throw new Error('Approval route must connect an executable specialist to the human operator.')
  const connectionId = `${raw.kind}:${sourceId}:${targetId}`
  // Toda revisão termina na decisão de uma pessoa; sem esta rota o parecer do Reviewer se perderia.
  const hasApprovalRoute = Object.values(state.connections).some((connection) => connection.kind === 'approves' && connection.sourceId === targetId && state.agents[connection.targetId]?.role === 'human')
  const human = Object.values(state.agents).find((agent) => agent.role === 'human')
  if (raw.kind === 'reviews' && !hasApprovalRoute && human) {
    const approval: Connection = { id: `approves:${targetId}:${human.id}`, projectId, sourceId: targetId, targetId: human.id, kind: 'approves' }
    await emit(bus, 'connection.created', 'human', { connection: approval }, `connection:${approval.id}`)
  }
  if (state.connections[connectionId]?.sourceId === sourceId && state.connections[connectionId]?.targetId === targetId && state.connections[connectionId]?.kind === raw.kind) return { connectionId }
  const connection: Connection = { id: connectionId, projectId, sourceId, targetId, kind: raw.kind }
  await emit(bus, 'connection.created', 'human', { connection }, `connection:${connectionId}`)
  return { connectionId }
}

export async function sendOperatorMessage(bus: EventBus, raw: SendMessageInput): Promise<{ messageId: string }> {
  const { projectId, projection } = projectScope(bus, raw?.projectId)
  const taskIdValue = requireText(raw?.taskId, 'taskId')
  const to = requireText(raw?.to, 'to')
  const body = requireText(raw?.body, 'body')
  const act = raw?.act === 'request' || raw?.act === 'query' || raw?.act === 'propose' ? raw.act : 'inform'
  const state = await projection(bus)
  if (!state.tasks[taskIdValue]) throw new Error('Task does not exist.')
  if (!state.agents[to] || state.agents[to].runtime === 'human') throw new Error('Recipient agent does not exist.')
  const messageId = randomUUID()
  await bus.publish({
    id: messageId, type: 'message.sent', projectId, actorId: 'human', correlationId: `task:${taskIdValue}`, occurredAt: now(),
    payload: { from: 'human', to, body, act, taskId: taskIdValue, threadId: `task:${taskIdValue}` }
  })
  return { messageId }
}

export async function createProject(bus: EventBus, raw: CreateProjectInput, options: { squad?: SquadKind } = {}): Promise<{ projectId: string }> {
  const name = requireText(raw?.name, 'name')
  const requestedPath = requireText(raw?.workspacePath, 'workspacePath')
  if (!isAbsolute(requestedPath)) throw new Error('Project folder must be an absolute path.')
  if (requestedPath.split(/[\\/]+/).includes('..')) throw new Error('Project folder must not contain .. segments.')
  let workspacePath: string
  try {
    workspacePath = await realpath(requestedPath)
    if (!(await stat(workspacePath)).isDirectory()) throw new Error('not a directory')
  } catch {
    throw new Error('Project folder must be an existing directory.')
  }
  const projectId = randomUUID()
  const createdAt = now()
  const project: Project = { id: projectId, name, goal: '', status: 'active', createdAt, workspacePath }
  await bus.publish({ id: randomUUID(), type: 'project.created', projectId, actorId: 'human', correlationId: `project:${projectId}`, occurredAt: createdAt, payload: { project } })
  await seedDefaultSquad(bus, projectId, createdAt, options.squad)
  return { projectId }
}

/** Publica o squad padrão de um projeto. Quem chama garante que o projeto ainda não tem agentes. */
export async function seedDefaultSquad(bus: EventBus, projectId: string, createdAt: string, squad: SquadKind = 'starter'): Promise<void> {
  const { agents, specialists, connections } = defaultSquad(projectId, createdAt, squad)
  const seed = (type: EventType, actorId: string, payload: Record<string, unknown>) => bus.publish({ id: randomUUID(), type, projectId, actorId, correlationId: `project:${projectId}`, occurredAt: createdAt, payload })
  for (const specialist of specialists) await seed('specialist.registered', 'maestro', { specialist })
  for (const agent of agents) await seed('agent.created', 'maestro', { agent })
  for (const connection of connections) await seed('connection.created', 'maestro', { connection })
}

/**
 * `starter`: como todo projeto nasce no app, só com o Mirante e a pessoa. Os agentes que
 * trabalham são criados por quem usa o app (a partir de sugestões ou em branco).
 * `example`: Mirante, Dev, Reviewer e a pessoa, com rotas de revisão; cenário pronto para
 * testes e demonstrações de tarefas, revisão e integração.
 */
export type SquadKind = 'starter' | 'example'

function defaultSquad(projectId: string, createdAt: string, squad: SquadKind = 'starter') {
  const mirante: Agent = { id: 'maestro', projectId, name: 'Mirante', role: 'maestro', runtime: 'codex-cli', status: 'idle' }
  const human: Agent = { id: 'human', projectId, name: 'Você', role: 'human', runtime: 'human', status: 'waiting' }
  if (squad === 'starter') return { agents: [mirante, human], specialists: [] as SpecialistDefinition[], connections: [] as Connection[] }
  const agents: Agent[] = [
    mirante,
    { id: 'dev', projectId, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle', specialistId: 'specialist:dev', specialistVersion: '1.0.0' },
    { id: 'reviewer', projectId, name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle', specialistId: 'specialist:reviewer', specialistVersion: '1.0.0' },
    human
  ]
  const specialists: SpecialistDefinition[] = [
    { id: 'specialist:dev', projectId, version: '1.0.0', name: 'Dev', role: 'developer', mission: 'Implementar a missão com evidências verificáveis.', provider: 'codex-cli', createdAt },
    { id: 'specialist:reviewer', projectId, version: '1.0.0', name: 'Reviewer', role: 'reviewer', mission: 'Revisar a entrega de forma independente e verificável.', provider: 'codex-cli', createdAt }
  ]
  const connections: Connection[] = [
    { id: 'maestro-dev', projectId, sourceId: 'maestro', targetId: 'dev', kind: 'delegates' },
    { id: 'dev-reviewer', projectId, sourceId: 'dev', targetId: 'reviewer', kind: 'reviews' },
    { id: 'reviewer-human', projectId, sourceId: 'reviewer', targetId: 'human', kind: 'approves' }
  ]
  return { agents, specialists, connections }
}

export async function bootstrapProject(bus: EventBus, options: { includeExampleTask?: boolean; squad?: SquadKind } = {}): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, LEGACY_PROJECT_ID, true)
  const state = await projection(bus)
  if (state.projects[projectId]) return
  const createdAt = now()
  const project: Project = { id: projectId, name: 'Meu projeto', goal: '', status: 'active', createdAt }
  const task: Task = {
    id: taskId, projectId, title: 'Criar uma calculadora web', objective: 'Criar uma calculadora web funcional',
    acceptanceCriteria: ['Interface funcional', 'Operações básicas cobertas', 'Build e testes passam'],
    dependencyIds: [], assigneeId: 'dev', status: 'draft', artifactIds: [], executionIds: [], createdAt, updatedAt: createdAt
  }
  const { agents, specialists, connections } = defaultSquad(projectId, createdAt, options.squad)
  await emit(bus, 'project.created', 'human', { project })
  for (const specialist of specialists) await emit(bus, 'specialist.registered', 'maestro', { specialist })
  for (const agent of agents) await emit(bus, 'agent.created', 'maestro', { agent })
  for (const connection of connections) await emit(bus, 'connection.created', 'maestro', { connection })
  if (options.includeExampleTask) {
    await emit(bus, 'task.created', 'maestro', { task })
    await emit(bus, 'task.queued', 'maestro', { taskId, reason: 'created' })
  }
}

export async function submitReviewDecision(bus: EventBus, raw: ReviewDecisionInput): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const input = {
    taskId: requireText(raw?.taskId, 'taskId'),
    reviewExecutionId: requireText(raw?.reviewExecutionId, 'reviewExecutionId'),
    subjectExecutionId: requireText(raw?.subjectExecutionId, 'subjectExecutionId'),
    approved: raw?.approved,
    notes: requireText(raw?.notes, 'notes'),
    evidenceIds: Array.isArray(raw?.evidenceIds) ? raw.evidenceIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())) : []
  }
  if (typeof input.approved !== 'boolean') throw new Error('approved must be a boolean.')
  const state = await projection(bus)
  const task = state.tasks[input.taskId]
  const review = state.executions[input.reviewExecutionId]
  const subject = state.executions[input.subjectExecutionId]
  if (!task || task.status !== 'in_review') throw new Error('Task is not awaiting review.')
  if (!review || review.kind !== 'review' || review.status !== 'succeeded') throw new Error('Review execution has not succeeded.')
  if (!subject || subject.kind !== 'implementation' || subject.status !== 'succeeded') throw new Error('Implementation execution has not succeeded.')
  if (review.parentExecutionId !== subject.id) throw new Error('Review does not target this implementation.')
  const approvalRoute = Object.values(state.connections).find((connection) =>
    connection.kind === 'approves' && connection.sourceId === review.agentId && state.agents[connection.targetId]?.role === 'human'
  )
  if (input.approved && !approvalRoute) throw new Error('Reviewer has no approval route to the human operator.')
  await emit(bus, 'review.completed', review.agentId, input, review.id)
  await emit(bus, 'message.sent', review.agentId, {
    from: review.agentId, to: input.approved ? 'maestro' : task.assigneeId, taskId: task.id, threadId: `task:${task.id}`,
    act: input.approved ? 'done' : 'propose', body: input.notes, executionId: review.id
  }, review.id)
  if (!input.approved) {
    const context: Context = {
      id: randomUUID(), projectId, taskId: task.id, sourceAgentId: review.agentId, kind: 'review_feedback',
      content: input.notes, audienceIds: [task.assigneeId], executionId: review.id, evidenceIds: input.evidenceIds, createdAt: now()
    }
    await emit(bus, 'context.shared', review.agentId, { context }, review.id)
    await emit(bus, 'agent.status.changed', 'system', { agentId: review.agentId, status: 'idle' }, review.id)
    await emit(bus, 'agent.status.changed', 'system', { agentId: task.assigneeId, status: 'waiting' }, review.id)
    return
  }
  await requestHumanApproval(bus, { projectId, taskId: task.id, executionId: subject.id, summary: input.notes, correlationId: review.id, reviewerId: review.agentId })
}

/** Pede a aprovação da pessoa para uma entrega: usado depois do Reviewer e, no Modo Rápido, direto depois do teste. */
export async function requestHumanApproval(bus: EventBus, input: { projectId: string; taskId: string; executionId: string; summary: string; correlationId: string; reviewerId?: string }): Promise<void> {
  const { projectId, emit } = projectScope(bus, input.projectId)
  const approval: Approval = {
    id: randomUUID(), projectId, taskId: input.taskId, executionId: input.executionId, status: 'pending',
    requestedBy: 'maestro', requestedAt: now()
  }
  await emit(bus, 'approval.requested', 'maestro', { approval, summary: input.summary }, input.correlationId)
  if (input.reviewerId) await emit(bus, 'agent.status.changed', 'system', { agentId: input.reviewerId, status: 'idle' }, input.correlationId)
  await emit(bus, 'agent.status.changed', 'system', { agentId: 'human', status: 'waiting' }, input.correlationId)
}

function isDependencyReadyForDependents(state: ReturnType<typeof import('../core/projector').projectEvents>, dependencyId: string): boolean {
  const dependency = state.tasks[dependencyId]
  if (!dependency || dependency.status !== 'completed') return false
  const grantedApproval = Object.values(state.approvals)
    .filter((item) => item.taskId === dependency.id && item.status === 'granted')
    .at(-1)
  const implementation = grantedApproval
    ? state.executions[grantedApproval.executionId]
    : dependency.executionIds.map((id) => state.executions[id]).filter((item) => item?.kind === 'implementation' && item.status === 'succeeded').at(-1)
  if (implementation?.isolation === 'git_worktree' && implementation.commitSha && !implementation.integratedAt) {
    return false
  }
  return true
}

export async function unlockReadyDependentTasks(bus: EventBus, requestedProjectId: string, completedTaskId: string): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, requestedProjectId)
  const completedState = await projection(bus)
  const readyTasks = Object.values(completedState.tasks).filter((candidate) =>
    candidate.status === 'draft' && candidate.dependencyIds.includes(completedTaskId) &&
    candidate.dependencyIds.every((dependencyId) => isDependencyReadyForDependents(completedState, dependencyId))
  )
  for (const readyTask of readyTasks) {
    const route = Object.values(completedState.connections).filter((connection) => connection.kind === 'reviews' && connection.sourceId === readyTask.assigneeId).at(-1)
    const audienceIds = [...new Set([readyTask.assigneeId, route?.targetId].filter((id): id is string => Boolean(id)))]
    for (const dependencyId of readyTask.dependencyIds) {
      const dependency = completedState.tasks[dependencyId]
      const execution = dependency?.executionIds.map((id) => completedState.executions[id]).filter((item) => item?.kind === 'implementation' && item.status === 'succeeded').at(-1)
      const context: Context = {
        id: randomUUID(), projectId, taskId: readyTask.id, sourceAgentId: execution?.agentId ?? dependency?.assigneeId ?? 'maestro',
        kind: 'decision', content: `Pré-requisito concluído — ${dependency?.title ?? dependencyId}:\n${execution?.result?.summary || 'A entrega foi aprovada pelo operador.'}`,
        audienceIds, executionId: execution?.id, evidenceIds: execution?.result?.evidenceIds ?? [], createdAt: now()
      }
      await emit(bus, 'context.shared', context.sourceAgentId, { context }, `dag:${readyTask.id}`)
    }
    await emit(bus, 'task.queued', 'maestro', { taskId: readyTask.id, reason: 'created' }, `dag:${readyTask.id}`)
    await emit(bus, 'message.sent', 'maestro', {
      from: 'maestro', to: readyTask.assigneeId, taskId: readyTask.id, threadId: `task:${readyTask.id}`,
      act: 'request', body: 'Todos os pré-requisitos foram concluídos. A tarefa está liberada com o contexto das entregas anteriores.'
    }, `dag:${readyTask.id}`)
  }
}

export async function decideHumanApproval(bus: EventBus, raw: ApprovalDecisionInput): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const approvalId = requireText(raw?.approvalId, 'approvalId')
  if (typeof raw?.approved !== 'boolean') throw new Error('approved must be a boolean.')
  const state = await projection(bus)
  const approval = state.approvals[approvalId]
  if (!approval || approval.status !== 'pending') throw new Error('Approval is not pending.')
  const task = state.tasks[approval.taskId]
  if (!task || task.status !== 'awaiting_human') throw new Error('Task is not awaiting human approval.')
  const reason = typeof raw.reason === 'string' ? raw.reason.trim() : ''
  if (!raw.approved && !reason) throw new Error('Informe o motivo para pedir ajustes.')
  const implementation = state.executions[approval.executionId]
  if (raw.approved) {
    const diffGate = evaluateApprovalDiff({
      projectId,
      taskId: task.id,
      execution: implementation,
      evidence: Object.values(state.evidence)
    })
    if (!diffGate.allowed) throw new Error(diffGate.reason)
  }
  // G4a: aprovar registra apenas a decisão humana e nunca altera o Git nem remove worktrees.
  await emit(bus, raw.approved ? 'approval.granted' : 'approval.rejected', 'human', {
    approvalId, taskId: task.id, executionId: approval.executionId, ...(reason ? { reason } : {})
  }, approval.executionId)
  await emit(bus, 'agent.status.changed', 'system', { agentId: 'human', status: 'idle' }, approval.executionId)
  if (!raw.approved) {
    const context: Context = {
      id: randomUUID(), projectId, taskId: task.id, sourceAgentId: 'human', kind: 'operator_instruction',
      content: `Ajustes pedidos na revisão humana: ${reason}`, audienceIds: [task.assigneeId],
      executionId: approval.executionId, evidenceIds: [], createdAt: now()
    }
    await emit(bus, 'context.shared', 'human', { context }, approval.executionId)
    await emit(bus, 'agent.status.changed', 'system', { agentId: task.assigneeId, status: 'waiting' }, approval.executionId)
    return
  }
  await unlockReadyDependentTasks(bus, projectId, task.id)
}

export async function previewIntegration(bus: EventBus, raw: PreviewIntegrationInput): Promise<IntegrationPreview> {
  const { projectId, projection } = projectScope(bus, raw?.projectId)
  const executionId = requireText(raw?.executionId, 'executionId')
  const state = await projection(bus)
  const execution = state.executions[executionId]
  if (!execution || execution.projectId !== projectId) throw new Error('Execução não encontrada neste projeto.')
  const task = state.tasks[execution.taskId]
  if (!task || task.projectId !== projectId) throw new Error('Tarefa não encontrada neste projeto.')
  if (execution.isolation !== 'git_worktree' || !execution.commitSha || !execution.baseWorkspacePath) {
    throw new Error('Esta execução não possui commit isolado em worktree Git para integrar.')
  }
  const grantedApproval = Object.values(state.approvals).find((item) =>
    item.status === 'granted' && item.executionId === execution.id && item.taskId === task.id && item.projectId === projectId
  )
  // Conferir é só leitura e vale antes da decisão. Integrar continua exigindo a aprovação registrada.
  const pendingApproval = Object.values(state.approvals).find((item) =>
    item.status === 'pending' && item.executionId === execution.id && item.taskId === task.id && item.projectId === projectId
  )
  if (!task.ciFix && !pendingApproval && (!grantedApproval || task.status !== 'completed')) {
    throw new Error('A entrega precisa estar esperando sua decisão ou aprovada para ser conferida.')
  }
  const inspection = await inspectIntegrationTarget(execution.baseWorkspacePath, execution.commitSha, execution.workspacePath)
  let blockReason: string | undefined
  if (task.ciFix) {
    blockReason = `Esta correção vai para o PR #${state.executions[task.ciFix.executionId]?.pullRequest?.number ?? '?'}.`
  } else if (execution.integratedAt) {
    blockReason = 'Esta entrega já foi integrada anteriormente.'
  } else if (!inspection.sourceCommitExists) {
    blockReason = `O commit de origem (${execution.commitSha.slice(0, 8)}) não foi encontrado no repositório local.`
  } else if (inspection.sourceWorktreeHeadSha && inspection.sourceWorktreeHeadSha !== execution.commitSha) {
    blockReason = `A pasta de trabalho da entrega mudou (${inspection.sourceWorktreeHeadSha.slice(0, 8)} ≠ ${execution.commitSha.slice(0, 8)}).`
  } else if (inspection.targetDetached) {
    blockReason = 'O projeto não está em nenhuma branch. Escolha a branch no Git antes de integrar.'
  } else if (inspection.targetDirty) {
    blockReason = 'A pasta do projeto tem mudanças sem commit. Faça commit ou guarde essas mudanças antes de integrar.'
  }
  const summary = execution.result?.summary?.trim() || inspection.commitSummary || task.title
  return {
    executionId: execution.id,
    taskId: task.id,
    taskTitle: task.title,
    sourceWorktreePath: execution.workspacePath ?? '',
    sourceCommitSha: execution.commitSha,
    sourceBaseSha: execution.isolationBaseSha,
    targetWorkspacePath: execution.baseWorkspacePath,
    targetBranch: inspection.targetBranch,
    targetHeadSha: inspection.targetHeadSha,
    targetDirty: inspection.targetDirty,
    targetDetached: inspection.targetDetached,
    summary,
    alreadyIntegrated: Boolean(execution.integratedAt),
    canIntegrate: !blockReason,
    ...(blockReason ? { blockReason } : {})
  }
}

export async function integrateExecution(bus: EventBus, raw: IntegrateExecutionInput): Promise<IntegrateExecutionResult> {
  return bus.track(requestedProjectId(raw?.projectId), () => integrate(bus, raw))
}

async function integrate(bus: EventBus, raw: IntegrateExecutionInput): Promise<IntegrateExecutionResult> {
  if (raw?.humanConfirmed !== true) throw new Error('human confirmation required')
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const executionId = requireText(raw?.executionId, 'executionId')
  const targetBranch = requireText(raw?.targetBranch, 'targetBranch')
  const sourceCommitSha = requireText(raw?.sourceCommitSha, 'sourceCommitSha')
  const targetHeadSha = requireText(raw?.targetHeadSha, 'targetHeadSha')

  const state = await projection(bus)
  const execution = state.executions[executionId]
  if (!execution || execution.projectId !== projectId) throw new Error('Execução não encontrada neste projeto.')
  const task = state.tasks[execution.taskId]
  if (!task || task.projectId !== projectId) throw new Error('Tarefa não encontrada neste projeto.')
  if (task.ciFix) throw new Error(`Esta correção vai para o PR #${state.executions[task.ciFix.executionId]?.pullRequest?.number ?? '?'}.`)
  if (execution.isolation !== 'git_worktree' || !execution.commitSha || !execution.baseWorkspacePath) {
    throw new Error('Esta execução não possui commit isolado em worktree Git para integrar.')
  }
  if (execution.integratedAt) {
    throw new Error('Esta entrega já foi integrada anteriormente.')
  }
  const grantedApproval = Object.values(state.approvals).find((item) =>
    item.status === 'granted' && item.executionId === execution.id && item.taskId === task.id && item.projectId === projectId
  )
  if (!grantedApproval || task.status !== 'completed') {
    throw new Error('A entrega precisa estar aprovada antes de integrar.')
  }
  if (execution.commitSha !== sourceCommitSha) {
    const reason = `O SHA de origem mudou (esperado ${execution.commitSha.slice(0, 8)}, recebido ${sourceCommitSha.slice(0, 8)}). Recarregue a revisão antes de integrar.`
    await emit(bus, 'execution.integration.failed', 'system', {
      executionId: execution.id, taskId: task.id, sourceCommitSha, targetBranch, targetHeadSha, reason, occurredAt: now()
    }, execution.id)
    throw new Error(reason)
  }

  await evaluatePolicy(bus, { action: 'integration', actorId: 'human', resourceId: task.id, humanConfirmed: true }, projectId)

  let gitResult
  try {
    gitResult = await integrateWriterCommitVerified({
      basePath: execution.baseWorkspacePath,
      worktreePath: execution.workspacePath,
      expectedTargetBranch: targetBranch,
      expectedSourceSha: sourceCommitSha,
      expectedTargetHeadSha: targetHeadSha
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    await emit(bus, 'execution.integration.failed', 'system', {
      executionId: execution.id, taskId: task.id, sourceCommitSha, targetBranch, targetHeadSha, reason, occurredAt: now()
    }, execution.id)
    throw error
  }

  const integratedAt = now()
  await emit(bus, 'execution.integrated', 'system', {
    executionId: execution.id,
    taskId: task.id,
    commitSha: execution.commitSha,
    integratedAt,
    targetBranch: gitResult.targetBranch,
    targetHeadBefore: gitResult.targetHeadBefore,
    targetHeadAfter: gitResult.targetHeadAfter
  }, execution.id)
  await emit(bus, 'message.sent', 'system', {
    from: 'system', to: task.assigneeId, taskId: task.id, threadId: `task:${task.id}`, act: 'inform',
    body: `Entrega integrada à branch ${gitResult.targetBranch} no commit ${gitResult.targetHeadAfter.slice(0, 8)} (origem ${execution.commitSha.slice(0, 8)}).`
  }, execution.id)
  await unlockReadyDependentTasks(bus, projectId, task.id)

  return {
    executionId: execution.id,
    taskId: task.id,
    commitSha: execution.commitSha,
    targetBranch: gitResult.targetBranch,
    targetHeadBefore: gitResult.targetHeadBefore,
    targetHeadAfter: gitResult.targetHeadAfter,
    integratedAt
  }
}

function resolvePlanSpecialistRuntime(
  specialist: PlanProposal['specialists'][number],
  state: { agents: Record<string, Agent> }
): { provider: ProviderId; model?: string } {
  const explicitModel = typeof specialist.model === 'string' && specialist.model.trim() ? specialist.model.trim() : undefined
  if (isProviderId(specialist.provider)) return { provider: specialist.provider, ...(explicitModel ? { model: explicitModel } : {}) }
  const preferredId = specialist.role === 'developer' ? 'dev' : specialist.role === 'reviewer' ? 'reviewer' : undefined
  const candidates = [
    ...(preferredId ? [state.agents[preferredId]] : []),
    ...Object.values(state.agents).filter((agent) => agent.role === specialist.role),
    state.agents.maestro
  ]
  for (const candidate of candidates) {
    if (candidate && isProviderId(candidate.runtime)) {
      const model = explicitModel ?? candidate.model
      return { provider: candidate.runtime, ...(model ? { model } : {}) }
    }
  }
  return { provider: 'codex-cli', ...(explicitModel ? { model: explicitModel } : {}) }
}

export async function decidePlanProposal(bus: EventBus, raw: PlanDecisionInput): Promise<void> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const planId = requireText(raw?.planId, 'planId')
  if (typeof raw?.approved !== 'boolean') throw new Error('approved must be a boolean.')
  const state = await projection(bus)
  const plan = state.plans[planId]
  if (!plan || plan.status !== 'proposed') throw new Error('Plan proposal is not pending.')
  const reason = typeof raw.reason === 'string' ? raw.reason.trim() : ''
  if (!raw.approved && !reason) throw new Error('Informe o motivo para rejeitar o plano.')
  const decidedAt = now()
  if (!raw.approved) {
    await emit(bus, 'plan.rejected', 'human', { planId, reason, decidedAt }, `plan:${planId}`)
    return
  }
  const project = state.projects[projectId]
  if (!project) throw new Error('Project does not exist.')
  if (project.reviewPreference === 'always' && plan.tasks.some((task) => !task.reviewerKey)) {
    throw new Error('Este projeto exige revisor em cada tarefa. Ajuste a proposta antes de montar o time.')
  }
  const existingAgents = resolvePlanSpecialistAgents(plan.specialists, Object.values(state.agents).filter((agent) => agent.projectId === projectId))
  const agentIdsByKey = new Map(plan.specialists.map((specialist) => [specialist.key, existingAgents.get(specialist.key)?.id ?? `plan-agent:${plan.id}:${specialist.key}`]))
  assertDistinctResolvedPlanAgents(plan.tasks, agentIdsByKey)
  const specialistsByKey = new Map(plan.specialists.map((specialist) => [specialist.key, specialist]))
  for (const task of plan.tasks) {
    const assigneeKey = task.assigneeKey ?? task.developerKey
    const existing = existingAgents.get(assigneeKey)
    const specialist = specialistsByKey.get(assigneeKey)
    const assignedProvider = existing?.runtime ?? (specialist ? resolvePlanSpecialistRuntime(specialist, state).provider : undefined)
    if (assignedProvider && !providerCanImplement(assignedProvider)) throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)
  }
  await evaluatePolicy(bus, { action: 'plan_apply', actorId: 'human', resourceId: plan.id, humanConfirmed: true }, projectId)
  for (const specialist of plan.specialists) {
    const existing = existingAgents.get(specialist.key)
    if (existing) continue
    const agentId = agentIdsByKey.get(specialist.key)!
    const specialistId = `plan-specialist:${plan.id}:${specialist.key}`
    const { provider, model } = resolvePlanSpecialistRuntime(specialist, state)
    const definition: SpecialistDefinition = { id: specialistId, projectId, version: '1.0.0', name: specialist.name, role: specialist.role, mission: specialist.mission, provider, ...(model ? { model } : {}), createdAt: now() }
    await emit(bus, 'specialist.registered', 'maestro', { specialist: definition }, `plan:${plan.id}`)
    const agent: Agent = { id: agentId, projectId, name: specialist.name, role: specialist.role, runtime: provider, ...(model ? { model } : {}), status: 'idle', mission: specialist.mission, specialistId, specialistVersion: definition.version }
    await emit(bus, 'agent.created', 'maestro', { agent }, `plan:${plan.id}`)
  }
  const hasConnection = (sourceId: string, targetId: string, kind: Connection['kind']) =>
    Object.values(state.connections).some((item) => item.sourceId === sourceId && item.targetId === targetId && item.kind === kind)
  const delegationKeys = new Set<string>()
  for (const specialist of plan.specialists) {
    const targetId = agentIdsByKey.get(specialist.key)!
    if (delegationKeys.has(targetId)) continue
    delegationKeys.add(targetId)
    if (hasConnection('maestro', targetId, 'delegates')) continue
    const connection: Connection = { id: `delegates:maestro:${targetId}`, projectId, sourceId: 'maestro', targetId, kind: 'delegates' }
    await emit(bus, 'connection.created', 'maestro', { connection }, `plan:${plan.id}`)
  }
  const routeKeys = new Set<string>()
  const approvalKeys = new Set<string>()
  for (const proposed of plan.tasks) {
    const sourceId = agentIdsByKey.get(proposed.assigneeKey ?? proposed.developerKey)!
    const targetId = proposed.reviewerKey ? agentIdsByKey.get(proposed.reviewerKey) : undefined
    if (!targetId) continue
    const routeKey = `${sourceId}:${targetId}`
    if (routeKeys.has(routeKey)) continue
    routeKeys.add(routeKey)
    if (!hasConnection(sourceId, targetId, 'reviews')) {
      const connection: Connection = { id: `reviews:${sourceId}:${targetId}`, projectId, sourceId, targetId, kind: 'reviews' }
      await emit(bus, 'connection.created', 'maestro', { connection }, `plan:${plan.id}`)
    }
    if (!approvalKeys.has(targetId)) {
      approvalKeys.add(targetId)
      if (!hasConnection(targetId, 'human', 'approves')) {
      const approvalConnection: Connection = { id: `approves:${targetId}:human`, projectId, sourceId: targetId, targetId: 'human', kind: 'approves' }
        await emit(bus, 'connection.created', 'maestro', { connection: approvalConnection }, `plan:${plan.id}`)
      }
    }
  }
  const taskIdsByKey = new Map<string, string>()
  for (const proposed of topologicalTasks(plan.tasks)) {
    const createdAt = now()
    const createdTaskId = `plan-task:${plan.id}:${proposed.key}`
    const dependencyIds = proposed.dependencyKeys.map((key) => taskIdsByKey.get(key)!)
    taskIdsByKey.set(proposed.key, createdTaskId)
    const task: Task = {
      id: createdTaskId, projectId, title: proposed.title, objective: proposed.objective, scope: proposed.scope,
      acceptanceCriteria: proposed.acceptanceCriteria, dependencyIds, assigneeId: agentIdsByKey.get(proposed.assigneeKey ?? proposed.developerKey)!,
      ...(proposed.reviewerKey ? { reviewerId: agentIdsByKey.get(proposed.reviewerKey)! } : { skipReview: true as const }),
      status: 'draft', artifactIds: [], executionIds: [], createdAt, updatedAt: createdAt
    }
    await emit(bus, 'task.created', 'maestro', { task }, `plan:${plan.id}`)
    if (!dependencyIds.length) await emit(bus, 'task.queued', 'maestro', { taskId: createdTaskId, reason: 'created' }, `plan:${plan.id}`)
  }
  await emit(bus, 'plan.applied', 'human', { planId, agentIds: [...agentIdsByKey.values()], taskIds: [...taskIdsByKey.values()], decidedAt }, `plan:${planId}`)
}

function changedKeys(before: string[], after: string[]): boolean {
  return before.length !== after.length || before.some((value, index) => value !== after[index])
}

function planImpactSummary(before: PlanProposal, after: { goal: string; summary: string; specialists: PlanProposal['specialists']; tasks: PlanTask[] }): string[] {
  const impacts: string[] = []
  if (before.goal !== after.goal) impacts.push('O objetivo da missão mudou; o Mirante deve revalidar o escopo antes de delegar.')
  if (before.summary !== after.summary) impacts.push('O resumo da missão foi atualizado e será o novo contexto de delegação.')
  const oldSpecialists = new Map(before.specialists.map((item) => [item.key, item]))
  const newSpecialists = new Map(after.specialists.map((item) => [item.key, item]))
  for (const specialist of after.specialists) {
    const previous = oldSpecialists.get(specialist.key)
    if (!previous) impacts.push(`Novo especialista disponível: ${specialist.name}.`)
    else if (previous.role !== specialist.role || previous.name !== specialist.name || previous.mission !== specialist.mission) impacts.push(`O papel ou missão de ${specialist.name} foi alterado.`)
  }
  for (const specialist of before.specialists) if (!newSpecialists.has(specialist.key)) impacts.push(`O especialista ${specialist.name} foi removido; tarefas ligadas a ele precisam ser redistribuídas.`)
  const oldTasks = new Map(before.tasks.map((item) => [item.key, item]))
  const newTasks = new Map(after.tasks.map((item) => [item.key, item]))
  for (const task of after.tasks) {
    const previous = oldTasks.get(task.key)
    if (!previous) { impacts.push(`Nova tarefa será criada: ${task.title}.`); continue }
    if (previous.title !== task.title || previous.objective !== task.objective || previous.scope !== task.scope || changedKeys(previous.acceptanceCriteria, task.acceptanceCriteria)) impacts.push(`Escopo ou aceite alterado em “${task.title}”.`)
    if ((previous.assigneeKey ?? previous.developerKey) !== (task.assigneeKey ?? task.developerKey)) impacts.push(`Responsável de “${task.title}” mudou de ${previous.assigneeKey ?? previous.developerKey} para ${task.assigneeKey ?? task.developerKey}.`)
    if (previous.reviewerKey !== task.reviewerKey) impacts.push(`Revisor de “${task.title}” mudou de ${previous.reviewerKey} para ${task.reviewerKey}.`)
    if (changedKeys(previous.dependencyKeys, task.dependencyKeys)) impacts.push(`Dependências de “${task.title}” foram alteradas; tarefas seguintes podem ser adiantadas ou bloqueadas.`)
  }
  for (const task of before.tasks) if (!newTasks.has(task.key)) impacts.push(`A tarefa “${task.title}” foi removida; dependências downstream serão recalculadas.`)
  if (changedKeys(before.tasks.map((item) => item.key), after.tasks.map((item) => item.key))) impacts.push('A ordem do DAG mudou; o Mirante vai respeitar a nova sequência topológica.')
  return impacts.length ? impacts : ['Nenhuma alteração estrutural detectada.']
}

export async function editPlanProposal(bus: EventBus, raw: PlanEditInput): Promise<PlanEditResult> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const planId = requireText(raw?.planId, 'planId')
  const state = await projection(bus)
  const current = state.plans[planId]
  if (!current || current.status !== 'proposed') throw new Error('Plan proposal is not editable.')
  const validated = validatePlanDraft(raw)
  const impacts = planImpactSummary(current, validated)
  const plan: PlanProposal = { ...current, ...validated, impactSummary: impacts, editedAt: now() }
  await emit(bus, 'plan.edited', 'human', { plan, impacts }, `plan:${planId}`)
  return { plan, impacts }
}

/**
 * An operator intervention is deliberately an event, not a renderer-side
 * mutation. The Mirante becomes the visible sender, so the office can animate
 * the pulse leaving his room and the Event Log keeps the command auditable.
 */
export async function issueAgentInstruction(bus: EventBus, raw: AgentInstructionInput): Promise<{ instructionId: string; impacts: string[] }> {
  const { projectId, projection, emit } = projectScope(bus, raw?.projectId)
  const taskIdValue = requireText(raw?.taskId, 'taskId')
  const agentId = requireText(raw?.agentId, 'agentId')
  const body = requireText(raw?.body, 'body')
  const state = await projection(bus)
  const task = state.tasks[taskIdValue]
  const agent = state.agents[agentId]
  if (!task) throw new Error('Task does not exist.')
  if (!agent || agent.runtime === 'human' || agent.role === 'maestro') throw new Error('Escolha um agente operacional para receber o grito.')
  if (task.assigneeId !== agentId && !Object.values(state.executions).some((execution) => execution.taskId === task.id && execution.agentId === agentId && ['queued', 'starting', 'running'].includes(execution.status))) {
    throw new Error('Este agente não está ligado à tarefa em foco.')
  }
  const activeExecution = Object.values(state.executions).filter((execution) => execution.taskId === task.id && execution.agentId === agentId && ['queued', 'starting', 'running'].includes(execution.status)).sort((left, right) => right.id.localeCompare(left.id))[0]
  const impacts = activeExecution
    ? [`A execução atual de ${agent.name} será interrompida com segurança para a nova direção.`, 'O próximo passo pode mudar; o histórico e a tarefa continuam preservados.']
    : [`A instrução ficará na trilha de ${agent.name} para a próxima ação.`, 'Nenhuma execução ativa será interrompida.']
  const instructionId = randomUUID()
  await bus.publish({
    id: instructionId, type: 'agent.instruction.issued', projectId, actorId: 'human', correlationId: `instruction:${instructionId}`, occurredAt: now(),
    payload: { taskId: task.id, agentId: agent.id, body, impactSummary: impacts, ...(activeExecution ? { executionId: activeExecution.id } : {}) }
  })
  await emit(bus, 'message.sent', 'maestro', {
    // Keep the instruction in the next prompt as well. The executionId lives
    // on the command event for auditability, while omitting it here marks the
    // message as a new direction rather than output from the old run.
    from: 'maestro', to: agent.id, body, taskId: task.id, threadId: `task:${task.id}`, act: 'request'
  }, `instruction:${instructionId}`)
  return { instructionId, impacts }
}

export async function getWorktreeSettings(bus: EventBus, requestedProjectId?: string, cleanup?: ReturnType<typeof createWorkspaceCleanup>): Promise<WorktreeSettingsInfo> {
  const { projectId, projection } = projectScope(bus, requestedProjectId)
  const state = await projection(bus)
  const workspacePath = state.projects[projectId]?.workspacePath
  const removableCount = cleanup ? await cleanup.safeCount({ projectId }) : 0
  if (!workspacePath) return { worktreeRoot: worktreeRootPath(), hasGit: false, includeEntries: [], removableCount }
  const info = await readWorktreeInclude(workspacePath)
  return { worktreeRoot: info.worktreeRoot, hasGit: Boolean(info.root), includeEntries: info.entries, removableCount }
}

export async function saveWorktreeInclude(bus: EventBus, entries: string[], requestedProjectId?: string): Promise<string[]> {
  const { projectId, projection } = projectScope(bus, requestedProjectId)
  if (!Array.isArray(entries) || entries.some((item) => typeof item !== 'string')) throw new Error('As entradas do .worktreeinclude devem ser textos.')
  const state = await projection(bus)
  const workspacePath = state.projects[projectId]?.workspacePath
  if (!workspacePath) throw new Error('Escolha um workspace antes de editar o .worktreeinclude.')
  return writeWorktreeInclude(workspacePath, entries)
}

export async function cleanupProjectWorktrees(bus: EventBus, requestedProjectId?: string, cleanup?: ReturnType<typeof createWorkspaceCleanup>): Promise<{ removedCount: number }> {
  const { projectId } = projectScope(bus, requestedProjectId)
  if (!cleanup) return { removedCount: 0 }
  return { removedCount: await cleanup.sweep(projectId) }
}

export function registerCommandService(bus: EventBus, permissions?: ReturnType<typeof import('./permission-requests').createPermissionRequests>, cleanup?: ReturnType<typeof createWorkspaceCleanup>) {
  if (permissions) {
    ipcMain.handle('mirante:commands:decide-permission', (_, input: Parameters<typeof permissions.decide>[0]) => permissions.decide(ipcScoped(input)))
    ipcMain.handle('mirante:commands:remove-allowed-command', (_, input: Parameters<typeof permissions.remove>[0]) => permissions.remove(ipcScoped(input)))
  }
  // The renderer can only bootstrap the legacy/default project. New projects
  // are created by createProject after Main validates their folder.
  ipcMain.handle('mirante:commands:bootstrap', () => bootstrapProject(bus))
  ipcMain.handle('mirante:commands:configure-project', async (_event, input: ConfigureProjectInput) => configureProject(bus, ipcScoped(input)))
  // Sem create-project no IPC: projetos novos só nascem de window.mirante.projects.choose() (pasta escolhida no Main).
  ipcMain.handle('mirante:commands:select-codex-personal', async (_event, projectId?: string) => selectCodexPersonalProfile(bus, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:set-project-models', (_event, input: Parameters<typeof setProjectModels>[1]) => setProjectModels(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:set-verification-command', async (_event, command: string, projectId?: string) => setVerificationCommand(bus, command, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:select-runtime-personal', async (_event, provider: ProviderId, projectId?: string) => selectRuntimePersonalProfile(bus, provider, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:set-agent-runtime', async (_event, input: { agentId: string; provider: string; model?: string; projectId?: string }) => setAgentRuntime(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:configure-agent', async (_event, input: ConfigureAgentInput) => configureAgent(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:create-agent', async (_event, input: CreateAgentInput) => createAgent(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:create-connection', async (_event, input: CreateConnectionInput) => createConnection(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:create-task', async (_event, input: CreateTaskInput) => {
    // O Modo Rápido nasce só de `startQuick`: o renderer não escolhe o modo da tarefa.
    const { mode: _mode, ciFix: _ciFix, ...rest } = input ?? ({} as CreateTaskInput)
    return createTask(bus, ipcScoped(rest))
  })
  ipcMain.handle('mirante:commands:send-message', async (_event, input: SendMessageInput) => sendOperatorMessage(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:share-context', async (_event, input: ShareContextInput) => shareTaskContext(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:submit-review', async (_event, input: ReviewDecisionInput) => submitReviewDecision(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:decide-approval', async (_event, input: ApprovalDecisionInput) => decideHumanApproval(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:preview-integration', async (_event, input: PreviewIntegrationInput) => previewIntegration(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:integrate-execution', async (_event, input: IntegrateExecutionInput) => integrateExecution(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:decide-plan', async (_event, input: PlanDecisionInput) => decidePlanProposal(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:edit-plan', async (_event, input: PlanEditInput) => editPlanProposal(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:issue-agent-instruction', async (_event, input: AgentInstructionInput) => issueAgentInstruction(bus, ipcScoped(input)))
  ipcMain.handle('mirante:commands:compact-memory', async (_event, taskId: string, projectId?: string) => compactTaskMemory(bus, taskId, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:configure-policy', async (_event, rules: Partial<Record<PolicyAction, PolicyEffect>>, limits?: Partial<ResourceLimits>, projectId?: string) => configurePolicy(bus, rules, limits, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:export-audit', async (_event, projectId?: string) => exportAuditBundle(bus, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:get-worktree-settings', async (_event, projectId?: string) => getWorktreeSettings(bus, ipcProjectId(projectId), cleanup))
  ipcMain.handle('mirante:commands:save-worktree-include', async (_event, entries: string[], projectId?: string) => saveWorktreeInclude(bus, entries, ipcProjectId(projectId)))
  ipcMain.handle('mirante:commands:cleanup-worktrees', async (_event, projectId?: string) => cleanupProjectWorktrees(bus, ipcProjectId(projectId), cleanup))
  if (cleanup) {
    ipcMain.handle('mirante:commands:list-work-folders', async (_event, input?: { projectId?: unknown }) => cleanup.list(ipcScoped(input ?? {})))
    ipcMain.handle('mirante:commands:remove-work-folder', async (_event, input: { projectId?: unknown; executionId?: unknown; confirmed?: unknown; expectedUnsavedCount?: unknown; expectedConfirmationToken?: unknown }) => {
      const scoped = ipcScoped(input)
      if (scoped.confirmed !== true) throw new Error('Confirme a remoção da pasta de trabalho.')
      return cleanup.remove({
        projectId: scoped.projectId,
        executionId: typeof scoped.executionId === 'string' ? scoped.executionId : '',
        confirmed: true,
        expectedUnsavedCount: typeof scoped.expectedUnsavedCount === 'number' ? scoped.expectedUnsavedCount : -1,
        expectedConfirmationToken: typeof scoped.expectedConfirmationToken === 'string' ? scoped.expectedConfirmationToken : ''
      })
    })
  }
  ipcMain.handle('mirante:commands:get-notification-preferences', async () => getNotificationPreferences())
  ipcMain.handle('mirante:commands:set-notification-preferences', async (_event, patch: Partial<NotificationPreferences>) => saveNotificationPreferences(patch))
  return { bootstrap: () => bootstrapProject(bus), configureProject: (input: ConfigureProjectInput) => configureProject(bus, input), configureAgent: (input: ConfigureAgentInput) => configureAgent(bus, input), getWorktreeSettings: (projectId?: string) => getWorktreeSettings(bus, projectId), saveWorktreeInclude: (entries: string[], projectId?: string) => saveWorktreeInclude(bus, entries, projectId), cleanupWorktrees: (projectId?: string) => cleanupProjectWorktrees(bus, projectId), createProject: (input: CreateProjectInput) => createProject(bus, input), selectCodexPersonalProfile: (projectId?: string) => selectCodexPersonalProfile(bus, projectId), createAgent: (input: CreateAgentInput) => createAgent(bus, input), createConnection: (input: CreateConnectionInput) => createConnection(bus, input), createTask: (input: CreateTaskInput) => createTask(bus, input), sendMessage: (input: SendMessageInput) => sendOperatorMessage(bus, input), shareContext: (input: ShareContextInput) => shareTaskContext(bus, input), submitReview: (input: ReviewDecisionInput) => submitReviewDecision(bus, input), decideApproval: (input: ApprovalDecisionInput) => decideHumanApproval(bus, input), previewIntegration: (input: PreviewIntegrationInput) => previewIntegration(bus, input), integrateExecution: (input: IntegrateExecutionInput) => integrateExecution(bus, input), decidePlan: (input: PlanDecisionInput) => decidePlanProposal(bus, input), editPlan: (input: PlanEditInput) => editPlanProposal(bus, input), issueAgentInstruction: (input: AgentInstructionInput) => issueAgentInstruction(bus, input), compactMemory: (taskId: string, projectId?: string) => compactTaskMemory(bus, taskId, projectId), configurePolicy: (rules: Partial<Record<PolicyAction, PolicyEffect>>, limits?: Partial<ResourceLimits>, projectId?: string) => configurePolicy(bus, rules, limits, projectId) }
}
