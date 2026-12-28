export type Id = string
/** Project id used when replaying event logs written before project scoping. */
export const LEGACY_PROJECT_ID = 'project-calculator'
/**
 * Papel do orquestrador (o Mirante). O valor gravado continua 'maestro', nome antigo do papel:
 * ele está em eventos persistidos (Event Log/SQLite) como papel, id do agente, actorId, remetente
 * de mensagens e ids de conexão. Trocar o valor exigiria reescrever logs append-only; por isso só
 * o nome visível e o código mudaram. Use estas constantes em código novo.
 */
export const MIRANTE_ROLE = 'maestro' as const
/** Id do agente orquestrador no squad padrão (mesmo valor persistido; ver MIRANTE_ROLE). */
export const MIRANTE_AGENT_ID = 'maestro' as const
/** Nome visível do orquestrador. Logs antigos gravaram 'Maestro'; o projetor troca na leitura. */
export const MIRANTE_NAME = 'Mirante'
export const LEGACY_MIRANTE_NAME = 'Maestro'
export type AgentRole = typeof MIRANTE_ROLE | 'developer' | 'reviewer' | 'specialist' | 'human'
export type AgentStatus = 'idle' | 'working' | 'reviewing' | 'waiting' | 'blocked'
export type TaskStatus = 'draft' | 'queued' | 'in_progress' | 'in_review' | 'awaiting_human' | 'completed' | 'failed'
/** `conversation`: uma resposta do Mirante na conversa (somente leitura, fora do quadro de tarefas). */
export type ExecutionKind = 'planning' | 'consultation' | 'implementation' | 'review' | 'conversation'
export type ExecutionStatus = 'queued' | 'starting' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out'
export type EvidenceKind = 'file' | 'test' | 'log' | 'summary'
export type ApprovalStatus = 'pending' | 'granted' | 'rejected' | 'expired'
export type ContextKind = 'operator_instruction' | 'consultation_summary' | 'implementation_summary' | 'review_feedback' | 'decision' | 'memory_summary'
export type MessageAct = 'request' | 'query' | 'propose' | 'inform' | 'done'
export type PolicyAction = 'planning' | 'consultation' | 'implementation' | 'batch_dispatch' | 'integration' | 'plan_apply'
export type PolicyEffect = 'allow' | 'ask' | 'deny'
export type ConnectionKind = 'delegates' | 'reviews' | 'approves'

export type RuntimeProfileId = 'codex-personal' | 'claude-personal' | 'cursor-personal' | 'openai-api-key'
export const isRuntimeProfileId = (value: unknown): value is RuntimeProfileId =>
  value === 'codex-personal' || value === 'claude-personal' || value === 'cursor-personal' || value === 'openai-api-key'
export type ProjectBadgeColor = 'mint' | 'amber' | 'violet' | 'rose' | 'slate' | 'teal'
export const PROJECT_BADGE_COLORS: readonly ProjectBadgeColor[] = ['mint', 'amber', 'violet', 'rose', 'slate', 'teal']
export const isProjectBadgeColor = (value: unknown): value is ProjectBadgeColor => typeof value === 'string' && (PROJECT_BADGE_COLORS as readonly string[]).includes(value)

export interface Project {
  id: Id
  name: string
  goal: string
  status: 'active' | 'completed'
  createdAt: string
  workspacePath?: string
  allowedCommands?: string[]
  models?: import('./work-models').ProjectModels
  verificationCommand?: string
  runtimeProfile?: RuntimeProfileId
  runtimeProfiles?: Partial<Record<ProviderId, RuntimeProfileId>>
  /** Cor escolhida para o marcador do projeto na faixa; ausente usa cor determinística pelo id. */
  badgeColor?: ProjectBadgeColor
  /** Sigla curta (1–3 caracteres) exibida no marcador da faixa; ausente usa a inicial do nome. */
  shortCode?: string
  /** Regras e instruções permanentes do projeto incluídas no contexto dos agentes. */
  instructions?: string
  /** Prefixo usado nos commits gerados pelo Dev (padrão: `mirante`). */
  commitPrefix?: string
  /** Remove automaticamente o worktree após integrar a entrega (padrão: `true`). */
  autoCleanupWorktree?: boolean
  /** Preferência de revisão definida pela pessoa para este projeto. Ausente em projetos antigos. */
  reviewPreference?: 'always' | 'as-needed'
}
/**
 * Harness que executa um agente. Persistido em evento: adicionar membro e
 * compativel com replay, renomear ou remover nao e. Eventos gravados antes do
 * harness multi-provider nao trazem o campo e sao lidos como 'codex-cli'.
 */
export type ProviderId = 'codex-cli' | 'claude-code' | 'cursor-agent' | 'openai-compatible'

export const PROVIDER_IDS: readonly ProviderId[] = ['codex-cli', 'claude-code', 'cursor-agent', 'openai-compatible']

export const isProviderId = (value: unknown): value is ProviderId => typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value)

export interface SpecialistDefinition {
  id: Id
  projectId: Id
  version: string
  name: string
  role: 'developer' | 'reviewer' | 'specialist'
  mission: string
  provider: ProviderId
  model?: string
  createdAt: string
}
export interface Agent {
  currentActivity?: { kind: 'tool_started' | 'tool_finished' | 'thinking' | 'message'; tool: 'shell' | 'edit' | 'read' | 'search' | 'web' | 'other'; target: string; command?: string; status?: 'ok' | 'error'; since: string; executionId: Id }
  activityCount?: number
  id: Id
  projectId: Id
  name: string
  role: AgentRole
  /** `human` distingue o operador de um agente executavel; os demais sao providers. */
  runtime: ProviderId | 'human' | 'unsupported'
  /** Optional provider model override. Missing means the provider default. */
  model?: string
  specialistId?: Id
  specialistVersion?: string
  status: AgentStatus
  mission?: string
  /** Bicho escolhido pela pessoa; ausente nos agentes antigos, que seguem a ordem das mesas. */
  animal?: string
  /** Mesa pedida na criação (mesa livre clicada); ausente segue a próxima livre. */
  seat?: number
}
export interface Task {
  id: Id
  projectId: Id
  title: string
  objective: string
  scope?: string
  acceptanceCriteria: string[]
  dependencyIds: Id[]
  assigneeId: Id
  /** Agente escolhido para revisar esta tarefa; ausente envia direto à aprovação humana. */
  reviewerId?: Id
  /** Correção de CI presa à execução de PR e ao SHA exato que será corrigido. */
  ciFix?: { executionId: Id; sha: string }
  /** `quick`: criada pelo Modo Rápido, vai do teste direto para a aprovação da pessoa, sem Reviewer. */
  mode?: 'quick'
  /** O plano aprovado dizia "Sem revisor": o revisor ligado ao agente não entra, salvo se o projeto exigir revisão sempre. */
  skipReview?: true
  status: TaskStatus
  artifactIds: Id[]
  executionIds: Id[]
  currentExecutionId?: Id
  createdAt: string
  updatedAt: string
}
export interface ExecutionUsage {
  outputBytes: number
  outputLines: number
  /** Provider-reported token counters when available. */
  inputTokens?: number
  cachedInputTokens?: number
  outputTokens?: number
  /** Optional provider/catalog estimate; absent means cost is unknown. */
  estimatedCostUsd?: number
}
export interface ExecutionResult { summary: string; evidenceIds: Id[] }
export interface PullRequestChecks {
  sha: string
  state: 'pending' | 'passed' | 'failed' | 'none'
  failed: Array<{ name: string; url?: string }>
  checkedAt: string
}
export interface IntegrationPreview {
  executionId: Id
  taskId: Id
  taskTitle: string
  sourceWorktreePath: string
  sourceCommitSha: string
  sourceBaseSha?: string
  targetWorkspacePath: string
  targetBranch: string
  targetHeadSha: string
  targetDirty: boolean
  targetDetached: boolean
  summary: string
  alreadyIntegrated: boolean
  canIntegrate: boolean
  blockReason?: string
}
export interface Execution {
  id: Id
  projectId: Id
  taskId: Id
  kind: ExecutionKind
  agentId: Id
  provider: ProviderId
  runtimeProfile?: RuntimeProfileId
  model?: string
  specialistId?: Id
  specialistVersion?: string
  status: ExecutionStatus
  attempt: number
  parentExecutionId?: Id
  /** Marca a nova tentativa automática depois que o teste do projeto falhou: aponta a execução que falhou. */
  verificationRetryOf?: Id
  workspacePath?: string
  baseWorkspacePath?: string
  isolation?: 'shared' | 'git_worktree'
  isolationBaseSha?: string
  commitSha?: string
  pullRequest?: { url: string; number: number; branch: string; baseBranch: string; state: 'open' | 'closed' | 'merged'; openedAt: string; headSha?: string; checks?: PullRequestChecks }
  lastPullRequestError?: { reason: string; occurredAt: string }
  integratedAt?: string
  integratedBranch?: string
  integratedHeadSha?: string
  lastIntegrationError?: {
    reason: string
    targetBranch: string
    targetHeadSha: string
    sourceCommitSha: string
    occurredAt: string
  }
  startedAt?: string
  finishedAt?: string
  providerThreadId?: string
  usage?: ExecutionUsage
  result?: ExecutionResult
  error?: string
}
/** Arquivo alterado numa entrega; `additions`/`deletions` faltam em binários. */
export interface EvidenceFile {
  path: string
  status: 'added' | 'modified' | 'deleted'
  additions?: number
  deletions?: number
}
export interface Evidence {
  id: Id
  projectId: Id
  taskId: Id
  executionId: Id
  kind: EvidenceKind
  label: string
  uri?: string
  command?: string
  content?: string
  /** Opcionais (PR 6d): eventos antigos não os trazem. */
  files?: EvidenceFile[]
  status?: 'ok' | 'error'
  exitCode?: number
  createdAt: string
}
export interface Approval {
  id: Id
  projectId: Id
  taskId: Id
  executionId: Id
  status: ApprovalStatus
  requestedBy: Id
  decidedBy?: Id
  reason?: string
  requestedAt: string
  decidedAt?: string
}
export interface Context {
  id: Id
  projectId: Id
  taskId: Id
  sourceAgentId: Id
  kind: ContextKind
  content: string
  audienceIds: Id[]
  executionId?: Id
  evidenceIds: Id[]
  createdAt: string
  throughEventId?: Id
}
export interface Message {
  id: Id
  projectId: Id
  taskId: Id
  threadId: Id
  from: Id
  to: Id
  act: MessageAct
  body: string
  occurredAt: string
  replyTo?: Id
  executionId?: Id
  /** Botões de ação de uma resposta do Mirante (já validados contra a lista fechada). */
  actions?: import('./mirante-chat').MiranteAction[]
  /** Resposta do Mirante que não terminou bem; o texto já escrito continua em `body`. */
  outcome?: import('./mirante-chat').MiranteReplyOutcome
  /** Motivo em linguagem simples quando `outcome` existe. */
  failureReason?: string
}
export interface Artifact { id: Id; projectId: Id; taskId: Id; name: string; uri: string; kind: 'file' | 'text' | 'link' }
export interface Connection { id: Id; projectId: Id; sourceId: Id; targetId: Id; kind: ConnectionKind }
export interface PlanSpecialist { key: string; name: string; role: 'developer' | 'reviewer' | 'specialist'; mission: string; provider?: ProviderId; model?: string }
/** developerKey/reviewerKey permanecem para propostas e sessões antigas; assigneeKey é o nome atual. */
export interface PlanTask { key: string; title: string; objective: string; scope?: string; acceptanceCriteria: string[]; assigneeKey: string; developerKey: string; reviewerKey?: string; dependencyKeys: string[] }
export interface PlanProposal {
  id: Id
  projectId: Id
  goal: string
  summary: string
  specialists: PlanSpecialist[]
  tasks: PlanTask[]
  status: 'proposed' | 'applied' | 'rejected'
  createdAt: string
  decidedAt?: string
  /** Human-readable dependency and delegation effects from the last edit. */
  impactSummary?: string[]
  editedAt?: string
}
export interface ResourceLimits { timeoutMinutes: number; maxConcurrentExecutions: number; consecutiveFailureLimit: number }
export interface PolicyConfig { id: Id; projectId: Id; rules: Record<PolicyAction, PolicyEffect>; limits: ResourceLimits; updatedAt: string }
export interface PolicyDecision { id: Id; projectId: Id; action: PolicyAction; effect: PolicyEffect; allowed: boolean; actorId: Id; resourceId?: Id; reason: string; occurredAt: string }

export interface UsageLimitPause { pausedAt: string; resetsAt?: string; message: string }

export type EventType =
  | 'permission.requested' | 'permission.decided' | 'project.allowed_commands.changed' | 'project.models.changed' | 'project.created' | 'project.configured' | 'project.workspace.selected' | 'project.runtime.profile.selected' | 'project.verification.changed' | 'specialist.registered' | 'agent.created' | 'connection.created' | 'task.created' | 'task.queued'
  | 'task.started' | 'task.completed' | 'task.failed'
  | 'execution.created' | 'execution.starting' | 'execution.started' | 'execution.succeeded'
  | 'execution.activity' | 'execution.stop.requested' | 'execution.failed' | 'execution.cancelled' | 'execution.timed_out' | 'evidence.recorded'
  | 'execution.pull_request.opened' | 'execution.pull_request.updated' | 'execution.pull_request.checked' | 'execution.pull_request.commit_added' | 'execution.pull_request.failed'
  | 'execution.commit.created' | 'execution.integrated' | 'execution.integration.failed'
  | 'message.sent' | 'context.shared' | 'review.requested' | 'review.completed'
  | 'approval.requested' | 'approval.granted' | 'approval.rejected' | 'approval.expired'
  | 'human.approval.requested' | 'human.approval.granted' | 'agent.status.changed'
  | 'agent.instruction.issued' | 'agent.runtime.changed' | 'agent.configured'
  | 'plan.proposed' | 'plan.edited' | 'plan.applied' | 'plan.rejected'
  | 'policy.configured' | 'policy.evaluated'
  | 'provider.usage_limit.paused' | 'provider.usage_limit.cleared'
  | 'terminal.opened' | 'terminal.closed' | 'terminal.activity.changed'

export type SessionActivity = 'working' | 'waiting' | 'turn_done' | 'closed'
export type WaitingKind = 'permission' | 'question' | 'auth'

/**
 * Canonical payloads are deliberately kept here instead of inferred in the
 * renderer. Runtime validation is provided by the Main process; this map is
 * the compile-time contract shared by commands, projections and adapters.
 */
export interface EventPayloadMap {
  'project.created': { project?: Project; name?: string; goal?: string; status?: Project['status']; createdAt?: string }
  'project.configured': { name: string; goal: string; badgeColor?: ProjectBadgeColor | null; shortCode?: string | null; instructions?: string | null; commitPrefix?: string | null; autoCleanupWorktree?: boolean }
  'project.workspace.selected': { workspacePath: string }
  'project.runtime.profile.selected': { profile: RuntimeProfileId; provider?: ProviderId; workspacePath: string }
  /** `command` ausente retira a permissão. */
  'permission.requested': { request: PermissionRequest }
  'permission.decided': { requestId: Id; decision: PermissionDecision | 'expired' }
  'project.allowed_commands.changed': { commands: string[] }
  'project.models.changed': { models: import('./work-models').ProjectModels }
  'project.verification.changed': { command?: string; workspacePath: string }
  'agent.runtime.changed': { agentId: Id; provider: ProviderId; model?: string }
  'agent.configured': { agentId: Id; name?: string; mission?: string | null; provider?: ProviderId; model?: string | null }
  'specialist.registered': { specialist: SpecialistDefinition }
  'agent.created': { agent?: Agent; agentId?: Id; name?: string; role?: AgentRole; runtime?: Agent['runtime']; model?: string; specialistId?: Id; specialistVersion?: string; status?: AgentStatus; mission?: string }
  'connection.created': { connection: Connection }
  'task.created': {
    task?: Task
    taskId?: Id
    title?: string
    objective?: string
    scope?: string
    acceptanceCriteria?: string[]
    dependencyIds?: Id[]
    assigneeId?: Id
    status?: TaskStatus
    artifactIds?: Id[]
  }
  'task.queued': { taskId: Id; reason?: 'created' | 'rework' | 'usage_limit' }
  'task.started': { taskId: Id }
  'task.completed': { taskId: Id; artifactIds?: Id[] }
  'task.failed': { taskId: Id; reason: string }
  'execution.created': { execution: Execution }
  'execution.starting': { executionId: Id; taskId: Id }
  'execution.started': { executionId: Id; taskId: Id; startedAt?: string }
  'execution.succeeded': { executionId: Id; taskId: Id; summary?: string; evidenceIds?: Id[]; finishedAt?: string; providerThreadId?: string; usage?: ExecutionUsage }
  'execution.activity': { executionId: Id; agentId: Id; taskId: Id; kind: 'tool_started' | 'tool_finished' | 'thinking' | 'message'; tool: 'shell' | 'edit' | 'read' | 'search' | 'web' | 'other'; target: string; command?: string; exitCode?: number; actionCount: number; status?: 'ok' | 'error' }
  'execution.pull_request.opened': { executionId: Id; taskId: Id; pullRequest: NonNullable<Execution['pullRequest']> }
  'execution.pull_request.updated': { executionId: Id; taskId: Id; pullRequest: NonNullable<Execution['pullRequest']> }
  'execution.pull_request.checked': { executionId: Id; taskId: Id; checks: PullRequestChecks }
  'execution.pull_request.commit_added': { executionId: Id; taskId: Id; fixExecutionId: Id; headSha: string }
  'execution.pull_request.failed': { executionId: Id; taskId: Id; reason: string; occurredAt: string }
  'execution.commit.created': { executionId: Id; taskId: Id; commitSha: string }
  'execution.integrated': { executionId: Id; taskId: Id; commitSha: string; integratedAt: string; targetBranch?: string; targetHeadBefore?: string; targetHeadAfter?: string }
  'execution.integration.failed': { executionId: Id; taskId: Id; sourceCommitSha: string; targetBranch: string; targetHeadSha: string; reason: string; occurredAt: string }
  'execution.stop.requested': { executionId: Id; taskId?: Id; requestedAt?: string }
  'execution.failed': { executionId: Id; taskId: Id; reason: string; finishedAt?: string; providerThreadId?: string; usage?: ExecutionUsage }
  'execution.cancelled': { executionId: Id; taskId: Id; reason?: string; finishedAt?: string; providerThreadId?: string; usage?: ExecutionUsage; usageLimit?: { provider: ProviderId; resetsAt?: string } }
  'execution.timed_out': { executionId: Id; taskId: Id; reason?: string; finishedAt?: string; providerThreadId?: string; usage?: ExecutionUsage }
  'evidence.recorded': { evidence: Evidence }
  'message.sent': { from: Id; to: Id; body: string; taskId?: Id; threadId?: Id; act?: MessageAct; replyTo?: Id; executionId?: Id; stream?: 'stdout' | 'stderr'; runId?: Id }
  'context.shared': { context: Context; contextId?: Id; content?: string; audienceIds?: Id[] }
  'review.requested': { taskId: Id; reviewerId: Id; reviewExecutionId?: Id; subjectExecutionId?: Id }
  'review.completed': { taskId: Id; approved: boolean; notes?: string; reviewExecutionId?: Id; subjectExecutionId?: Id; evidenceIds?: Id[] }
  'approval.requested': { approval: Approval; summary?: string }
  'approval.granted': { approvalId: Id; taskId: Id; executionId?: Id; reason?: string }
  'approval.rejected': { approvalId: Id; taskId: Id; executionId?: Id; reason: string }
  'approval.expired': { approvalId: Id; taskId: Id; executionId?: Id; reason?: string }
  'human.approval.requested': { taskId: Id; summary?: string; approvalId?: Id; executionId?: Id }
  'human.approval.granted': { taskId: Id; approvalId?: Id; executionId?: Id }
  'agent.status.changed': { agentId: Id; status: AgentStatus }
  'agent.instruction.issued': { taskId: Id; agentId: Id; body: string; impactSummary: string[]; executionId?: Id }
  'plan.proposed': { plan: PlanProposal }
  'plan.edited': { plan: PlanProposal; impacts: string[] }
  'plan.applied': { planId: Id; agentIds: Id[]; taskIds: Id[]; decidedAt: string }
  'plan.rejected': { planId: Id; reason?: string; decidedAt: string }
  'policy.configured': { policy: PolicyConfig }
  'policy.evaluated': { decision: PolicyDecision }
  'provider.usage_limit.paused': { provider: ProviderId; pausedAt: string; resetsAt?: string; message: string; executionId?: Id; taskId?: Id }
  'provider.usage_limit.cleared': { provider: ProviderId; clearedAt: string; by: 'time' | 'human' | 'success' }
  /** Só metadados: o conteúdo do terminal nunca entra no Event Log. */
  'terminal.opened': { sessionId: Id; worktreeId: string; openedAt: string; agent?: SessionAgent; conversationId?: Id; path?: string; executionId?: Id; providerThreadId?: string }
  'terminal.closed': { sessionId: Id; worktreeId: string; closedAt: string; exitCode: number | null; reason: 'exited' | 'closed_by_user' | 'app_quit' | 'app_crashed' }
  'terminal.activity.changed': { sessionId: Id; worktreeId: string; state: SessionActivity; kind?: WaitingKind; at: string }
}

export interface DomainEvent<T = Record<string, unknown>> {
  id: Id; type: EventType; projectId: Id; actorId: Id; correlationId: Id; occurredAt: string; payload: T
}

export function normalizeEventProjectId(event: DomainEvent | { projectId?: unknown }): DomainEvent {
  return { ...event, projectId: typeof event.projectId === 'string' && event.projectId ? event.projectId : LEGACY_PROJECT_ID } as DomainEvent
}

export type TypedDomainEvent<K extends EventType> = Omit<DomainEvent<EventPayloadMap[K]>, 'type'> & { type: K }
export type AnyDomainEvent = { [K in EventType]: TypedDomainEvent<K> }[EventType]

export type PermissionDecision = 'allow_once' | 'allow_always' | 'deny'
export type SessionAgent = 'claude-code' | 'codex-cli' | 'cursor-agent'
export type TerminalOpenRequest =
  | { worktreeId: string }
  /** `agentId`: quem está aberto na tela; o Main lê o modelo dele no log, nunca do renderer. */
  | { worktreeId: string; agent: SessionAgent; agentId?: Id }
  | { resumeSessionId: string }
  | { executionId: Id }
export interface AgentSessionItem {
  sessionId: string; agent: SessionAgent; worktreeId: string; folder: string; openedAt: string
  state: 'running' | 'closed'; canResume: boolean; blockReason?: string; executionId?: Id
  activity?: SessionActivity; waitingKind?: WaitingKind; activitySince?: string
}
export interface PermissionRequest {
  id: Id; projectId: Id; taskId: Id; executionId: Id; agentId: Id
  tool: string; command?: string; target?: string; description?: string
  canAlwaysAllow: boolean
  warning?: string
  status: 'pending' | 'allowed' | 'denied' | 'expired'
  requestedAt: string; decidedAt?: string
}

export interface PullRequestPreview {
  executionId: string; available: boolean; hasGitHub: boolean
  blockReason?: string; repository?: string; branch?: string; baseBranch?: string; title?: string
  commitSha: string; possibleSecret: boolean
  updates?: { number: number; url: string }
}
