import type { AgentSessionItem, ConnectionKind, DomainEvent, IntegrationPreview, PullRequestPreview, Project, ProjectBadgeColor, PolicyAction, PolicyEffect, ProviderId, ResourceLimits, TerminalOpenRequest } from './domain'
export type { IntegrationPreview, PullRequestPreview } from './domain'
export type FolderEditorId = 'cursor' | 'vscode' | 'zed' | 'folder'
export interface FolderEditorOption { id: FolderEditorId; label: string }
export interface CloneProgress {
  cloneId: string
  phase: 'preparing' | 'receiving' | 'resolving' | 'checking_out' | 'done' | 'failed' | 'cancelled'
  percent?: number
  message?: string
}
import type { ToolDetection, ToolProvider } from './tool-detection'
import type { DeleteHistoryResult, OpenReportResult, PreparedReport, PrepareReportInput } from './privacy'
import type { MiranteReplyOutcome } from './mirante-chat'

/** Andamento de uma resposta do Mirante. `text` com `replace` recomeça o texto (nova mensagem da ferramenta). */
export type MiranteChatEvent =
  | { projectId: string; turnId: string; kind: 'started' }
  | { projectId: string; turnId: string; kind: 'text'; text: string; replace?: boolean }
  | { projectId: string; turnId: string; kind: 'finished'; status: 'succeeded' | MiranteReplyOutcome }

export interface MiranteBridge {
  events: {
    /** Sem argumento: eventos do projeto ativo. Com id diferente do ativo: `project rejected`. */
    list(projectId?: string): Promise<DomainEvent[]>
    subscribe(listener: (event: DomainEvent) => void): () => void
  }
  commands: {
    bootstrap(): Promise<void>
    configureProject(input: ConfigureProjectInput): Promise<void>
    selectCodexPersonalProfile(projectId?: string): Promise<void>
    selectRuntimePersonalProfile(provider: ProviderId, projectId?: string): Promise<void>
    /** Texto vazio retira a permissão. */
    decidePermission(input: { requestId: string; decision: import('./domain').PermissionDecision; projectId?: string }): Promise<void>
    removeAllowedCommand(input: { command: string; projectId?: string }): Promise<void>
    openPullRequestPage(input: { executionId: string }): Promise<void>
    listEditors(): Promise<FolderEditorOption[]>
    openFolder(input: { projectId?: string; executionId?: string; editor: FolderEditorId }): Promise<void>
    previewPullRequest(input: PullRequestInput): Promise<PullRequestPreview>
    openPullRequest(input: OpenPullRequestInput): Promise<OpenPullRequestResult>
    refreshPullRequest(input: PullRequestInput): Promise<string>
    startCiFix(input: StartCiFixInput): Promise<StartCiFixResult>
    setProjectModels(input: { models: import('./work-models').ProjectModels; projectId?: string }): Promise<void>
    setVerificationCommand(command: string, projectId?: string): Promise<void>
    setAgentRuntime(input: { agentId: string; provider: ProviderId; model?: string; projectId?: string }): Promise<void>
    configureAgent(input: ConfigureAgentInput): Promise<void>
    createAgent(input: CreateAgentInput): Promise<{ agentId: string }>
    /** Deixa o projeto pronto de uma vez: ferramenta, modelo, Dev, Reviewer, teste e autonomia. */
    prepareProject(input: PrepareProjectInput): Promise<PrepareProjectResult>
    createConnection(input: CreateConnectionInput): Promise<{ connectionId: string }>
    createTask(input: CreateTaskInput): Promise<{ taskId: string }>
    /** Modo Rápido: vira tarefa por regra fixa e inicia o Dev, sem plano e sem Reviewer. */
    startQuickTask(input: StartQuickTaskInput): Promise<StartQuickTaskResult>
    retryAfterLimit(input: { provider: ProviderId; projectId?: string }): Promise<{ resumed: number }>
    sendMessage(input: SendMessageInput): Promise<{ messageId: string }>
    shareContext(input: ShareContextInput): Promise<void>
    submitReview(input: ReviewDecisionInput): Promise<void>
    decideApproval(input: ApprovalDecisionInput): Promise<void>
    previewIntegration(input: PreviewIntegrationInput): Promise<IntegrationPreview>
    integrateExecution(input: IntegrateExecutionInput): Promise<IntegrateExecutionResult>
    decidePlan(input: PlanDecisionInput): Promise<void>
    editPlan(input: PlanEditInput): Promise<PlanEditResult>
    issueAgentInstruction(input: AgentInstructionInput): Promise<{ instructionId: string; impacts: string[] }>
    compactMemory(taskId: string, projectId?: string): Promise<void>
    configurePolicy(rules: Partial<Record<PolicyAction, PolicyEffect>>, limits?: Partial<ResourceLimits>, projectId?: string): Promise<void>
    exportAudit(projectId?: string): Promise<{ cancelled: boolean; path?: string; eventCount?: number }>
    getWorktreeSettings(projectId?: string): Promise<WorktreeSettingsInfo>
    saveWorktreeInclude(entries: string[], projectId?: string): Promise<string[]>
    cleanupWorktrees(projectId?: string): Promise<{ removedCount: number }>
    listWorkFolders(input?: { projectId?: string }): Promise<WorkFolder[]>
    removeWorkFolder(input: { projectId?: string; executionId: string; confirmed: true; expectedUnsavedCount: number; expectedConfirmationToken: string }): Promise<void>
    getNotificationPreferences(): Promise<NotificationPreferences>
    setNotificationPreferences(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences>
    getApiKeyStatus?(): Promise<ApiKeyPublicStatus>
    configureApiKey?(input: ConfigureApiKeyInput): Promise<ApiKeyPublicStatus>
    clearApiKey?(): Promise<ApiKeyPublicStatus>
    testApiKey?(): Promise<CodexAvailability>
  }
  /** Projetos: só o Main escolhe pasta e valida; o renderer nunca envia caminho nem projectId arbitrário. */
  projects: {
    list(): Promise<ProjectList>
    /** Seletor nativo. null = cancelado (ativo não muda). Erros: `project path rejected: <motivo>`. */
    choose(): Promise<Project | null>
    /** Só projeto recente conhecido (inclui o legado). Erros: `project rejected: ...`, `project path rejected: ...`. */
    resume(id: string): Promise<Project>
    /** Tira o projeto da faixa sem apagar histórico. Recusa o projeto inicial e projeto com execução em andamento. */
    close(id: string): Promise<void>
    /** Algo mudou em algum projeto (inclusive fora de foco): hora de pedir `list()` de novo. */
    onChanged(listener: () => void): () => void
    /** Inspeciona a pasta do projeto ativo (Git, branch, alterações locais e sugestão de verificação). Sem caminho cru. */
    inspect(): Promise<ProjectInspection>
    /** Escolhe no Main uma pasta-mãe; só o nome volta para a tela. */
    chooseCloneParent(): Promise<string | null>
    startClone(input: { url: string }): Promise<{ cloneId: string; targetName: string }>
    cancelClone(input: { cloneId: string }): Promise<void>
    onCloneProgress(listener: (progress: CloneProgress) => void): () => void
  }
  workspace: { choose(projectId?: string): Promise<string | null>; current(): Promise<string> }
  /** O renderer escolhe a pasta e a CLI; o Main resolve executável, argumentos e ambiente. */
  terminal: {
    worktrees(): Promise<Array<{ id: string; path: string; sessionId: string | null }>>
    open(input: TerminalOpenRequest): Promise<{ sessionId: string; reused: boolean } | { error: string }>
    sessions(): Promise<AgentSessionItem[]>
    canContinue(executionId: string): Promise<{ allowed: boolean; reason?: string } | { error: string }>
    input(input: { sessionId: string; data: string; kind: 'key' | 'paste' }): Promise<void | { error: string }>
    resize(sessionId: string, cols: number, rows: number): Promise<void | { error: string }>
    close(sessionId: string): Promise<void | { error: string }>
    status(sessionId: string): Promise<TerminalSessionStatus | null | { error: string }>
    subscribe(sessionId: string, listener: (data: string) => void): () => void
  }
  /**
   * Conversa com o Mirante (sempre somente leitura). A resposta chega aos poucos por `onEvent`;
   * as mensagens finais chegam pelo Event Log como `message.sent`.
   */
  chat: {
    send(input: { body: string; projectId?: string }): Promise<{ turnId: string }>
    retry(projectId?: string): Promise<{ turnId: string }>
    stop(projectId?: string): Promise<void>
    /** Resposta em andamento no projeto ativo (ao abrir a tela no meio dela). */
    current(projectId?: string): Promise<{ turnId: string; text: string } | null>
    onEvent(listener: (event: MiranteChatEvent) => void): () => void
  }
  /** Detecção de ferramentas: o renderer só pede; o Main consulta as CLIs sem enviar prompt. */
  tools: {
    detect(): Promise<ToolDetection[]>
    recheck(): Promise<ToolDetection[]>
  }
  privacy: {
    /** Remove conversas, tarefas e auditoria do projeto ativo. Recusa com trabalho em andamento. */
    deleteHistory(projectId?: string): Promise<DeleteHistoryResult>
    /** Nomes dos arquivos antigos que apagar o histórico não remove. */
    oldCopies(): Promise<string[]>
    openDataFolder(): Promise<void>
    /** Abre no navegador as regras da empresa dona da ferramenta. */
    openRules(provider: ToolProvider): Promise<void>
  }
  feedback: {
    /** Monta o texto exato que vai sair, com segredos escondidos. Nada sai do computador. */
    prepare(input: PrepareReportInput): Promise<PreparedReport>
    /** Abre o GitHub no navegador com o texto preparado; quem publica é a pessoa. */
    open(id: string): Promise<OpenReportResult>
  }
  codex: {
    available(): Promise<boolean>
    availability(): Promise<CodexAvailability>
    /** Disponibilidade por provider: a UI so oferece adapters presentes na maquina. */
    providers(): Promise<Array<CodexAvailability & { provider: ProviderId }>>
    start(taskId: string, prompt: string): Promise<CodexRunHandle>
    resume(taskId: string): Promise<CodexRunHandle>
    consult(taskId: string, agentIds: string[]): Promise<CodexRunHandle[]>
    startBatch(items: Array<{ taskId: string; prompt: string }>): Promise<BatchItemResult[]>
    proposePlan(goal: string): Promise<CodexRunHandle>
    /** Aprovar o plano é a ordem para começar: inicia as tarefas dele que não dependem de outra. */
    startPlan(planId: string): Promise<StartPlanResult>
    /** Compatibility alias for the first UI. */
    run(taskId: string, prompt: string): Promise<CodexRunHandle>
    cancel(runId: string): Promise<void>
  }
}

export interface ReviewDecisionInput { taskId: string; reviewExecutionId: string; subjectExecutionId: string; approved: boolean; notes: string; evidenceIds?: string[]; projectId?: string }
export interface ApprovalDecisionInput { approvalId: string; approved: boolean; reason?: string; projectId?: string }
export interface PreviewIntegrationInput { executionId: string; projectId?: string }
export interface IntegrateExecutionInput {
  executionId: string
  targetBranch: string
  sourceCommitSha: string
  targetHeadSha: string
  humanConfirmed?: boolean
  projectId?: string
}
export interface IntegrateExecutionResult {
  executionId: string
  taskId: string
  commitSha: string
  targetBranch: string
  targetHeadBefore: string
  targetHeadAfter: string
  integratedAt: string
}
export interface PlanDecisionInput { planId: string; approved: boolean; reason?: string; projectId?: string }
export interface PlanEditInput {
  planId: string
  projectId?: string
  goal: string
  summary: string
  specialists: Array<{ key: string; name: string; role: 'developer' | 'reviewer' | 'specialist'; mission: string; provider?: ProviderId; model?: string }>
  tasks: Array<{ key: string; title: string; objective: string; scope?: string; acceptanceCriteria: string[]; assigneeKey: string; developerKey?: string; reviewerKey?: string; dependencyKeys: string[] }>
}
export interface PlanEditResult { plan: import('./domain').PlanProposal; impacts: string[] }
export interface AgentInstructionInput { taskId: string; agentId: string; body: string; projectId?: string }
export interface ShareContextInput { taskId: string; content: string; audienceIds?: string[]; projectId?: string }
export interface CreateTaskInput { title: string; objective: string; scope?: string; acceptanceCriteria: string[]; assigneeId?: string; reviewerId?: string; dependencyIds?: string[]; projectId?: string }
export interface StartCiFixInput { executionId: string; projectId?: string }
export interface StartCiFixResult { taskId: string; started: boolean; reason?: string }
export interface ConfigureProjectInput { name: string; goal: string; badgeColor?: ProjectBadgeColor | ''; shortCode?: string; instructions?: string; commitPrefix?: string; autoCleanupWorktree?: boolean; reviewPreference?: 'always' | 'as-needed'; projectId?: string }
export interface ConfigureAgentInput { agentId: string; name?: string; mission?: string; provider?: ProviderId; model?: string; animal?: string; projectId?: string }
export interface WorktreeSettingsInfo { worktreeRoot: string; hasGit: boolean; includeEntries: string[]; removableCount: number }
export interface WorkFolder { executionId: string; taskTitle: string; bytes?: number; safe: boolean; blocked?: string; reasons: string[]; unsavedCount?: number; confirmationToken: string }
export interface NotificationPreferences { enabled: boolean; showBadge: boolean; mutedProjectIds: string[]; keepAwake?: boolean }
export interface ProjectSummary {
  project: Project
  /** Agentes executando ou revisando agora. */
  working: number
  /** Pedidos que esperam uma decisão sua (o mesmo número do sino). */
  needsYou: number
}
/** `open` é a faixa de projetos, em ordem estável; `recent` é a mesma lista sem o resumo. */
export interface ProjectList { active: Project; recent: Project[]; open: ProjectSummary[] }
export interface ProjectInspection {
  workspacePath?: string
  hasGit: boolean
  /** O computador ainda não tem o Git: nada se sabe sobre a pasta, e escolher outra não resolve. */
  gitMissing?: true
  branch?: string
  /** Ausente quando não há Git ou quando a leitura falhou: nunca vira zero. */
  localChangesCount?: number
  suggestedVerificationCommand?: string
}
export interface CreateProjectInput { name: string; workspacePath: string }
export interface SendMessageInput { taskId: string; to: string; body: string; act?: 'request' | 'query' | 'propose' | 'inform'; projectId?: string }
export interface StartQuickTaskInput { body: string; projectId?: string }
/** `started: false` quando a tarefa foi criada mas o Dev ainda não começou; `reason` explica em linguagem simples. */
export interface StartQuickTaskResult { taskId: string; started: boolean; reason?: string }

export interface CreateAgentInput {
  name: string; role: 'developer' | 'reviewer' | 'specialist'; mission: string; model?: string; provider?: ProviderId; projectId?: string
  /** Bicho do Escritório (ver shared/animals). */
  animal?: string
  /** Mesa livre escolhida no Escritório. */
  seat?: number
  /** Liga as rotas de revisão sozinho: o revisor recebe os agentes sem rota; um agente novo vai para o revisor existente. */
  autoReviewRoute?: boolean
}
export interface PrepareProjectInput {
  provider: ProviderId
  /** Vazio ou ausente: modelo padrão da ferramenta. Vale para Mirante, Dev e Reviewer. */
  model?: string
  /** Vazio: sem teste automático. */
  verificationCommand: string
  autonomy: 'autonomous' | 'approval'
  /** Quando outro agente revisa antes da pessoa. Ausente: não muda o que o projeto já tem. */
  reviewPreference?: 'always' | 'as-needed'
  projectId?: string
}
export interface PrepareProjectResult { createdAgentIds: string[] }
export interface CreateConnectionInput { sourceId: string; targetId: string; kind: ConnectionKind; projectId?: string }

export type CodexStatus = 'queued' | 'starting' | 'running' | 'succeeded' | 'completed' | 'failed' | 'cancelled' | 'timed_out'

export interface StartPlanResult {
  started: string[]
  /** Prontas que não começaram agora, com o motivo que a pessoa lê. */
  waiting: Array<{ taskId: string; title: string; reason: string }>
}

/** Resultado por item do lote (G3): falha de um item não apaga a execução iniciada pelo outro. */
export type BatchItemResult = { taskId: string; ok: true; handle: CodexRunHandle } | { taskId: string; ok: false; reason: string }

export interface CodexRunHandle {
  id: string
  runId: string
  executionId: string
  taskId: string
  status: CodexStatus
  startedAt?: string
  pid?: number
}

export interface CodexAvailability {
  available: boolean
  version?: string
  error?: string
}

declare global { interface Window { mirante?: MiranteBridge } }

export type TerminalSessionStatus = { state: 'running' } | { state: 'closed'; exitCode: number | null; message: string }

export interface PullRequestInput { executionId: string; projectId?: string }
export interface OpenPullRequestInput extends PullRequestInput {
  approvalId?: string; commitSha: string; baseBranch: string; humanConfirmed: true; secretConfirmed?: boolean; repository?: string
}
export interface OpenPullRequestResult { url: string; number: number; branch: string }

export interface ApiKeyPublicStatus {
  configured: boolean
  baseUrl: string
  model: string
  maskedKey?: string
  /** `true` quando o cofre do sistema pode cifrar a chave em disco. */
  encryptionAvailable?: boolean
  /** `true` quando a chave atual está gravada cifrada em disco. */
  persisted?: boolean
  /** `true` quando uma cópia legada em texto puro ainda está no disco. */
  plaintextCopyRemains?: boolean
}

export interface ConfigureApiKeyInput {
  baseUrl?: string
  model?: string
  apiKey: string
}
