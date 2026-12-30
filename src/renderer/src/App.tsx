/// <reference types="vite/client" />
import { noticeText, sendQuick, type TaskNotice } from './quick-mode-model'
import { buildTaskPrompt, runWithCodex } from './actions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MiranteCommandCenter } from './MiranteCommandCenter'
import { PlanEditor } from './PlanEditor'
import { PlanProposalPanel, selectPendingPlan } from './PlanProposalPanel'
import { reviewPreferenceUpdate } from './review-preference-model'
import { useAppStore } from './store'
import { initialDemoSelection, resolveDemoMode, useEventStream } from './events'
import { Inspector } from './Inspector'
import { formatFailureReason } from './failure-message'
import { getRecoverySummary, RecoveryPanel } from './recovery'
import { Operations } from './Operations'
import { KanbanBoard } from './KanbanBoard'
import { latestPulse, projectOfficeScene } from './office-scene-model'
import { createDemoOfficeEvents, DEMO_NOW, DEMO_WORKSPACE_PATH } from './demo-office'
import { autonomyModeForPolicy, autonomyModeFromMessage, autonomyRules, type AutonomyMode } from '../../shared/mirante-intent'
import { applyMiranteChatEvent, createStampClock, demoChunks, demoMiranteReply, liveText, miranteAnnouncement, NO_BRIDGE_REPLY, retryableMessageId, type MiranteChatMessage, type MiranteLive } from './mirante-chat-model'
import type { MiranteAction } from '../../shared/mirante-chat'
import { ActivityPage } from './ActivityPage'
import { SettingsPage } from './SettingsPage'
import { ToolsSettingsPanel } from './ToolsSettingsPanel'
import { VerificationCommandField } from './VerificationCommandField'
import { ProjectPreparationPanel } from './ProjectPreparationPanel'
import { RolePresetActions, TaskStartPreview } from './TaskStartPreview'
import { agentsWithActiveRun } from './task-preview-model'
import { OperatorSessionProvider, type OperatorSessionValue } from './operator-session'
import { nextOperatorAction } from './operator-next-action'
import { projectAttention } from './project-attention'
import { stageInSentence } from './stage-names'
import { handleAttentionAction } from './attention-action'
import { applyAppPreferences, loadAppPreferences, resetPreferences, saveAppPreferences, terminalPreferencesFrom, type AppPreferences } from './app-preferences'
import { TEXTS } from './idiomas/textos'
import { LanguageContext } from './idiomas/useTexts'
import { applyProjectProfile, confirmedProfile, type ProfileImportConfirmation, type ProjectConfigProfile, type SettingsSectionId } from './settings-model'
import { hasSession, hashFor, viewFromHash, type AppView } from './app-views'
import { AppTabs, selectedTab, tabId, tabPanelId, type AppTab } from './AppTabs'
import { castFor } from './cerrado/cast'
import brandLogo from '../../brand/sabia-64.png'
import { Icon } from './cerrado/icons'
import { changedFiles, timelineFor } from './cerrado/session-model'
import { Drawer, Workspace, type DrawerId, type WorkAgent } from './cerrado/Workspace'
import { createIdleDemoEvents, createIntegrationDemoEvents, createIpeEvents, createT9ProposalDemoEvents, createUsageLimitDemoEvents, IPE_NOW } from './demo-ipe'
import { primaryRequest, projectOperational, type OperationalRequest } from './operational-projection'
import { collaborationVisits, deskFatigue, deskLine, deskScreen } from './cerrado/office-desk'
import { projectEvents } from '../../core/projector'
import { TerminalPanel, type TerminalPrefill } from './TerminalPanel'
import { MiranteAgentPrompt, MiranteProjectIntro, MiranteWelcome } from './cerrado/MiranteWelcome'
import { PrepareProjectCard, type PrepareProjectCardProps } from './cerrado/PrepareProjectCard'
import { Onboarding, type ReviewPreference } from './cerrado/Onboarding'
import { onboardingKind, onboardingStep, readSkipped, readStarted, writeSkipped, writeStarted, type OnboardingStep } from './onboarding-model'
import { autoPlanGoal } from './auto-plan-model'
import { CloneProjectCard } from './CloneProjectCard'
import { readPrepareEdits, savePrepareEdits, buildPrepareInput, declaredToolProfilesForProject, defaultPrepareAutonomy, needsPreparation, readyToolsForPrepare, recordPrepareEdit, resolvePrepareDraft, toolAvailability, withoutProjectEntry, withProjectEntry, type PrepareProjectEdits } from './prepare-project-model'
import { AgentCreateForm, type AgentCreateSubmit } from './cerrado/AgentCreateForm'
import type { AgentSuggestion } from './agent-suggestions'
import { nextWelcomeStage, readWelcomeStorage, resolveWelcomeStage, writeWelcomeStage, type WelcomeStage } from './first-run'
import { buildWelcome, demoWelcome } from './welcome-model'
import { ProjectStrip } from './ProjectStrip'
import { isGitMissingError } from '../../shared/git-missing'
import { GitMissingNotice } from './cerrado/GitMissingNotice'
import { isNonGitProjectError } from './ProjectPicker'
import { demoProjectStrip } from './project-strip-model'
import { progressStrip } from './progress-strip-model'
import { TaskReviewDialog, type ConfirmedIntegration } from './TaskReviewDialog'
import { isTaskExecutionActive, taskForAgentSelection } from './conversation-mode'
import { UsageLimitNotice } from './UsageLimitNotice'
import { pausedTaskReviewText, pausedTaskUsageLimit, usageLimitView } from './usage-limit-model'
import { latestImplementationId, taskReview } from './task-review-model'
import { adeAgentRows, taskStatusLabel, taskStatusText, usageRows } from './ade-model'
import { EMPTY_TEXT, focusAllowsShortcut, focusTargetFor, isNextRequestKey, nextRequest, requestNoticeSurvives, requestQueue, revalidatePending, shortcutViews, type NextRequestStep } from './next-request'
import { Panel, PanelHeader, type UiState } from './ui'
import type { PlanProposal, PolicyAction, PolicyEffect, ProviderId, ResourceLimits, Task } from '../../shared/domain'
import { CURSOR_WRITE_BLOCK_MESSAGE, providerCanImplement } from '../../shared/provider-capabilities'
import type { ConfigureAgentInput, ConfigureProjectInput, CreateAgentInput, FolderEditorId, FolderEditorOption, NotificationPreferences, ProjectInspection, WorktreeSettingsInfo } from '../../shared/bridge'
import type { PrepareReportInput } from '../../shared/privacy'
import { apiKeyCountsAsReadyTool, apiKeyIsReady, hasReadyImplementableTool, type ToolDetection, type ToolProvider } from '../../shared/tool-detection'
import { resolveApiKeySession } from '../../shared/api-key-check'

const toolsFailure = (error: unknown): string => `A verificação falhou${error instanceof Error && error.message ? `: ${formatFailureReason(error.message) ?? error.message}` : '.'} Tente verificar de novo.`

const labels: Record<string, string> = {
  'message.sent': 'Mensagem enviada', 'task.started': 'Tarefa iniciada', 'task.completed': 'Implementação entregue',
  'review.requested': 'Revisão solicitada', 'review.completed': 'Revisão concluída', 'human.approval.requested': 'Aprovação necessária',
  'human.approval.granted': 'Entrega aprovada', 'approval.requested': `Entrega ${stageInSentence('needsYou')}`, 'approval.granted': 'Entrega aprovada',
  'approval.rejected': 'Aprovação rejeitada', 'execution.created': 'Execução criada', 'execution.started': 'Execução iniciada',
  'execution.succeeded': 'Execução concluída', 'execution.failed': 'Execução falhou', 'execution.cancelled': 'Execução cancelada',
  'evidence.recorded': 'Evidência registrada', 'agent.status.changed': 'Status atualizado', 'agent.instruction.issued': 'Grito do Mirante', 'plan.proposed': 'Plano proposto',
  'plan.edited': 'Plano ajustado', 'plan.applied': 'Plano aplicado', 'plan.rejected': 'Plano rejeitado', 'execution.integrated': 'Entrega integrada', 'execution.integration.failed': 'Integração abortada'
}
const errorText = (error: unknown): string => { const raw = error instanceof Error ? error.message : String(error); return formatFailureReason(raw) ?? raw }

/** Quanto a revisão espera a resposta do GitHub antes de liberar a integração local. */
const PR_CHECK_PATIENCE_MS = 8_000


export function App() {
  const projectError = useEventStream()
  const { project, projects, specialists, agents, connections, tasks, executions, evidence, approvals, contexts, messages, plans, policy, policyDecisions, events, hydrate } = useAppStore()
  const hasBridge = typeof window !== 'undefined' && Boolean(window.mirante)
  const demoMode = typeof window === 'undefined' ? '' : resolveDemoMode(window.location.search, hasBridge)
  const isDemo = Boolean(demoMode)
  const isCursorOnlyPreview = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('cursor-only') === '1'
  const isUsageLimitDemo = demoMode === 'ipe' && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('pause') === 'limit'
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [usageLimitBusy, setUsageLimitBusy] = useState<ProviderId | null>(null)
  const [usageLimitError, setUsageLimitError] = useState<{ provider: ProviderId; message: string } | null>(null)
  const [resumeRefusal, setResumeRefusal] = useState<{ taskId: string; executionId?: string; reason: string } | null>(null)
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [contextDraft, setContextDraft] = useState('')
  const [quick, setQuick] = useState(false)
  const [quickNotice, setQuickNotice] = useState<TaskNotice | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [instructionNotice, setInstructionNotice] = useState<{ agentName: string; impacts: string[] } | null>(null)
  /** Resposta do Mirante sendo escrita agora (desktop pela ponte; demonstração por roteiro). */
  const [miranteLive, setMiranteLive] = useState<MiranteLive | null>(null)
  const [miranteAnnounce, setMiranteAnnounce] = useState('')
  /** Resposta terminada cujo texto final ainda vai chegar pelo Event Log; o anúncio sai quando chegar. */
  const [pendingAnnouncement, setPendingAnnouncement] = useState<{ status: 'succeeded' | 'failed' | 'stopped'; since: number } | null>(null)
  const demoTimer = useRef<number | undefined>(undefined)
  const demoClock = useRef<(() => string) | undefined>(undefined)
  const demoStop = useRef<(() => void) | undefined>(undefined)
  const [messageAct, setMessageAct] = useState<'request' | 'query' | 'propose' | 'inform'>('inform')
  const [busy, setBusy] = useState(false)
  const [returnView, setReturnView] = useState<AppView>('ade')
  const [drawer, setDrawer] = useState<DrawerId | null>(null)
  /** Respostas do Mirante sem ponte (web e demo): vivem só nesta janela, nada é gravado. */
  const [localTurns, setLocalTurns] = useState<Array<MiranteChatMessage & { to: string }>>([])
  const [appPreferences, setAppPreferences] = useState<AppPreferences>(loadAppPreferences)
  const texts = TEXTS[appPreferences.language]
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>({ enabled: true, showBadge: true, mutedProjectIds: [] })
  const [worktreeSettings, setWorktreeSettings] = useState<WorktreeSettingsInfo | null>(null)
  const [activeView, setActiveView] = useState<AppView>(() => (typeof window !== 'undefined' && window.location.hash) ? viewFromHash() : loadAppPreferences().defaultView)
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSectionId>('project')
  const [selectedAgentId, setSelectedAgentId] = useState<string>('')
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [showTaskForm, setShowTaskForm] = useState(false)
  // G2: a revisão fixa projeto, tarefa, agente selecionado e a implementação no momento em que abre.
  const [reviewTarget, setReviewTarget] = useState<{ projectId: string; taskId: string; agentId: string; executionId?: string; adjust?: boolean } | null>(null)
  const [integrationPreview, setIntegrationPreview] = useState<import('../../shared/bridge').IntegrationPreview | undefined>(undefined)
  const [integrationLoading, setIntegrationLoading] = useState(false)
  const [integrationError, setIntegrationError] = useState<string | undefined>(undefined)
  const [integrationTick, setIntegrationTick] = useState(0)
  const [continueEligibility, setContinueEligibility] = useState<{ executionId: string; allowed: boolean } | null>(null)
  const [continueBusy, setContinueBusy] = useState(false)
  const [continueError, setContinueError] = useState<string | undefined>(undefined)
  const [folderEditors, setFolderEditors] = useState<FolderEditorOption[]>([])
  const [folderBusy, setFolderBusy] = useState(false)
  const [folderError, setFolderError] = useState<string | undefined>(undefined)
  const [terminalSessionToSelect, setTerminalSessionToSelect] = useState<string | undefined>(undefined)
  const reviewButtonRef = useRef<HTMLButtonElement>(null)
  // G5: o percurso guarda só o pedido visitado e a ordem vista; a fila continua derivada dos eventos.
  const [visit, setVisit] = useState<{ projectId: string; key: string; order: string[]; agentId: string; taskId: string } | null>(null)
  // Aviso "Pedido não está mais pendente" leva o projeto e a fila de quando apareceu (ver requestNoticeSurvives).
  const [requestNotice, setRequestNotice] = useState<{ text: string; scope?: { projectId?: string; keys: string[] } }>({ text: '' })
  const requestStatus = requestNotice.text
  const setRequestStatus = (text: string) => setRequestNotice({ text })
  const setGoneNotice = (text: string) => setRequestNotice({ text, scope: { projectId: project?.id, keys: requestItemsRef.current.map((item) => item.key) } })
  const [requestFocus, setRequestFocus] = useState<{ target: 'plan' | 'request'; tick: number } | null>(null)
  const visitOrigin = useRef<{ view: AppView; agentId: string; taskId: string; focus: Element | null; centerScroll: number } | null>(null)
  const announcedGone = useRef('')
  const pendingFocus = useRef<{ key: string; order: string[] } | null>(null)
  const [taskTitle, setTaskTitle] = useState('')
  const [taskObjective, setTaskObjective] = useState('')
  const [taskScope, setTaskScope] = useState('')
  const [taskCriteria, setTaskCriteria] = useState('')
  const [taskAssigneeId, setTaskAssigneeId] = useState('')
  const [taskDependencyIds, setTaskDependencyIds] = useState<string[]>([])
  const [showProjectForm, setShowProjectForm] = useState(false)
  const [projectNameDraft, setProjectNameDraft] = useState('')
  const [projectGoalDraft, setProjectGoalDraft] = useState('')
  const [consultantIds, setConsultantIds] = useState<string[]>([])
  const [showMirante, setShowMirante] = useState(false)
  const [planEditorOpen, setPlanEditorOpen] = useState(false)
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null)
  const [demoReviewPreference, setDemoReviewPreference] = useState<'always' | 'as-needed' | undefined>(undefined)
  const [showPolicy, setShowPolicy] = useState(false)
  const [policyDraft, setPolicyDraft] = useState<Record<PolicyAction, PolicyEffect>>({ planning: 'allow', consultation: 'allow', implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' })
  const [autonomyDraft, setAutonomyDraft] = useState<AutonomyMode>('approval')
  const [limitsDraft, setLimitsDraft] = useState<ResourceLimits>({ timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 })
  const [exportStatus, setExportStatus] = useState<string | null>(null)
  const [codexAvailability, setCodexAvailability] = useState<{ available: boolean; version?: string; error?: string } | null>(null)
  const [runtimeProviders, setRuntimeProviders] = useState<Array<{ provider: import('../../shared/domain').ProviderId; available: boolean; version?: string; error?: string }>>([])
  const [toolDetections, setToolDetections] = useState<ToolDetection[] | null>(null)
  const [checkingTools, setCheckingTools] = useState(false)
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false)
  const [apiKeyTested, setApiKeyTested] = useState(false)
  const [apiKeyNotice, setApiKeyNotice] = useState<string | null>(null)
  const apiKeyReady = apiKeyCountsAsReadyTool({ configured: apiKeyConfigured, tested: apiKeyTested })
  /** Estágio das boas-vindas; `null` até os dados carregarem, para não confundir quem já usa o app com instalação nova. */
  const [welcomeStage, setWelcomeStage] = useState<WelcomeStage | null>(null)
  const [skippedOnboarding, setSkippedOnboarding] = useState<string[]>(() => typeof window === 'undefined' ? [] : readSkipped())
  const [confirmedSteps, setConfirmedSteps] = useState<OnboardingStep[]>([])
  const [reviewingOnboarding, setReviewingOnboarding] = useState(false)
  const [startedOnboarding, setStartedOnboarding] = useState<string[]>(() => typeof window === 'undefined' ? [] : readStarted())
  const [firstRequest, setFirstRequest] = useState('')
  /** Resposta cujo plano já foi pedido pelo app: o botão repetido some. */
  const [autoPlannedReply, setAutoPlannedReply] = useState('')
  const [firstReviewPreference, setFirstReviewPreference] = useState<ReviewPreference>('as-needed')
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneBusy, setCloneBusy] = useState(false)
  /** Passeio fictício do primeiro uso: a demonstração avança sem ferramenta, pasta nem IA de verdade. */
  const [tour, setTour] = useState({ tool: false, project: false, team: false })
  const [welcomeProjectIssue, setWelcomeProjectIssue] = useState<'not_git' | 'git_missing' | null>(null)
  const [terminalPrefill, setTerminalPrefill] = useState<TerminalPrefill | undefined>(undefined)
  const [sessionOpenRequest, setSessionOpenRequest] = useState(0)
  /** Gaveta "Novo agente": aberta pela mesa livre (com a mesa), pelo Mirante (com sugestão) ou por Configurações. */
  const [prepareEdits, setPrepareEdits] = useState<Record<string, PrepareProjectEdits>>({})
  const [prepareErrors, setPrepareErrors] = useState<Record<string, string>>({})
  const [agentCreator, setAgentCreator] = useState<{ seat?: number; suggestionId?: AgentSuggestion['id'] } | null>(null)
  const [toolsError, setToolsError] = useState<string | null>(null)
  const [projectInspection, setProjectInspection] = useState<ProjectInspection | null>(null)
  const [sceneNow, setSceneNow] = useState(() => Date.now())
  useEffect(() => { const timer = window.setInterval(() => setSceneNow(Date.now()), 10000); return () => window.clearInterval(timer) }, [])

  useEffect(() => {
    const demoValue = demoMode
    if (!demoValue) return
    const firstUsePreview = demoValue === 'primeiro-uso'
    const cursorOnlyPreview = isCursorOnlyPreview
    hydrate(firstUsePreview ? [] : demoValue === 'ipe' ? (new URLSearchParams(window.location.search).get('pause') === 'limit' ? createUsageLimitDemoEvents() : createIpeEvents()) : demoValue === 'integracao' ? createIntegrationDemoEvents() : demoValue === 'ocioso' || demoValue === 't9-escolha' ? createIdleDemoEvents() : demoValue === 't9-proposta' ? createT9ProposalDemoEvents() : createDemoOfficeEvents(demoValue === '12' ? 12 : 6))
      setRuntimeProviders(firstUsePreview && !cursorOnlyPreview
        ? [
            { provider: 'codex-cli', available: false, error: 'login necessário' },
            { provider: 'claude-code', available: false, error: 'não encontrado' },
            { provider: 'cursor-agent', available: false, error: 'não encontrado' }
          ]
        : cursorOnlyPreview
          ? [
              { provider: 'codex-cli', available: false, error: 'não encontrado' },
              { provider: 'claude-code', available: false, error: 'não encontrado' },
              { provider: 'cursor-agent', available: true, version: 'simulada' }
            ]
        : [
            { provider: 'codex-cli', available: true, version: 'simulada' },
            { provider: 'claude-code', available: true, version: 'simulada' },
            { provider: 'cursor-agent', available: true, version: 'simulada' }
          ])
    setToolDetections(firstUsePreview && !cursorOnlyPreview
      ? [
          { provider: 'codex-cli', state: 'signed_out', checkedAt: DEMO_NOW, nextAction: 'Entre na sua conta para continuar.' },
          { provider: 'claude-code', state: 'missing', checkedAt: DEMO_NOW, nextAction: 'Instale o Claude Code para continuar.' },
          { provider: 'cursor-agent', state: 'missing', checkedAt: DEMO_NOW, nextAction: 'Instale o Cursor CLI para continuar.' }
        ]
      : cursorOnlyPreview
        ? [
            { provider: 'codex-cli', state: 'missing', checkedAt: DEMO_NOW, nextAction: 'Instale o Codex para continuar.' },
            { provider: 'claude-code', state: 'missing', checkedAt: DEMO_NOW, nextAction: 'Instale o Claude Code para continuar.' },
            { provider: 'cursor-agent', state: 'ready', version: 'simulada', checkedAt: DEMO_NOW, nextAction: 'Nada a fazer: pronto para usar.' }
          ]
      : [
          { provider: 'codex-cli', state: 'ready', version: 'simulada', checkedAt: DEMO_NOW, nextAction: 'Nada a fazer: pronto para usar.' },
          { provider: 'claude-code', state: 'ready', version: 'simulada', checkedAt: DEMO_NOW, nextAction: 'Nada a fazer: pronto para usar.' },
          { provider: 'cursor-agent', state: 'ready', version: 'simulada', checkedAt: DEMO_NOW, nextAction: 'Nada a fazer: pronto para usar.' }
        ])
    setProjectInspection({ workspacePath: DEMO_WORKSPACE_PATH, hasGit: true, branch: 'main', localChangesCount: 0 })
    setWorktreeSettings({ worktreeRoot: '~/mirante/tarefas', hasGit: true, includeEntries: ['.env', '.env.local'], removableCount: 1 })
    const selection = initialDemoSelection(demoValue)
    if (selection.taskId !== undefined) setSelectedTaskId(selection.taskId)
    if (selection.agentId !== undefined) setSelectedAgentId(selection.agentId)
    if (firstUsePreview) {
      setReviewTarget(null)
    } else if (demoValue === 't9-proposta' || demoValue === 't9-escolha') {
      setActiveView('ade')
      setDemoReviewPreference(demoValue === 't9-proposta' ? 'as-needed' : undefined)
      if (demoValue === 't9-proposta') {
        setDrawer('mirante')
        if (cursorOnlyPreview) setPlanEditorOpen(true)
      }
    } else if (demoValue === 'integracao') {
      setReviewTarget({ projectId: 'project-demo-ipe', taskId: 'ipe-done-0', agentId: 'ipe-agent-2', executionId: 'ipe-run-done' })
    }
  }, [demoMode, hydrate, isCursorOnlyPreview])
  const isFirstUsePreview = demoMode === 'primeiro-uso'
  const task = tasks.find((item) => item.id === selectedTaskId)
  const selectedAgent = agents.find((agent) => agent.id === selectedAgentId)
  const developers = agents.filter((agent) => agent.role === 'developer')
  const consultants = agents.filter((agent) => agent.runtime !== 'human' && agent.role !== 'maestro' && agent.id !== task?.assigneeId)
  const taskExecutions = task ? executions.filter((execution) => execution.taskId === task.id) : []
  const activeExecutions = taskExecutions.filter((execution) => ['queued', 'starting', 'running'].includes(execution.status))
  const activeExecution = activeExecutions[0]
  const allActiveExecutions = executions.filter((execution) => ['queued', 'starting', 'running'].includes(execution.status))
  const activeConsultations = activeExecutions.filter((execution) => execution.kind === 'consultation')
  const reviewExecution = [...taskExecutions].reverse().find((execution) => execution.kind === 'review')
  const pendingApproval = task ? approvals.find((approval) => approval.taskId === task.id && approval.status === 'pending') : undefined
  const pendingApprovals = approvals.filter((approval) => approval.status === 'pending')
  const commandApproval = pendingApproval ?? pendingApprovals[0]
  const commandApprovalTask = commandApproval ? tasks.find((candidate) => candidate.id === commandApproval.taskId) : undefined
  const readyTasks = tasks.filter((item) => item.status === 'queued' || item.status === 'failed')
  const pendingPlan = selectPendingPlan(plans, selectedPlanId)
  const planningExecution = [...executions].reverse().find((execution) => execution.kind === 'planning' && ['queued', 'starting', 'running'].includes(execution.status))
  const attention = useMemo(() => projectAttention(events), [events])
  const operationalNow = demoMode === 'ipe' ? Date.parse(IPE_NOW) : isDemo ? Date.parse(DEMO_NOW) : sceneNow
  // Lista, fila, quadro, rodapé e cena leem a mesma projeção (P2): os números são sempre os mesmos.
  const projected = useMemo(() => projectEvents(events), [events])
  const [permissionFocus, setPermissionFocus] = useState<{ id: string }>()
  const operational = useMemo(() => projectOperational(projected, { now: operationalNow, projectId: project?.id }), [events, operationalNow, project?.id])
  const strip = useMemo(() => progressStrip(projected, operational.requests, project?.id), [projected, operational, project?.id])
  const usageLimitItems = useMemo(() => isDemo && !isUsageLimitDemo ? [] : usageLimitView(projected.usageLimits, operationalNow), [events, isDemo, isUsageLimitDemo, operationalNow])
  const officeScene = useMemo(() => projectOfficeScene({ agents, tasks, executions, connections, approvals, messages, policy, attention, now: demoMode ? DEMO_NOW : new Date(sceneNow).toISOString(), offlineAgentIds: demoMode === '12' ? ['demo-agent-11'] : [] }), [agents, tasks, executions, connections, approvals, messages, policy, attention, demoMode, sceneNow])
  const adeRows = useMemo(() => adeAgentRows(agents, attention, project?.id, operational), [agents, attention, project?.id, operational])
  const workAgents = useMemo<WorkAgent[]>(() => {
    const byId = new Map(operational.agents.map((agent) => [agent.id, agent]))
    const instructionByAgent = new Map(officeScene.pulses.map((pulse) => [pulse.agentId, pulse.body]))
    const activityByAgent = new Map(officeScene.agents.flatMap((agent) => agent.currentActivity?.target ? [[agent.id, agent.currentActivity.target] as const] : []))
    const sinceByAgent = new Map(officeScene.agents.flatMap((agent) => agent.stateSince ? [[agent.id, agent.stateSince] as const] : []))
    const visitByGuest = new Map(collaborationVisits(officeScene, new Map(tasks.map((task) => [task.id, task.assigneeId])), new Map(executions.map((execution) => [execution.id, execution.status]))).map((visit) => [visit.guestId, visit]))
    return castFor(events, agents.filter((agent) => !project || agent.projectId === project.id), project?.id).flatMap((member) => {
      const agent = byId.get(member.agentId)
      if (!agent) return []
      const requests = operational.requests.filter((request) => request.agentId === agent.id)
      const state = agent.state as UiState
      const since = sinceByAgent.get(agent.id)
      const primary = primaryRequest(requests)
      const line = deskLine({ state, reason: agent.reason, detail: primary?.detail, requestKind: primary?.kind, instruction: instructionByAgent.get(agent.id) })
      const screen = deskScreen(state, activityByAgent.get(agent.id))
      const fatigue = deskFatigue({ state, lastSignalAt: since, now: operationalNow })
      const visit = visitByGuest.get(agent.id)
      return [{
        id: agent.id, name: agent.name, state, reason: agent.reason, member, requests,
        ...(line ? { line } : {}),
        ...(screen ? { screen } : {}),
        ...(fatigue ? { fatigue } : {}),
        ...(since ? { since } : {}),
        ...(visit ? { visitHostId: visit.hostId, visitKind: visit.kind, visitPhase: visit.phase } : {})
      }]
    })
  }, [events, agents, project, operational, officeScene, tasks, executions, operationalNow])
  const files = useMemo(() => changedFiles(executions, evidence), [executions, evidence])
  const timeline = useMemo(() => timelineFor(selectedAgentId, { messages: [...messages, ...localTurns.map((turn) => ({ ...turn, projectId: '', taskId: '', threadId: '', act: 'inform' as const }))], executions, events, evidence, contexts, tasks, agents, now: operationalNow }), [selectedAgentId, messages, localTurns, executions, events, evidence, contexts, tasks, agents, operationalNow])
  const review = useMemo(() => reviewTarget && reviewTarget.projectId === project?.id
    ? taskReview({ projectId: project.id, task: tasks.find((item) => item.id === reviewTarget.taskId), executions, evidence, agents, events, verificationCommand: project.verificationCommand }, reviewTarget.executionId)
    : undefined, [reviewTarget, project?.id, project?.verificationCommand, tasks, executions, evidence, agents, events])
  const reviewedTask = review ? tasks.find((item) => item.id === review.taskId) : undefined
  const reviewPause = review && reviewedTask ? pausedTaskUsageLimit(reviewedTask, executions, projected.usageLimits, operationalNow) : undefined
  const reviewPauseNotice = reviewPause ? pausedTaskReviewText(reviewPause, operationalNow) : undefined
  useEffect(() => {
    let cancelled = false
    setContinueEligibility(null)
    setContinueError(undefined)
    setFolderError(undefined)
    if (isDemo || !review?.execution || !window.mirante) { setFolderEditors([]); return }
    const executionId = review.execution.id
    void window.mirante.terminal.canContinue(executionId).then((result) => {
      if (cancelled) return
      setContinueEligibility({ executionId, allowed: 'allowed' in result && result.allowed })
    }).catch(() => { if (!cancelled) setContinueEligibility({ executionId, allowed: false }) })
    void window.mirante.commands.listEditors().then((items) => { if (!cancelled) setFolderEditors(items) }).catch(() => { if (!cancelled) setFolderEditors([]) })
    return () => { cancelled = true }
  }, [isDemo, review?.execution?.id, project?.id])
  const openReview = () => {
    if (!project || !task) return
    setReviewTarget({ projectId: project.id, taskId: task.id, agentId: selectedAgentId, executionId: latestImplementationId(task, executions, project.id) })
  }
  /** Abre a revisão da entrega exata do pedido (aprovação → tarefa e execução). Não decide nada. */
  const openReviewFor = (request: OperationalRequest, adjust = false) => {
    const approval = approvals.find((item) => item.id === request.targetId)
    if (!project || !approval) return
    setSelectedAgentId(request.agentId)
    setSelectedTaskId(approval.taskId)
    setReviewTarget({ projectId: project.id, taskId: approval.taskId, agentId: request.agentId, executionId: approval.executionId, adjust })
  }
  const openIntegrationReviewFor = (request: OperationalRequest) => {
    const execution = executions.find((item) => item.id === request.targetId)
    if (!project || !execution) return
    setSelectedAgentId(request.agentId)
    setSelectedTaskId(execution.taskId)
    setReviewTarget({ projectId: project.id, taskId: execution.taskId, agentId: request.agentId, executionId: execution.id })
  }
  const openCiReviewFor = (request: OperationalRequest) => {
    const target = request.target
    if (!project || target.type !== 'ci_fix') return
    const execution = executions.find((item) => item.id === target.executionId && item.projectId === project.id)
    const task = execution && tasks.find((item) => item.id === execution.taskId && item.projectId === project.id)
    if (!execution || !task) return
    setSelectedAgentId(request.agentId)
    setSelectedTaskId(task.id)
    setDrawer(null)
    setReviewTarget({ projectId: project.id, taskId: task.id, agentId: request.agentId, executionId: execution.id })
  }
  const openRequest = (request: OperationalRequest, adjust?: boolean) => {
    if (request.kind === 'session' && request.target.type === 'session') {
      setTerminalSessionToSelect(request.target.sessionId)
      setDrawer(null)
      navigate('ade')
      return
    }
    if (request.kind === 'delivery_approval') { openReviewFor(request, adjust); return }
    if (request.kind === 'delivery_integration') { openIntegrationReviewFor(request); return }
    if (request.kind === 'ci_fix') { openCiReviewFor(request); return }
    setSelectedAgentId(request.agentId)
    if (request.taskId) setSelectedTaskId(request.taskId)
    if (request.kind === 'permission') {
      setPermissionFocus({ id: request.targetId })
      navigate('ade')
      return
    }
    if (request.kind === 'start_task') {
      const target = tasks.find((item) => item.id === request.taskId)
      if (target) void execute(() => startAssignedTask(target))
      return
    }
    if (request.kind === 'failure') {
      setDrawer(null)
      if (request.agentId === selectedAgentId && activeView === 'ade') { navigate('activity'); return }
      navigate('ade')
      requestAnimationFrame(() => document.getElementById('ade-request-title')?.focus())
      return
    }
    if (request.kind === 'plan') {
      setSelectedPlanId(request.targetId)
      setPlanEditorOpen(false)
      setDrawer('plan')
    }
    else if (request.needsYou.action === 'open_settings') session.openSettings()
    else navigate('activity')
  }
  const reviewApproval = reviewTarget ? approvals.find((item) => item.status === 'pending' && item.taskId === reviewTarget.taskId && item.executionId === reviewTarget.executionId) : undefined
  const reviewIntegrableExecution = useMemo(() => {
    if (!reviewTarget || !review?.execution) return undefined
    const exec = review.execution
    if (exec.pullRequest && exec.pullRequest.state !== 'closed') return undefined
    if (exec.isolation !== 'git_worktree' || !exec.commitSha || exec.integratedAt) return undefined
    if (review.taskStatus !== 'completed') return undefined
    const granted = approvals.some((item) => item.status === 'granted' && item.taskId === review.taskId && item.executionId === exec.id)
    return granted ? exec : undefined
  }, [reviewTarget, review, approvals])
  /** Entrega cujo destino pode ser conferido: esperando sua decisão ou já aprovada. Conferir é só leitura. */
  const checkableExecution = reviewIntegrableExecution ?? (reviewApproval && !isDemo && review?.execution?.id === reviewApproval.executionId && review.execution.isolation === 'git_worktree' && review.execution.commitSha
    && !review.execution.integratedAt && !tasks.find((item) => item.id === review.taskId)?.ciFix ? review.execution : undefined)
  useEffect(() => { setIntegrationError(undefined) }, [checkableExecution?.id])
  useEffect(() => {
    if (!checkableExecution) {
      setIntegrationPreview(undefined)
      setIntegrationLoading(false)
      return
    }
    if (demoMode === 'integracao') {
      setIntegrationPreview({
        executionId: checkableExecution.id,
        taskId: checkableExecution.taskId,
        taskTitle: review?.taskTitle ?? 'Entrega fictícia',
        sourceWorktreePath: checkableExecution.workspacePath ?? '/projetos/ipe-ficticio/entregas/demo',
        sourceCommitSha: checkableExecution.commitSha ?? 'c0ffee1c0ffee1c0ffee1c0ffee1c0ffee1c0ffe',
        sourceBaseSha: checkableExecution.isolationBaseSha,
        targetWorkspacePath: '/projetos/ipe-ficticio',
        targetBranch: 'main',
        targetHeadSha: 'ba5eba1ba5eba1ba5eba1ba5eba1ba5eba1ba5eb',
        targetDirty: false,
        targetDetached: false,
        summary: 'Entrega fictícia para mostrar o destino e o aviso de conflito.',
        alreadyIntegrated: false,
        canIntegrate: true
      })
      setIntegrationLoading(false)
      setIntegrationError('A integração encontrou conflitos na branch main. O destino foi restaurado ao estado anterior (ba5eba1b) e a pasta de trabalho de origem foi preservada.')
      return
    }
    if (!window.mirante?.commands.previewIntegration) {
      setIntegrationPreview(undefined)
      setIntegrationLoading(false)
      setIntegrationError('A prévia e a integração no Git requerem o app Electron.')
      return
    }
    let cancelled = false
    setIntegrationLoading(true)
    void window.mirante.commands.previewIntegration({ executionId: checkableExecution.id }).then((preview) => {
      if (cancelled) return
      setIntegrationPreview(preview)
      setIntegrationLoading(false)
    }).catch((error) => {
      if (cancelled) return
      setIntegrationPreview(undefined)
      setIntegrationLoading(false)
      setIntegrationError(errorText(error))
    })
    return () => { cancelled = true }
  }, [demoMode, review?.taskTitle, checkableExecution?.id, integrationTick])
  const [prChecking, setPrChecking] = useState(false)
  const [prPreview, setPrPreview] = useState<import('../../shared/bridge').PullRequestPreview>()
  const [opening, setOpening] = useState(false)
  const [prMessage, setPrMessage] = useState('')
  const reviewedId = review?.execution?.id
  const previewId = reviewApproval || reviewIntegrableExecution ? reviewedId : undefined
  const ciChecks = review?.execution?.pullRequest?.checks
  const hasPendingCiFix = Boolean(review?.execution && ciChecks?.state === 'failed' && tasks.some((item) =>
    item.ciFix?.executionId === review.execution!.id && item.ciFix.sha === ciChecks.sha && item.status !== 'failed'))
  const canRequestCiFix = Boolean(!isDemo && reviewedId && project && review?.execution?.pullRequest?.state === 'open' && ciChecks?.state === 'failed' &&
    !hasPendingCiFix && window.mirante?.commands.startCiFix)
  useEffect(() => {
    setPrPreview(undefined)
    setPrChecking(false)
    if (opening || !previewId || !window.mirante?.commands.previewPullRequest || review?.execution?.isolation !== 'git_worktree') return
    let cancelled = false
    setPrChecking(true)
    // Sem internet a resposta pode demorar muito: depois disso, integrar no computador volta a ficar disponível.
    const patience = setTimeout(() => setPrChecking(false), PR_CHECK_PATIENCE_MS)
    void window.mirante.commands.previewPullRequest({ executionId: previewId, projectId: project?.id })
      .then(value => { if (!cancelled) setPrPreview(value) })
      .catch(error => { if (!cancelled) setLaunchError(errorText(error)) })
      .finally(() => { if (!cancelled) { clearTimeout(patience); setPrChecking(false) } })
    return () => { cancelled = true; clearTimeout(patience) }
  }, [previewId, opening, project?.id, reviewApproval?.id, review?.execution?.commitSha])
  useEffect(() => { setPrMessage('') }, [reviewedId])
  const closeReview = () => {
    setReviewTarget(null)
    requestAnimationFrame(() => (reviewButtonRef.current ?? document.getElementById('ade-request-title') ?? document.getElementById('ade-session-title'))?.focus({ preventScroll: true }))
  }
  // Trocar projeto, tarefa ou agente invalida a revisão aberta; rascunhos e seleção ficam como estão.
  useEffect(() => {
    if (reviewTarget && (reviewTarget.projectId !== project?.id || reviewTarget.taskId !== selectedTaskId || reviewTarget.agentId !== selectedAgentId)) closeReview()
  })
  const usage = useMemo(() => usageRows(executions), [executions])
  const selectedOfficeAgent = officeScene.agents.find((agent) => agent.id === selectedAgentId)
  const lastDelegation = latestPulse(officeScene.pulses)
  const officeDelegation = useMemo(() => (lastDelegation ? { id: lastDelegation.id, agentId: lastDelegation.agentId } : undefined), [lastDelegation?.id, lastDelegation?.agentId])

  useEffect(() => {
    if (!tasks.length) return
    // Pedido sem tarefa não herda a tarefa mais recente enquanto a visita do G5 durar.
    if (visit && !visit.taskId && !selectedTaskId) return
    if (!tasks.some((item) => item.id === selectedTaskId)) setSelectedTaskId([...tasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0].id)
  }, [selectedTaskId, tasks, visit])
  // Abrir o app já mostra quem precisa de você; se o squad estiver ocioso, prioriza o Mirante.
  // Fica depois da escolha da tarefa mais recente: a tarefa do agente escolhido prevalece sobre ela.
  useEffect(() => {
    if (!adeRows.length || adeRows.some((row) => row.id === selectedAgentId)) return
    const squadIdle = operational.requests.length === 0 && operational.counters.running === 0 && operational.counters.reviewing === 0
    const miranteId = workAgents.find((item) => item.member.mirante)?.id
    const row = adeRows.find((item) => squadIdle && item.id === miranteId) ?? adeRows[0]
    setSelectedAgentId(row.id)
    const agentTaskId = taskForAgentSelection(row.id, row.needsYou?.taskId, tasks, executions)
    if (agentTaskId) setSelectedTaskId(agentTaskId)
  }, [adeRows, selectedAgentId, operational.requests.length, operational.counters.running, operational.counters.reviewing, workAgents, tasks, executions])

  useEffect(() => {
    applyAppPreferences(appPreferences)
    saveAppPreferences(appPreferences)
  }, [appPreferences])

  useEffect(() => {
    if (isDemo || !window.mirante?.commands.getNotificationPreferences) return
    void window.mirante.commands.getNotificationPreferences()
      .then((prefs) => setNotificationPreferences(prefs))
      .catch(() => undefined)
  }, [isDemo])

  useEffect(() => {
    if (isDemo || !window.mirante?.commands.getWorktreeSettings) return
    let mounted = true
    void window.mirante.commands.getWorktreeSettings()
      .then((info) => { if (mounted) setWorktreeSettings(info) })
      .catch(() => { if (mounted) setWorktreeSettings(null) })
    return () => { mounted = false }
  }, [isDemo, project?.id, project?.workspacePath, workspace])

  useEffect(() => {
    const syncView = () => setActiveView(viewFromHash())
    window.addEventListener('hashchange', syncView)
    return () => window.removeEventListener('hashchange', syncView)
  }, [])

  useEffect(() => {
    if (isDemo || !window.mirante) return
    void window.mirante.codex.providers().then((items) => { setRuntimeProviders(items); setCodexAvailability(items.find((item) => item.provider === 'codex-cli') ?? null) }).catch((error) => {
      const value = error instanceof Error ? error.message : String(error); setCodexAvailability({ available: false, error: value })
    })
    if (window.mirante.tools) {
      setCheckingTools(true)
      void window.mirante.tools.detect()
        .then((items) => { setToolDetections(items); setToolsError(null) })
        .catch((error) => { setToolDetections(null); setToolsError(toolsFailure(error)) })
        .finally(() => setCheckingTools(false))
    }
    if (window.mirante.commands.getApiKeyStatus) {
      void window.mirante.commands.getApiKeyStatus()
        .then(async (status) => {
          const configured = apiKeyIsReady(status)
          const persistedTested = Boolean(status.tested)
          setApiKeyConfigured(configured)
          setApiKeyTested(persistedTested)
          if (!configured || !window.mirante?.commands.testApiKey) { setApiKeyNotice(null); return }
          try {
            const result = await window.mirante.commands.testApiKey()
            const session = resolveApiKeySession({ configured, persistedTested, check: result })
            setApiKeyTested(session.tested)
            setApiKeyNotice(session.notice ?? null)
          } catch {
            const session = resolveApiKeySession({ configured, persistedTested, check: { available: false, error: 'Não foi possível alcançar o endereço da API.' } })
            setApiKeyTested(session.tested)
            setApiKeyNotice(session.notice ?? null)
          }
        })
        .catch(() => { setApiKeyConfigured(false); setApiKeyTested(false); setApiKeyNotice(null) })
    }
  }, [isDemo])

  // Resposta do Mirante chegando aos poucos; ao trocar de projeto, retoma a que estiver em andamento.
  const miranteStartedAt = useRef(0)
  useEffect(() => {
    setMiranteLive(null)
    if (isDemo || !window.mirante?.chat || !project?.id) return
    const projectId = project.id
    let alive = true
    void window.mirante.chat.current(projectId).then((current) => {
      if (alive && current) setMiranteLive((live) => live ?? { projectId, turnId: current.turnId, raw: current.text })
    }).catch(() => undefined)
    const off = window.mirante.chat.onEvent((event) => {
      if (event.projectId !== projectId) return
      if (event.kind === 'started') { miranteStartedAt.current = Date.now(); setMiranteAnnounce('') }
      if (event.kind === 'finished') setPendingAnnouncement({ status: event.status, since: miranteStartedAt.current || Date.now() })
      setMiranteLive((live) => applyMiranteChatEvent(live, event, projectId))
    })
    return () => { alive = false; off() }
  }, [isDemo, project?.id])
  useEffect(() => () => window.clearInterval(demoTimer.current), [])
  // Esc para a resposta em andamento (fora de janelas modais e do Escritório, onde Esc volta).
  useEffect(() => {
    if (!miranteLive) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || activeView === 'office' || document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      stopMirante()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => {
    if (isDemo || !window.mirante?.projects?.inspect) return
    let mounted = true
    void window.mirante.projects.inspect()
      .then((info) => { if (mounted) setProjectInspection(info) })
      .catch(() => { if (mounted) setProjectInspection(null) })
    return () => { mounted = false }
  }, [isDemo, project?.id, project?.workspacePath, workspace])

  const selectAgent = (agentId: string) => {
    const row = adeRows.find((item) => item.id === agentId)
    setSelectedAgentId(agentId)
    const agentTaskId = taskForAgentSelection(agentId, row?.needsYou?.taskId, tasks, executions)
    setSelectedTaskId(agentTaskId ?? '')
  }
  const focusSelectedAgent = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('.cz-agent.is-selected')?.focus())
  const openOffice = (moveFocus = true) => {
    if (activeView !== 'office') setReturnView(activeView)
    navigate('office')
    if (moveFocus) requestAnimationFrame(() => document.querySelector<HTMLElement>('.cz-pod.is-selected, .cz-mirante-pod.is-selected')?.focus())
  }
  // Pelas abas o foco fica na aba (padrão WAI-ARIA); agente, tarefa e sessão vivem no App e não mudam.
  const selectTab = (tab: AppTab) => { if (tab === 'office') openOffice(false); else navigate(tab) }
  const backFromOffice = () => { navigate(returnView); if (returnView === 'ade') focusSelectedAgent() }
  const openSessionFromOffice = (agentId: string) => { selectAgent(agentId); navigate('ade'); setSessionOpenRequest((request) => request + 1); focusSelectedAgent() }
  const startMiranteConversation = (miranteId?: string) => {
    const targetId = miranteId ?? workAgents.find((item) => item.member.mirante)?.id ?? agents.find((item) => item.role === 'maestro')?.id
    if (targetId) selectAgent(targetId)
    navigate('ade')
    requestAnimationFrame(() => document.getElementById('agent-message')?.focus())
  }
  useEffect(() => {
    if (activeView !== 'office') return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) backFromOffice() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const navigate = (view: AppView) => {
    setActiveView(view)
    window.history.replaceState(null, '', hashFor(view))
  }
  const continueReviewInTerminal = async () => {
    const execution = review?.execution
    if (!execution || !window.mirante || continueBusy) return
    setTerminalSessionToSelect(undefined)
    setContinueBusy(true)
    setContinueError(undefined)
    try {
      const result = await window.mirante.terminal.open({ executionId: execution.id })
      if ('error' in result) throw new Error(result.error)
      setSelectedAgentId(execution.agentId)
      setSelectedTaskId(execution.taskId)
      setTerminalSessionToSelect(result.sessionId)
      setDrawer(null)
      closeReview()
      navigate('ade')
    } catch (error) {
      setContinueError(error instanceof Error ? error.message : String(error))
    } finally { setContinueBusy(false) }
  }
  const openReviewFolder = async (editor: FolderEditorId) => {
    const executionId = review?.execution?.id
    if (!executionId || !project || !window.mirante || folderBusy) return
    setFolderBusy(true)
    setFolderError(undefined)
    try { await window.mirante.commands.openFolder({ projectId: project.id, executionId, editor }) }
    catch (error) { setFolderError(error instanceof Error ? error.message : String(error)) }
    finally { setFolderBusy(false) }
  }
  const requestItems = useMemo(() => requestQueue(adeRows), [adeRows])
  const requestItemsRef = useRef(requestItems)
  requestItemsRef.current = requestItems
  const currentVisit = visit && visit.projectId === project?.id ? visit : null
  /** F8 ou botão: seleciona agente e tarefa do próximo pedido e move o foco; só navega. */
  const goNextRequest = () => applyRequestStep(nextRequest(requestItems, !project, currentVisit ?? undefined))
  const applyRequestStep = (step: NextRequestStep) => {
    setRequestStatus(step.text)
    if (step.kind !== 'item' || !project) {
      pendingFocus.current = null
      return
    }
    pendingFocus.current = { key: step.item.key, order: step.order }
    const { agentId, needsYou } = step.item
    if (!currentVisit) visitOrigin.current = { view: activeView, agentId: selectedAgentId, taskId: selectedTaskId, focus: document.activeElement, centerScroll: document.querySelector('.cz-center-scroll')?.scrollTop ?? 0 }
    setVisit({ projectId: project.id, key: step.item.key, order: step.order, agentId, taskId: needsYou.taskId ?? '' })
    setSelectedAgentId(agentId)
    setSelectedTaskId(needsYou.taskId ?? '')
    if (!hasSession(activeView)) navigate('ade')
    if (needsYou.requestId) setPermissionFocus({ id: needsYou.requestId })
    setRequestFocus((current) => ({ target: focusTargetFor(needsYou, pendingPlan?.id), tick: (current?.tick ?? 0) + 1 }))
  }
  /** Esc durante a visita: volta à vista, agente, tarefa, rolagem e foco de origem que ainda existem. */
  const restoreOrigin = () => {
    const origin = visitOrigin.current
    setVisit(null)
    visitOrigin.current = null
    if (!origin) return
    navigate(origin.view)
    if (adeRows.some((row) => row.id === origin.agentId)) setSelectedAgentId(origin.agentId)
    if (!origin.taskId || tasks.some((item) => item.id === origin.taskId)) setSelectedTaskId(origin.taskId)
    setRequestStatus('Pedido mantido para depois')
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const center = document.querySelector('.cz-center-scroll')
      if (center) center.scrollTop = origin.centerScroll
      const fallback = origin.view === 'office' ? '.cz-pod.is-selected, .cz-mirante-pod.is-selected' : '.cz-agent.is-selected'
      const target = origin.focus instanceof HTMLElement && origin.focus.isConnected && origin.focus !== document.body ? origin.focus : document.querySelector<HTMLElement>(fallback) ?? document.getElementById('next-request')
      target?.focus()
    }))
  }
  useEffect(() => {
    if (!requestFocus) return
    const frame = requestAnimationFrame(() => {
      const plan = requestFocus.target === 'plan' ? document.getElementById('plan-proposal-title') : null
      const permissionId = requestItemsRef.current.find(item => item.key === pendingFocus.current?.key)?.needsYou.requestId
      const target = permissionId ? document.getElementById('permission-' + permissionId) : plan ?? document.getElementById('ade-request-title')
      const pending = pendingFocus.current
      const step = pending && revalidatePending(requestItemsRef.current, pending)
      if (step) { redirectPending(step); return }
      pendingFocus.current = null
      ;(target ?? document.getElementById('ade-session-title'))?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [requestFocus])
  /** O pedido sumiu entre a escolha e o foco: segue ao próximo válido ou anuncia vazio, sem foco órfão nem ação sobre o item antigo. */
  const redirectPending = (step: NextRequestStep) => {
    if (pendingFocus.current) announcedGone.current = pendingFocus.current.key
    if (step.kind === 'item') { applyRequestStep(step); return }
    pendingFocus.current = null
    setGoneNotice(`Pedido não está mais pendente. ${EMPTY_TEXT}.`)
    const active = document.activeElement
    if (!active || active === document.body || !active.isConnected) document.getElementById('next-request')?.focus()
  }
  // Entrou pedido novo ou trocou de projeto: o aviso antigo não vale mais.
  useEffect(() => {
    setRequestNotice((current) => current.scope && !requestNoticeSurvives(current.scope, project?.id, requestItems.map((item) => item.key)) ? { text: '' } : current)
  }, [requestItems, project?.id])
  // Fila mudou com foco ainda pendente: revalida já, antes do quadro do foco.
  useEffect(() => {
    const pending = pendingFocus.current
    const step = pending && revalidatePending(requestItems, pending)
    if (step) redirectPending(step)
  }, [requestItems])
  // Troca manual de projeto, agente, tarefa ou vista encerra o percurso; o próximo F8 recomeça.
  useEffect(() => {
    if (visit && (visit.projectId !== project?.id || visit.agentId !== selectedAgentId || visit.taskId !== selectedTaskId || !hasSession(activeView))) { setVisit(null); visitOrigin.current = null }
  })
  // Decisão confirmada no Event Log tira o pedido da fila: sem salto automático, sem roubar foco.
  useEffect(() => {
    if (!currentVisit || requestItems.some((item) => item.key === currentVisit.key) || announcedGone.current === currentVisit.key) return
    announcedGone.current = currentVisit.key
    setGoneNotice(requestItems.length ? `Pedido não está mais pendente. Restam ${requestItems.length}.` : `Pedido não está mais pendente. ${EMPTY_TEXT}.`)
    if (!document.activeElement || document.activeElement === document.body) requestAnimationFrame(() => document.getElementById('ade-session-title')?.focus())
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const context = { target: event.target instanceof Element ? event.target : null, modalOpen: Boolean(document.querySelector('[aria-modal="true"]')) }
      if (event.key === 'Escape' && currentVisit && hasSession(activeView) && !event.defaultPrevented && focusAllowsShortcut(context)) { event.preventDefault(); restoreOrigin(); return }
      if (!isNextRequestKey(event, appPreferences.nextRequestShortcut) || !shortcutViews.includes(activeView) || !focusAllowsShortcut(context)) return
      event.preventDefault()
      goNextRequest()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const visitPosition = currentVisit ? requestItems.findIndex((item) => item.key === currentVisit.key) : -1

  const execute = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setLaunchError(null)
    try { await action() } catch (error) { const raw = error instanceof Error ? error.message : String(error); setLaunchError(formatFailureReason(raw) ?? raw) } finally { setBusy(false) }
  }
  const chooseWorkspace = () => execute(async () => {
    const path = await window.mirante?.workspace.choose()
    if (path) setWorkspace(path)
  })
  const setAgentRuntime = (input: { agentId: string; provider: import('../../shared/domain').ProviderId; model?: string }) => void execute(async () => {
    if (!window.mirante) throw new Error('A seleção de runtime requer o app Electron.')
    await window.mirante.commands.setAgentRuntime(input)
  })
  const saveAgentSettings = (input: ConfigureAgentInput) => void execute(async () => {
    if (!window.mirante) throw new Error('Configurar agente requer o app Electron.')
    await window.mirante.commands.configureAgent(input)
  })
  const createAgentFromForm = (form: AgentCreateSubmit) => void execute(async () => {
    const seat = agentCreator?.seat
    const input: CreateAgentInput = { ...form, autoReviewRoute: true, ...(seat !== undefined ? { seat } : {}) }
    if (isDemo) {
      // Demonstração: o agente vive só nesta janela, como o resto dos dados fictícios.
      const id = `demo-agent-new-${Date.now()}`
      const occurredAt = new Date().toISOString()
      const projectId = project?.id ?? 'demo-ipe'
      hydrate([...events, { id: `demo-created-${id}`, type: 'agent.created', projectId, actorId: 'human', correlationId: `agent:${id}`, occurredAt, payload: { agent: { id, projectId, name: input.name, role: input.role, runtime: input.provider, status: 'idle', mission: input.mission, animal: input.animal, ...(seat !== undefined ? { seat } : {}), ...(input.model ? { model: input.model } : {}) } } }])
    } else {
      if (!window.mirante) throw new Error('Criar agentes requer o app desktop.')
      await window.mirante.commands.createAgent(input)
    }
    setAgentCreator(null)
  })
  const setReviewRoute = (developerId: string, reviewerId: string) => void execute(async () => {
    if (!window.mirante) throw new Error('Alterar rota de revisão requer o app Electron.')
    await window.mirante.commands.createConnection({ sourceId: developerId, targetId: reviewerId, kind: 'reviews' })
  })
  const refreshApiKeyStatus = () => {
    if (isDemo || !window.mirante?.commands.getApiKeyStatus) return
    void window.mirante.commands.getApiKeyStatus()
      .then(async (status) => {
        const configured = apiKeyIsReady(status)
        const persistedTested = Boolean(status.tested)
        setApiKeyConfigured(configured)
        setApiKeyTested(persistedTested)
        if (!configured || !window.mirante?.commands.testApiKey) { setApiKeyNotice(null); return }
        try {
          const result = await window.mirante.commands.testApiKey()
          const session = resolveApiKeySession({ configured, persistedTested, check: result })
          setApiKeyTested(session.tested)
          setApiKeyNotice(session.notice ?? null)
        } catch {
          const session = resolveApiKeySession({ configured, persistedTested, check: { available: false, error: 'Não foi possível alcançar o endereço da API.' } })
          setApiKeyTested(session.tested)
          setApiKeyNotice(session.notice ?? null)
        }
      })
      .catch(() => { setApiKeyConfigured(false); setApiKeyTested(false); setApiKeyNotice(null) })
  }
  const recheckTools = () => {
    if (isDemo || !window.mirante?.tools) return
    setCheckingTools(true)
    void window.mirante.tools.recheck()
      .then((items) => { setToolDetections(items); setToolsError(null) })
      .catch((error) => setToolsError(toolsFailure(error)))
      .finally(() => setCheckingTools(false))
    void window.mirante.codex.providers()
      .then((items) => { setRuntimeProviders(items); setCodexAvailability(items.find((item) => item.provider === 'codex-cli') ?? null) })
      .catch(() => undefined)
    refreshApiKeyStatus()
  }
  const declarePersonalProfile = (provider: ToolProvider) => void execute(async () => {
    if (!window.mirante) throw new Error('Declarar perfil requer o app Electron.')
    await window.mirante.commands.selectRuntimePersonalProfile(provider)
  })
  const saveVerificationCommand = (command: string) => void execute(async () => {
    if (!window.mirante) throw new Error('Salvar comando de verificação requer o app Electron.')
    await window.mirante.commands.setVerificationCommand(command)
  })
  const saveWorktreeIncludeSettings = (entries: string[]) => void execute(async () => {
    if (isDemo || !window.mirante?.commands.saveWorktreeInclude) {
      setWorktreeSettings((current) => current ? { ...current, includeEntries: entries } : { worktreeRoot: '~/mirante/tarefas', hasGit: true, includeEntries: entries, removableCount: 0 })
      return
    }
    const saved = await window.mirante.commands.saveWorktreeInclude(entries)
    setWorktreeSettings((current) => current ? { ...current, includeEntries: saved } : current)
  })
  const updateAppPreferences = (patch: Partial<AppPreferences>) => setAppPreferences((current) => ({ ...current, ...patch }))
  const resetAppPreferences = () => setAppPreferences(resetPreferences)
  const importProjectProfile = (imported: ProjectConfigProfile, confirmation: ProfileImportConfirmation) => void execute(async () => {
    if (isDemo || !window.mirante) {
      const { worktreeInclude } = confirmedProfile(imported, confirmation)
      if (worktreeInclude) {
        setWorktreeSettings((current) => current ? { ...current, includeEntries: worktreeInclude } : { worktreeRoot: '~/mirante/tarefas', hasGit: true, includeEntries: worktreeInclude, removableCount: 0 })
      }
      return
    }
    const saved = await applyProjectProfile(window.mirante.commands, imported, confirmation, workspacePath)
    if (saved) setWorktreeSettings((current) => current ? { ...current, includeEntries: saved } : current)
  })
  const updateNotificationPreferences = (patch: Partial<NotificationPreferences>) => {
    setNotificationPreferences((current) => ({ ...current, ...patch }))
    if (isDemo || !window.mirante?.commands.setNotificationPreferences) return
    void execute(async () => {
      const saved = await window.mirante!.commands.setNotificationPreferences(patch)
      setNotificationPreferences(saved)
    })
  }
  const applyRolePreset = (changes: Array<{ agentId: string; provider: ToolProvider; model: undefined }>) => void execute(async () => {
    if (!window.mirante) throw new Error('A troca de ferramenta requer o app Electron.')
    const busyAgents = agentsWithActiveRun(changes.map((change) => change.agentId), agents, executions)
    if (busyAgents.length) throw new Error(`Nenhuma troca foi feita: ${busyAgents.join(', ')} ${busyAgents.length > 1 ? 'têm' : 'tem'} execução ativa. Aguarde o término e tente de novo.`)
    for (const change of changes) await window.mirante.commands.setAgentRuntime(change)
  })
  const createTask = () => execute(async () => {
    if (!window.mirante) throw new Error('A criação da tarefa requer o app Electron.')
    const acceptanceCriteria = taskCriteria.split('\n').map((item) => item.trim()).filter(Boolean)
    const result = await window.mirante.commands.createTask({ title: taskTitle, objective: taskObjective, scope: taskScope || undefined, acceptanceCriteria, assigneeId: taskAssigneeId || undefined, dependencyIds: taskDependencyIds })
    setSelectedTaskId(result.taskId)
    setTaskTitle(''); setTaskObjective(''); setTaskScope(''); setTaskCriteria(''); setTaskDependencyIds([]); setShowTaskForm(false)
  })
  const openProjectForm = () => {
    setProjectNameDraft(project?.name ?? '')
    setProjectGoalDraft(project?.goal ?? '')
    setShowProjectForm(true)
  }
  const configureProject = () => execute(async () => {
    if (!window.mirante) throw new Error('A configuração requer o app Electron.')
    await window.mirante.commands.configureProject({ name: projectNameDraft, goal: projectGoalDraft })
    setShowProjectForm(false)
  })
  const saveProjectSettings = (input: ConfigureProjectInput) => void execute(async () => {
    if (!window.mirante) throw new Error('A configuração do projeto requer o app Electron.')
    await window.mirante.commands.configureProject(input)
  })
  const chooseReviewPreference = (reviewPreference: 'always' | 'as-needed') => void execute(async () => {
    if (isDemo || !window.mirante) {
      setDemoReviewPreference(reviewPreference)
      return
    }
    if (!project) throw new Error('Abra um projeto antes de escolher como revisar as entregas.')
    await window.mirante.commands.configureProject(reviewPreferenceUpdate(project, reviewPreference))
  })
  const assignedProviderForTask = (target: Task) => agents.find((agent) => agent.id === target.assigneeId)?.runtime
  const startAssignedTask = (target: Task) => runWithCodex(target, assignedProviderForTask(target))
  const startDev = () => task && execute(() => { setResumeRefusal(null); return startAssignedTask(task) })
  const retryUsageLimit = async (provider: ProviderId) => {
    if (!window.mirante) return
    setUsageLimitBusy(provider)
    setUsageLimitError(null)
    try {
      await window.mirante.commands.retryAfterLimit({ provider, projectId: project?.id })
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      setUsageLimitError({ provider, message: formatFailureReason(raw) ?? 'Não foi possível tentar agora. Tente de novo.' })
    } finally {
      setUsageLimitBusy(null)
    }
  }
  const startCommandCenterDev = () => {
    const target = (task?.status === 'queued' || task?.status === 'failed' ? task : undefined) ?? readyTasks[0]
    if (!target) return
    if (target.id !== selectedTaskId) setSelectedTaskId(target.id)
    void execute(() => startAssignedTask(target))
  }
  const resumeTask = () => task && execute(async () => {
    if (!window.mirante) throw new Error('A retomada requer o app Electron.')
    setResumeRefusal(null)
    try {
      await window.mirante.codex.resume(task.id)
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      setResumeRefusal({ taskId: task.id, executionId: recovery?.execution?.id, reason: formatFailureReason(raw) ?? raw })
      throw error
    }
  })
  const startReadyBatch = (batch = readyTasks) => execute(async () => {
    if (batch.some((item) => !providerCanImplement(assignedProviderForTask(item) ?? ''))) throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)
    if (!window.mirante) throw new Error('Começar várias tarefas de uma vez requer o app Electron.')
    const results = await window.mirante.codex.startBatch(batch.map((item) => ({ taskId: item.id, prompt: buildTaskPrompt(item) })))
    // Falha parcial continua visível como erro; as execuções que iniciaram seguem rodando.
    const failed = results.filter((item) => !item.ok).map((item) => `${tasks.find((task) => task.id === item.taskId)?.title ?? item.taskId}: ${item.ok ? '' : item.reason}`)
    if (failed.length) throw new Error(`Não iniciou: ${failed.join(' · ')}`)
  })
  const proposePlanFor = (goal: string) => execute(async () => {
    if (!window.mirante) throw new Error('O Mirante requer o app Electron.')
    await window.mirante.codex.proposePlan(goal)
  })
  const decidePlan = (approved: boolean, reason?: string) => pendingPlan && execute(async () => {
    if (!window.mirante) throw new Error('A decisão do plano requer o app Electron.')
    const planId = pendingPlan.id
    await window.mirante.commands.decidePlan({ planId, approved, reason: approved ? undefined : reason?.trim() })
    // Fecha após decidir: senão o próximo plano pendente apareceria sob o mesmo botão.
    setDrawer(null); setSelectedPlanId(null)
    if (!approved) return
    // O time e as tarefas já existem: se o início falhar, ficam na fila com o motivo.
    const { started, waiting } = await window.mirante.codex.startPlan(planId)
    const detail = waiting.map((item) => `${item.title}: ${item.reason}`).join(' · ')
    if (!started.length && waiting.length) throw new Error(`O time está pronto, mas o trabalho não começou. ${detail}`)
    if (waiting.length) setQuickNotice({ text: `Na fila: ${detail}`, taskId: waiting[0].taskId, while: ['draft', 'queued'] })
  })
  const editPlan = (draft: PlanProposal) => execute(async () => {
    if (!window.mirante) throw new Error('A edição do plano requer o app Electron.')
    await window.mirante.commands.editPlan({
      planId: draft.id, goal: draft.goal, summary: draft.summary,
      specialists: draft.specialists, tasks: draft.tasks
    })
    setPlanEditorOpen(false)
  })
  const openPolicy = () => {
    if (policy) { setPolicyDraft(policy.rules); setAutonomyDraft(autonomyModeForPolicy(policy)); if (policy.limits) setLimitsDraft(policy.limits) }
    setShowPolicy((value) => !value)
  }
  const savePolicy = () => execute(async () => {
    if (!window.mirante) throw new Error('A governança requer o app Electron.')
    await window.mirante.commands.configurePolicy(policyDraft, limitsDraft)
    setShowPolicy(false)
  })
  const savePolicySettings = (rules: Record<PolicyAction, PolicyEffect>, limits: ResourceLimits) => void execute(async () => {
    if (!window.mirante) throw new Error('A governança requer o app Electron.')
    await window.mirante.commands.configurePolicy(rules, limits)
    setPolicyDraft(rules)
    setLimitsDraft(limits)
  })
  const exportAudit = () => execute(async () => {
    if (!window.mirante) throw new Error('A exportação requer o app Electron.')
    const result = await window.mirante.commands.exportAudit()
    if (!result.cancelled) setExportStatus(`${result.eventCount ?? 0} eventos exportados para ${result.path}`)
  })
  const consultSquad = () => task && execute(async () => {
    if (!window.mirante) throw new Error('A consulta ao time requer o app Electron.')
    await window.mirante.codex.consult(task.id, consultantIds)
  })
  const toggleConsultant = (agentId: string) => setConsultantIds((current) => current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId])
  const toggleTaskDependency = (dependencyId: string) => setTaskDependencyIds((current) => current.includes(dependencyId) ? current.filter((id) => id !== dependencyId) : [...current, dependencyId])
  const shareContext = () => task && contextDraft.trim() && execute(async () => {
    if (!window.mirante) throw new Error('O contexto compartilhado requer o app Electron.')
    await window.mirante.commands.shareContext({ taskId: task.id, content: contextDraft.trim(), audienceIds: consultantIds })
    setContextDraft('')
  })
  const compactMemory = () => task && execute(async () => {
    if (!window.mirante) throw new Error('A memória persistida requer o app Electron.')
    await window.mirante.commands.compactMemory(task.id)
  })
  // A resposta de um envio pode chegar depois de mudar de agente ou tarefa.
  const draftKey = JSON.stringify([project?.id, selectedAgentId, selectedAgent?.runtime, task?.id])
  const messageDraft = drafts[draftKey] ?? ''
  const setMessageDraft = (value: string) => setDrafts(current => ({ ...current, [draftKey]: value }))
  const sendMessage = () => {
    const body = messageDraft.trim()
    const requestedAutonomy = selectedAgent?.role === 'maestro' ? autonomyModeFromMessage(body) : undefined
    if (!body || !selectedAgent || (!task && !requestedAutonomy)) return undefined
    return execute(async () => {
      if (!window.mirante) throw new Error('A inbox requer o app Electron.')
      if (requestedAutonomy) {
        await window.mirante.commands.configurePolicy(autonomyRules(requestedAutonomy))
        setAutonomyDraft(requestedAutonomy)
        setPolicyDraft((current) => ({ ...current, ...autonomyRules(requestedAutonomy) }))
      }
      if (task && selectedAgent.role !== 'maestro') {
        const result = await window.mirante.commands.issueAgentInstruction({ taskId: task.id, agentId: selectedAgent.id, body })
        setInstructionNotice({ agentName: selectedAgent.name, impacts: result.impacts })
      } else if (task) {
        await window.mirante.commands.sendMessage({ taskId: task.id, to: selectedAgent.id, body, act: messageAct })
      }
      setDrafts(current => current[draftKey] === messageDraft ? { ...current, [draftKey]: '' } : current)
    })
  }
  const cancelRun = () => activeExecutions.length && execute(async () => {
    if (!window.mirante) throw new Error('A execução requer o app Electron.')
    await Promise.all(activeExecutions.map((execution) => window.mirante!.codex.cancel(execution.id)))
  })
  const decideApprovalFor = (approvalId: string, approved: boolean, reason?: string) => execute(async () => {
    if (!window.mirante) throw new Error('A aprovação requer o app Electron.')
    await window.mirante.commands.decideApproval({
      approvalId,
      approved,
      reason: approved ? undefined : reason
    })
  })
  /** Pedir ajustes já é a decisão de refazer: a tarefa recomeça sem um segundo clique. */
  const requestChanges = (approvalId: string, target: Task | undefined, reason?: string) => execute(async () => {
    if (!window.mirante) throw new Error('A aprovação requer o app Electron.')
    await window.mirante.commands.decideApproval({ approvalId, approved: false, reason })
    if (!target || isDemo) return
    closeReview()
    await startAssignedTask(target)
  })
  const integrateNow = async (executionId: string, input: ConfirmedIntegration) => {
    if (!window.mirante) throw new Error('A integração requer o app Electron.')
    setIntegrationError(undefined)
    try {
      await window.mirante.commands.integrateExecution({ executionId, ...input })
    } catch (error) {
      setIntegrationError(errorText(error))
      setIntegrationTick((tick) => tick + 1)
      throw error
    }
  }
  const integrateExecutionFor = (executionId: string, input: ConfirmedIntegration) => execute(() => integrateNow(executionId, input))
  /** Um clique, dois registros: a aprovação vale mesmo se a integração parar. */
  const approveAndIntegrate = (approvalId: string, executionId: string, input: ConfirmedIntegration) => execute(async () => {
    if (!window.mirante) throw new Error('A aprovação requer o app Electron.')
    await window.mirante.commands.decideApproval({ approvalId, approved: true })
    await integrateNow(executionId, input)
  })

  const nextStartRequest = operational.requests.find((item) => item.kind === 'start_task')
  const nextStartTask = nextStartRequest && tasks.find((item) => item.id === nextStartRequest.taskId)
  const nextStep = nextStartTask
    ? { label: 'Começar próxima tarefa', detail: `A próxima é “${nextStartTask.title}”.`, busy, onNext: () => { closeReview(); void execute(() => startAssignedTask(nextStartTask)) } }
    : { label: 'Fazer outro pedido', busy, onNext: () => { closeReview(); startMiranteConversation() } }
  const failureInfo = (request: OperationalRequest) => {
    const executionId = request.target.type === 'execution' ? request.target.executionId : undefined
    const target = tasks.find((item) => item.id === request.taskId)
    return {
      technical: executions.find((item) => item.id === executionId)?.error ?? request.detail,
      busy,
      ...(target?.status === 'failed' && !isDemo ? { retry: () => void execute(() => startAssignedTask(target)) } : {})
    }
  }

  const projectName = project?.name ?? 'Mirante Sabiá'
  const projectGoal = project?.goal ?? 'Projeto local · aguardando missão'
  const taskStatus = task ? taskStatusLabel(task.status, operational.awaitingIntegrationTaskIds.includes(task.id)) : 'sincronizando'
  const statusText = !task ? 'Sincronizando eventos' : task.status === 'queued' ? 'Pronto para executar' : task.status === 'in_progress' ? `Dev ${stageInSentence('doing')}` : task.status === 'in_review' ? (reviewExecution?.status === 'succeeded' ? 'Revisão concluída' : `Revisor ${stageInSentence('review')}`) : task.status === 'awaiting_human' ? 'Sua aprovação é necessária' : task.status === 'completed' ? 'Entrega aprovada' : 'Execução encerrada — tente novamente'
  const workspacePath = workspace ?? project?.workspacePath
  const setupAction = nextOperatorAction({
    hasBridge: Boolean(window.mirante),
    demoMode: isDemo,
    codexAvailable: isDemo ? true : (codexAvailability?.available),
    claudeAvailable: isDemo ? true : runtimeProviders.find((item) => item.provider === 'claude-code')?.available,
    cursorAvailable: isDemo ? true : runtimeProviders.find((item) => item.provider === 'cursor-agent')?.available,
    usedProviders: agents.filter((agent) => agent.runtime !== 'human' && agent.runtime !== 'unsupported').map((agent) => agent.runtime as import('../../shared/domain').ProviderId),
    workspaceReady: Boolean(workspacePath),
    taskCount: tasks.length,
    focusedTaskStatus: task?.status,
    awaitingStartCount: operational.requests.filter((item) => item.kind === 'start_task').length
  })
  const baseRecovery = task ? getRecoverySummary(task, executions, evidence, Boolean(workspacePath), events) : undefined
  const activeResumeRefusal = task && baseRecovery && resumeRefusal?.taskId === task.id && resumeRefusal.executionId === baseRecovery.execution?.id
    ? resumeRefusal.reason
    : undefined
  const recovery = task ? getRecoverySummary(task, executions, evidence, Boolean(workspacePath), events, activeResumeRefusal) : undefined
  const taskForm = showTaskForm && <section className="task-create panel" aria-label="Nova missão">
    <div className="panel-title"><span>Nova missão</span><small>hot desk criada quando a execução começar</small></div>
    <div className="task-form-grid">
      <label>Título<input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Ex.: Criar página de login" /></label>
      <label>Objetivo<textarea value={taskObjective} onChange={(event) => setTaskObjective(event.target.value)} rows={2} placeholder="Descreva o resultado esperado" /></label>
      <label>Responsável<select value={taskAssigneeId} onChange={(event) => setTaskAssigneeId(event.target.value)}><option value="">Mirante delega via Canvas</option>{developers.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>
      <label>Escopo opcional<input value={taskScope} onChange={(event) => setTaskScope(event.target.value)} placeholder="Pastas, arquivos ou limites" /></label>
      <label className="wide-field">Critérios de aceite<textarea value={taskCriteria} onChange={(event) => setTaskCriteria(event.target.value)} rows={3} placeholder={'Um critério por linha\nBuild passa\nFluxo principal testado'} /></label>
      {tasks.length > 0 && <fieldset className="dependency-picker wide-field"><legend>Depende de</legend><p>A missão ficará bloqueada até todas as selecionadas serem aprovadas.</p><div>{tasks.map((candidate) => <label key={candidate.id} className={taskDependencyIds.includes(candidate.id) ? 'selected' : ''}><input type="checkbox" checked={taskDependencyIds.includes(candidate.id)} onChange={() => toggleTaskDependency(candidate.id)} /><span>{candidate.title}</span><small>{taskStatusText[candidate.status]}</small></label>)}</div></fieldset>}
      <div className="task-form-actions"><button onClick={() => setShowTaskForm(false)}>Cancelar</button><button className="is-primary" disabled={busy || !taskTitle.trim() || !taskObjective.trim() || !taskCriteria.trim()} onClick={() => void createTask()}>Criar missão</button></div>
    </div>
  </section>

  const stampNow = () => {
    if (!isDemo) return new Date().toISOString()
    demoClock.current ??= createStampClock(operationalNow)
    return demoClock.current()
  }
  /** Demonstração: resposta roteirizada e fictícia, escrita aos poucos, sem gravar nada. */
  const runDemoReply = (body: string) => {
    const projectId = project?.id ?? 'demo'
    const turnId = `demo-turn-${Date.now()}`
    const reply = demoMiranteReply(body, { agentCount: agents.filter((agent) => agent.role === 'developer' || agent.role === 'reviewer').length })
    const chunks = demoChunks(reply.text)
    setMiranteLive({ projectId, turnId, raw: '' })
    let index = 0
    const finish = (status: 'succeeded' | 'stopped', written: string) => {
      window.clearInterval(demoTimer.current)
      demoTimer.current = undefined
      const message: MiranteChatMessage & { to: string } = status === 'succeeded'
        ? { id: `local-${turnId}`, from: 'maestro', to: 'human', body: reply.text, occurredAt: stampNow(), ...(reply.actions.length ? { actions: reply.actions } : {}) }
        : { id: `local-${turnId}`, from: 'maestro', to: 'human', body: written, occurredAt: stampNow(), outcome: 'stopped', failureReason: 'Você interrompeu a resposta.' }
      setLocalTurns((turns) => [...turns, message])
      setMiranteLive(null)
      setMiranteAnnounce(miranteAnnouncement(status, message))
    }
    demoStop.current = () => finish('stopped', chunks.slice(0, index).join('').trim())
    window.clearInterval(demoTimer.current)
    demoTimer.current = window.setInterval(() => {
      if (index >= chunks.length) { finish('succeeded', reply.text); return }
      const chunk = chunks[index++]
      setMiranteLive((live) => live && live.turnId === turnId ? { ...live, raw: live.raw + chunk } : live)
    }, 60)
  }
  const submitMirante = (text: string, clear: () => void) => {
    setQuickNotice(null)
    if (quick && hasDeveloper && !isDemo) {
      void execute(async () => {
        setQuickNotice(await sendQuick(() => window.mirante!.commands.startQuickTask({ body: text, projectId: project?.id }), () => {
          clear()
          setQuick(false)
        }))
      })
      return
    }
    sendToMirante(text)
    clear()
  }
  const miranteSent = useRef<{ projectId: string; at: number } | undefined>(undefined)
  const sendToMirante = (text: string) => {
    const body = text.trim()
    if (!body || miranteLive) return
    if (isDemo || !window.mirante?.chat) {
      const human = { id: `local-human-${Date.now()}`, from: 'human', to: 'maestro', body, occurredAt: stampNow() }
      if (isDemo) {
        setLocalTurns((turns) => [...turns, human])
        runDemoReply(body)
        return
      }
      // Versão web sem ponte: diz com honestidade que a conversa precisa do app desktop.
      const reply = { id: `local-reply-${Date.now()}`, from: 'maestro', to: 'human', body: NO_BRIDGE_REPLY, occurredAt: stampNow() }
      setLocalTurns((turns) => [...turns, human, reply])
      setMiranteAnnounce(miranteAnnouncement('succeeded', reply))
      return
    }
    miranteSent.current = project ? { projectId: project.id, at: Date.now() } : undefined
    void execute(async () => { await window.mirante!.chat.send({ body }) })
  }
  const stopMirante = () => {
    if (!miranteLive) return
    if (isDemo || !window.mirante?.chat) { demoStop.current?.(); return }
    void window.mirante.chat.stop().catch(() => undefined)
  }
  const retryMirante = () => {
    if (miranteLive) return
    if (isDemo || !window.mirante?.chat) {
      const lastHuman = [...localTurns].reverse().find((turn) => turn.from === 'human')
      if (isDemo && lastHuman) runDemoReply(lastHuman.body)
      return
    }
    void execute(async () => { await window.mirante!.chat.retry() })
  }
  const miranteAgentId = agents.find((agent) => agent.role === 'maestro')?.id ?? 'maestro'
  /** Botões de ação do Mirante: só a pessoa aciona; nada acontece sem o clique. */
  const runMiranteAction = (action: MiranteAction) => {
    switch (action.type) {
      case 'open_office': openOffice(); return
      case 'open_settings': navigate('settings'); return
      case 'create_agent': setAgentCreator(action.suggestion ? { suggestionId: action.suggestion } : {}); return
      case 'quick_task':
        if (isDemo || !window.mirante) return
        void execute(async () => { setQuickNotice(await sendQuick(() => window.mirante!.commands.startQuickTask({ body: action.goal, projectId: project?.id }), () => undefined)) })
        return
      case 'propose_plan':
        if (isDemo || !window.mirante) { openDrawer('mirante'); return }
        if (!workspacePath) { setLaunchError('Abra a pasta de um projeto para o Mirante propor um plano.'); return }
        void proposePlanFor(action.goal).then(() => openDrawer('mirante'))
        return
      case 'switch_tool':
        if (isDemo || !window.mirante) return
        void execute(async () => {
          await window.mirante!.commands.setAgentRuntime({ agentId: miranteAgentId, provider: action.provider })
          setMiranteAnnounce(`O Mirante passa a conversar pelo ${action.provider === 'claude-code' ? 'Claude Code' : action.provider === 'cursor-agent' ? 'Cursor' : 'Codex'}. Toque em Tentar de novo para repetir a mensagem.`)
        })
    }
  }
  const desktop = typeof window !== 'undefined' && Boolean(window.mirante)
  const welcomeModel = isFirstUsePreview
    ? buildWelcome({
        detections: [
          tour.tool
            ? { provider: 'claude-code', state: 'ready', version: 'simulada', checkedAt: DEMO_NOW, nextAction: 'Nada a fazer: pronto para usar.' }
            : { provider: 'claude-code', state: 'missing', checkedAt: DEMO_NOW, nextAction: 'Instale o Claude Code para continuar.' },
          { provider: 'codex-cli', state: 'signed_out', checkedAt: DEMO_NOW, nextAction: 'Entre na sua conta para continuar.' },
          isCursorOnlyPreview
            ? { provider: 'cursor-agent', state: 'ready', version: 'simulada', checkedAt: DEMO_NOW, nextAction: 'Nada a fazer: pronto para usar.' }
            : { provider: 'cursor-agent', state: 'missing', checkedAt: DEMO_NOW, nextAction: 'Instale o Cursor CLI para continuar.' }
        ],
        checking: false,
        hasProject: false,
        desktop: true
      }, texts)
    : isDemo ? demoWelcome(texts) : buildWelcome({ detections: toolDetections, checking: checkingTools, hasProject: Boolean(workspacePath), desktop, apiKeyConfigured: apiKeyReady }, texts)
  // Sem ponte (versão web) não há log para carregar; no desktop, espera o primeiro carregamento do Event Log.
  const welcomeDataReady = !desktop || events.length > 0 || Boolean(projectError)
  useEffect(() => {
    if (isDemo || welcomeStage !== null || !welcomeDataReady) return
    const hasExistingWork = projects.some((item) => Boolean(item.workspacePath)) || tasks.length > 0 || messages.some((message) => message.from === 'human')
    const stage = resolveWelcomeStage({ ...readWelcomeStorage(), hasExistingWork })
    setWelcomeStage(stage)
    writeWelcomeStage(stage)
  }, [isDemo, welcomeStage, welcomeDataReady, projects, tasks.length, messages])
  const chooseProjectFolder = () => void execute(async () => {
    if (!window.mirante) throw new Error('Escolher a pasta do projeto requer o app desktop.')
    setWelcomeProjectIssue(null)
    try {
      const next = await window.mirante.projects.choose()
      // O Main já trocou de projeto; remontar carrega o histórico dele e descarta formulários do anterior.
      if (next && next.id !== project?.id) window.location.reload()
    } catch (error) {
      if (isGitMissingError(error)) {
        setWelcomeProjectIssue('git_missing')
        return
      }
      if (isNonGitProjectError(error)) {
        setWelcomeProjectIssue('not_git')
        return
      }
      throw error
    }
  })
  const deleteHistory = async (projectId: string | undefined) => {
    const result = await window.mirante!.privacy.deleteHistory(projectId)
    if (!result.ok || !projectId) return result
    setLocalTurns([])
    // Já apagou: se só a releitura falhar, a tela não pode dizer que o histórico continua inteiro.
    try { hydrate(await window.mirante!.events.list(projectId)) } catch (error) { setLaunchError(errorText(error)) }
    return result
  }
  const recheckProject = () => void execute(async () => {
    if (!window.mirante) throw new Error('Conferir o projeto requer o app desktop.')
    const { active } = await window.mirante.projects.list()
    hydrate(await window.mirante.events.list(active.id))
    setProjectInspection(await window.mirante.projects.inspect())
  })
  const runInTerminal = desktop && workspacePath ? (command: string) => setTerminalPrefill((current) => ({ id: (current?.id ?? 0) + 1, text: command })) : undefined
  const gitMissing = !isDemo && (welcomeProjectIssue === 'git_missing' || Boolean(projectInspection?.gitMissing))
  const projectIssue = gitMissing ? 'git_missing' as const : welcomeProjectIssue ?? undefined
  const gitFound = (inspection: ProjectInspection) => { setWelcomeProjectIssue(null); setProjectInspection(inspection) }
  const welcomeProps = { model: welcomeModel, checking: checkingTools, projectIssue, onGitFound: gitFound, onRecheck: isFirstUsePreview ? () => undefined : recheckTools, onChooseProject: isFirstUsePreview ? () => undefined : chooseProjectFolder, onRecheckProject: isFirstUsePreview ? () => undefined : welcomeProjectIssue ? chooseProjectFolder : recheckProject, onRunInTerminal: isFirstUsePreview ? undefined : runInTerminal, demoHref: '?demo=ipe' }
  const miranteLog = [...messages.filter((message) => (message.from === 'human' && message.to === 'maestro') || (message.from === 'maestro' && message.to === 'human')), ...localTurns].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  const lastMiranteReply = [...miranteLog].reverse().find((message) => message.from === 'maestro')
  // Anuncia uma vez, quando a resposta final chega pelo Event Log (nunca enquanto é escrita).
  useEffect(() => {
    const pending = pendingAnnouncement
    if (!pending) return
    const arrived = lastMiranteReply && Date.parse(lastMiranteReply.occurredAt) >= pending.since - 1_000
    const announce = () => { setPendingAnnouncement(null); setMiranteAnnounce(miranteAnnouncement(pending.status, arrived ? lastMiranteReply : undefined)) }
    if (arrived) { announce(); return }
    // A mensagem final deveria chegar logo; se não chegar, ainda avisa que terminou.
    const timer = window.setTimeout(announce, 3_000)
    return () => window.clearTimeout(timer)
  }, [lastMiranteReply?.id, pendingAnnouncement])
  const miranteControls = { onAction: runMiranteAction, onRetry: retryMirante, onStop: stopMirante, retryableId: retryableMessageId(miranteLog), latestId: miranteLog.at(-1)?.id }
  const declaredToolProfiles = declaredToolProfilesForProject(project)
  const workers = agents.filter((agent) => (agent.role === 'developer' || agent.role === 'reviewer') && (!project || agent.projectId === project.id))
  const hasDeveloper = workers.some((agent) => agent.role === 'developer')
  const hasReviewer = workers.some((agent) => agent.role === 'reviewer')
  const unprepared = !isDemo && Boolean(project) && needsPreparation({ hasFolder: Boolean(workspacePath), hasDeveloper, hasReviewer, miranteProvider: agents.find((agent) => agent.role === 'maestro' && (!project || agent.projectId === project.id))?.runtime, profiles: declaredToolProfiles })
  const prepareDefaults = { detections: toolDetections, suggestedCommand: projectInspection?.suggestedVerificationCommand, savedCommand: project?.verificationCommand, autonomy: defaultPrepareAutonomy(policy?.projectId === project?.id ? policy : undefined), apiKeyConfigured: apiKeyReady }
  const availability = toolAvailability({ detections: toolDetections, toolsFailed: Boolean(toolsError), apiKeyConfigured: apiKeyReady })
  const selectableRuntimeProviders = apiKeyReady
    ? [...runtimeProviders.filter((item) => item.provider !== 'openai-compatible'), { provider: 'openai-compatible' as const, available: true, version: runtimeProviders.find((item) => item.provider === 'openai-compatible')?.version }]
    : runtimeProviders
  const activeEdits = useMemo(() => project && (prepareEdits[project.id] ?? readPrepareEdits(project.id)), [project?.id, prepareEdits])
  const prepareDraft = resolvePrepareDraft(activeEdits, prepareDefaults)
  const submitPrepare = (reviewPreference?: ReviewPreference) => {
    if (!project) return
    const input = buildPrepareInput(prepareDraft, project.id)
    if (!input || !window.mirante || busy) return
    setPrepareErrors((current) => withoutProjectEntry(current, project.id))
    setBusy(true)
    window.mirante.commands.prepareProject({ ...input, ...(reviewPreference ? { reviewPreference } : {}) })
      .then(() => {
        savePrepareEdits(project.id)
        setPrepareEdits((current) => withoutProjectEntry(current, project.id))
      })
      .catch((error: unknown) => { const raw = error instanceof Error ? error.message : String(error); setPrepareErrors((current) => withProjectEntry(current, project.id, formatFailureReason(raw) ?? raw)) })
      .finally(() => setBusy(false))
  }
  const prepareProps: PrepareProjectCardProps = {
    draft: prepareDraft,
    readyTools: readyToolsForPrepare(toolDetections, apiKeyReady),
    checkingTools: availability === 'checking',
    hasTestSuggestion: Boolean(projectInspection?.suggestedVerificationCommand),
    notGit: projectInspection?.hasGit === false && !gitMissing,
    onGitFound: gitMissing ? gitFound : undefined,
    onChooseOtherFolder: chooseProjectFolder,
    busy,
    error: project && prepareErrors[project.id],
    onChange: (next) => {
      if (!project) return
      const edits = recordPrepareEdit(activeEdits, prepareDraft, next)
      savePrepareEdits(project.id, edits)
      setPrepareEdits((current) => withProjectEntry(current, project.id, edits))
      setPrepareErrors((current) => withoutProjectEntry(current, project.id))
    },
    onSubmit: () => submitPrepare()
  }
  const prepareCard = project && unprepared ? <PrepareProjectCard {...prepareProps} /> : null

  const hasProjectFolder = isFirstUsePreview ? tour.project : Boolean(workspacePath)
  const prepared = isFirstUsePreview ? tour.team : hasProjectFolder && Boolean(project) && !unprepared
  const asked = tasks.length > 0 || miranteLog.some((message) => message.from === 'human')
  useEffect(() => {
    if (!welcomeStage) return
    const next = nextWelcomeStage(welcomeStage, prepared && asked)
    if (next !== welcomeStage) { setWelcomeStage(next); writeWelcomeStage(next) }
  }, [welcomeStage, prepared, asked])
  const saveStarted = (ids: string[]) => {
    setStartedOnboarding(ids)
    if (!isDemo) writeStarted(ids)
  }
  // O primeiro pedido encerra a apresentação deste projeto.
  useEffect(() => {
    if (project && asked && startedOnboarding.includes(project.id)) saveStarted(startedOnboarding.filter((id) => id !== project.id))
  }, [project?.id, asked, startedOnboarding])
  const skipId = welcomeStage === 'open' ? 'first' : project?.id ?? 'first'
  const setupSkipped = skippedOnboarding.includes(skipId)
  // Enquanto a verificação não termina, quem já tem projeto não volta à primeira etapa.
  const canUseTool = isFirstUsePreview
    ? tour.tool
    : apiKeyReady || (availability === 'checking' ? hasProjectFolder : hasReadyImplementableTool(toolDetections, apiKeyReady))
  const onboarding = isDemo
    ? (isFirstUsePreview && !isCursorOnlyPreview && !setupSkipped ? 'first' as const : null)
    : !desktop ? null : onboardingKind({ stage: welcomeStage, hasProject: hasProjectFolder, prepared, asked, skipped: setupSkipped, started: Boolean(project && startedOnboarding.includes(project.id)), review: reviewingOnboarding })
  const stepNow = onboardingStep({ toolReady: canUseTool, hasProject: hasProjectFolder, prepared, confirmed: confirmedSteps, review: reviewingOnboarding })
  useEffect(() => { miranteSent.current = undefined }, [project?.id])
  useEffect(() => {
    const goal = autoPlanGoal({ sent: miranteSent.current, projectId: project?.id, reply: lastMiranteReply, prepared, planOpen: Boolean(pendingPlan || planningExecution) })
    if (!lastMiranteReply || !miranteSent.current || Date.parse(lastMiranteReply.occurredAt) < miranteSent.current.at) return
    miranteSent.current = undefined
    if (!goal) return
    setAutoPlannedReply(lastMiranteReply.id)
    void proposePlanFor(goal).then(() => openDrawer('mirante'))
  }, [lastMiranteReply?.id])
  const closeOnboarding = () => {
    if (reviewingOnboarding) { setReviewingOnboarding(false); setConfirmedSteps([]); return }
    const next = [...new Set([...skippedOnboarding, skipId])]
    setSkippedOnboarding(next)
    if (!isDemo) writeSkipped(next)
  }
  const resumeOnboarding = () => {
    const next = skippedOnboarding.filter((id) => id !== skipId)
    setSkippedOnboarding(next)
    if (!isDemo) writeSkipped(next)
  }
  const demoPrepare: Partial<PrepareProjectCardProps> = isFirstUsePreview ? {
    draft: { provider: 'claude-code', model: '', verificationCommand: 'npm test', autonomy: 'approval' }, readyTools: ['claude-code'], checkingTools: false, notGit: false, onChange: () => undefined
  } : {}
  const onboardingScreen = onboarding && <Onboarding
    kind={onboarding}
    step={stepNow}
    onContinue={(step) => setConfirmedSteps((current) => [...current, step])}
    onSkip={closeOnboarding}
    onLanguage={(language) => updateAppPreferences({ language })}
    tools={{ model: welcomeModel, checking: checkingTools, onRecheck: isFirstUsePreview ? () => setTour((current) => ({ ...current, tool: true })) : recheckTools, apiKeyConfigured: apiKeyReady, onApiKeyChanged: refreshApiKeyStatus, ...(isFirstUsePreview ? {} : { demoHref: '?demo=ipe' }) }}
    project={{
      name: isFirstUsePreview ? 'lista-de-compras (fictício)' : project?.name, ready: hasProjectFolder, issue: projectIssue, onGitFound: gitFound, busy: busy || cloneBusy,
      onChoose: isFirstUsePreview ? () => setTour((current) => ({ ...current, project: true })) : chooseProjectFolder,
      clone: isDemo ? undefined : cloneOpen
        ? <CloneProjectCard onClose={() => setCloneOpen(false)} onBusyChange={setCloneBusy} />
        : <button type="button" className="ob-skip is-quiet" onClick={() => setCloneOpen(true)}>{texts.onboarding.project.download}</button>
    }}
    prepare={{
      ...prepareProps, ...demoPrepare, done: prepared, reviewPreference: firstReviewPreference, onReviewPreference: setFirstReviewPreference,
      onSubmit: () => {
        if (isFirstUsePreview) { setTour((current) => ({ ...current, team: true })); return }
        if (project) saveStarted([...new Set([...startedOnboarding, project.id])])
        submitPrepare(firstReviewPreference)
      }
    }}
    request={{
      text: firstRequest, busy: busy || Boolean(miranteLive), onChange: setFirstRequest,
      onSend: () => {
        // O passeio fictício termina num projeto fictício já em andamento.
        if (isFirstUsePreview) { window.location.search = '?demo=ipe'; return }
        const text = firstRequest
        setFirstRequest('')
        if (reviewingOnboarding) closeOnboarding()
        startMiranteConversation()
        sendToMirante(text)
      }
    }}
  />

  const miranteIntro = (fillDraft: (text: string) => void) => {
    const projectIntro = project && (isDemo || (workspacePath && miranteLog.length === 0))
      ? <MiranteProjectIntro projectName={project.name} onSuggest={fillDraft} />
      : null
    const agentPrompt = project && (isDemo || workspacePath) && workers.length === 0
      ? <MiranteAgentPrompt onCreate={(suggestionId) => setAgentCreator(suggestionId ? { suggestionId } : {})} />
      : null
    const nextStep = unprepared ? null : agentPrompt
    if (isDemo) return <>{isFirstUsePreview
      ? <MiranteWelcome display="open" {...welcomeProps} />
      : <><MiranteWelcome display="demo" {...welcomeProps} />{projectIntro}{agentPrompt}</>}</>
    if (welcomeStage === 'open' && !welcomeModel.setupComplete) return <MiranteWelcome display="open" {...welcomeProps} />
    if (welcomeStage === 'open' || welcomeStage === 'done') return <><MiranteWelcome display="done" {...welcomeProps} />{projectIntro}{nextStep}</>
    return <>{projectIntro}{nextStep}</>
  }

  const mirantePanel = (showMirante || pendingPlan || planningExecution) && <section className="mirante-planner panel">
    <div className="panel-title"><span>Mirante / Planejamento</span><small>{planningExecution ? 'analisando a pasta do projeto' : pendingPlan ? 'aguardando sua decisão' : 'nenhuma mudança será aplicada sem aprovação'}</small></div>
    {!pendingPlan && <div className="mirante-prompt"><p>{planningExecution ? 'O Mirante está lendo o projeto. A proposta vai aparecer aqui para você revisar.' : 'Conte ao Mirante o que quer construir na conversa. Ele vai sugerir um time e explicar a missão de cada pessoa antes de começar.'}</p><button className="is-primary" disabled={busy || Boolean(planningExecution)} onClick={() => startMiranteConversation(miranteAgentId)}>{planningExecution ? 'Aguardando proposta…' : 'Conversar com o Mirante'}</button></div>}
    {pendingPlan && (planEditorOpen ? <PlanEditor plan={pendingPlan} busy={busy} reviewPreference={project?.reviewPreference ?? demoReviewPreference} detections={toolDetections} apiKeyConfigured={apiKeyReady} checkingTools={checkingTools} projectAgents={agents.filter((agent) => agent.projectId === project?.id)} onOpenTools={() => { setDrawer(null); setSettingsInitialSection('tools'); navigate('settings') }} onCancel={() => setPlanEditorOpen(false)} onSave={editPlan} /> : <PlanProposalPanel models={project?.models} plan={pendingPlan} agents={agents} busy={busy} reviewPreference={project?.reviewPreference ?? demoReviewPreference} onEdit={() => setPlanEditorOpen(true)} onDecide={(approved, reason) => void decidePlan(approved, reason)} />)}
  </section>

  const projectConfiguration = showProjectForm && <section className="project-config panel"><div className="panel-title"><span>Identidade do projeto</span><small>contexto-base do time</small></div><div className="project-form-grid"><label>Nome<input value={projectNameDraft} onChange={(event) => setProjectNameDraft(event.target.value)} /></label><label>Objetivo do projeto<textarea rows={2} value={projectGoalDraft} onChange={(event) => setProjectGoalDraft(event.target.value)} /></label><div className="task-form-actions"><button onClick={() => setShowProjectForm(false)}>Cancelar</button><button className="is-primary" disabled={busy || !projectNameDraft.trim() || !projectGoalDraft.trim()} onClick={() => void configureProject()}>Salvar projeto</button></div></div></section>

  const policyConfiguration = showPolicy && <section className="policy-panel panel">
    <div className="panel-title"><span>Governança do projeto</span><small>{policyDecisions.length} decisões auditadas</small></div>
    <div className="autonomy-setting"><label htmlFor="autonomy-mode"><span>Modo de autonomia do Mirante</span><select id="autonomy-mode" value={autonomyDraft} onChange={(event) => { const mode = event.target.value as AutonomyMode; setAutonomyDraft(mode); setPolicyDraft((current) => ({ ...current, ...autonomyRules(mode) })) }}><option value="autonomous">Executar sozinho</option><option value="approval">Sempre pedir minha aprovação</option></select></label><p>{autonomyDraft === 'autonomous' ? 'O Mirante pode planejar, delegar e integrar sem interromper o fluxo.' : 'O Mirante prepara cada avanço e aguarda sua confirmação antes de executar.'}</p></div>
    <div className="policy-grid">{([['planning', 'Planejamento do Mirante'], ['consultation', 'Consultas somente leitura'], ['implementation', 'Implementação individual'], ['batch_dispatch', 'Várias tarefas de uma vez'], ['integration', 'Integração no projeto'], ['plan_apply', 'Aplicação de plano']] as Array<[PolicyAction, string]>).map(([action, label]) => <label key={action}><span>{label}</span><select value={policyDraft[action]} onChange={(event) => { const effect = event.target.value as PolicyEffect; setPolicyDraft((current) => ({ ...current, [action]: effect })); if (action === 'implementation') setAutonomyDraft(effect === 'allow' ? 'autonomous' : 'approval') }}><option value="allow">Permitir</option><option value="ask">Pedir confirmação</option><option value="deny">Bloquear</option></select></label>)}</div>
    <div className="resource-limits"><div><span>Limites de execução</span><small>aplicados antes de iniciar agentes</small></div><label>Tempo máximo (min)<input type="number" min="1" max="240" value={limitsDraft.timeoutMinutes} onChange={(event) => setLimitsDraft((current) => ({ ...current, timeoutMinutes: Number(event.target.value) }))} /></label><label>Execuções simultâneas<input type="number" min="1" max="20" value={limitsDraft.maxConcurrentExecutions} onChange={(event) => setLimitsDraft((current) => ({ ...current, maxConcurrentExecutions: Number(event.target.value) }))} /></label><label>Falhas para abrir breaker<input type="number" min="1" max="20" value={limitsDraft.consecutiveFailureLimit} onChange={(event) => setLimitsDraft((current) => ({ ...current, consecutiveFailureLimit: Number(event.target.value) }))} /></label></div>
    {policyDecisions.some((decision) => !decision.allowed && /circuit breaker/i.test(decision.reason)) && <p className="breaker-status">Trabalho pausado após falhas seguidas. Corrija a causa antes de aumentar o limite.</p>}
    <div className="plan-actions"><button onClick={() => setShowPolicy(false)}>Fechar</button><button className="is-primary" disabled={busy} onClick={() => void savePolicy()}>Salvar política</button></div>
  </section>

  const recoveryPanel = recovery && <RecoveryPanel
    taskTitle={task?.title}
    recovery={recovery}
    busy={busy}
    hasWorkspace={Boolean(workspacePath)}
    consultationsRunning={Boolean(activeConsultations.length)}
    onOpenNewTask={() => { setShowTaskForm(true); setTaskTitle((task?.title ?? 'Missão') + ' — alternativa'); setTaskObjective(task?.objective ?? ''); setTaskCriteria(task?.acceptanceCriteria.join('\n') ?? '') }}
    onResume={() => void resumeTask()}
    onStartNewAttempt={() => void startDev()}
    onChooseWorkspace={() => void chooseWorkspace()}
  />

  const commandCenter = <div className="ade-command">
      <MiranteCommandCenter
        summary={officeScene.summary}
        projectGoal={projectGoal}
        planning={Boolean(planningExecution)}
        busy={busy}
        workspaceReady={Boolean(workspacePath)}
        setupAction={setupAction}
        onChooseWorkspace={() => void chooseWorkspace()}
        onStartDev={() => void startCommandCenterDev()}
        onOpenSettings={() => navigate('settings')}
        onSelectMirante={() => setSelectedAgentId('maestro')}
        onOpenPlanner={() => { setSelectedPlanId(null); setPlanEditorOpen(false); startMiranteConversation(miranteAgentId) }}
        onOpenTask={() => { setSelectedAgentId('maestro'); setShowTaskForm(true) }}
        onDecidePlan={() => { setSelectedPlanId(null); setDrawer('plan') }}
        onDecideApproval={() => setDrawer(null)}
      />
  </div>
  const focusedTask = <>
      {!task && <p className="task-review-empty">Escolha uma tarefa para revisar</p>}
      {task && <section className="focused-task">
        <div><span>Tarefa em foco</span><strong>{taskStatus}</strong></div><h3>{task.title}</h3><p>{statusText}</p>
        {!providerCanImplement(assignedProviderForTask(task) ?? '') && <p role="status" className="task-runtime-warning">{CURSOR_WRITE_BLOCK_MESSAGE}</p>}
        <button type="button" ref={reviewButtonRef} className="full-action" aria-haspopup="dialog" onClick={openReview}>Revisar tarefa</button>
        {(task.status === 'queued' || task.status === 'failed') && <>
          <TaskStartPreview
            agents={agents}
            taskAssigneeId={task.assigneeId}
            detections={toolDetections}
            apiKeyConfigured={apiKeyReady}
            verificationCommand={project?.verificationCommand}
            busy={busy}
            onSwapAgentProvider={setAgentRuntime}
            onApplyPreset={applyRolePreset}
            onOpenSettings={() => { setDrawer(null); session.openSettings() }}
          />
          <div className="task-runtime-actions"><button disabled={busy} onClick={() => void chooseWorkspace()}>{workspacePath ? 'Trocar pasta' : 'Escolher pasta'}</button><button className="is-primary" disabled={busy || !workspacePath || Boolean(activeConsultations.length) || !providerCanImplement(assignedProviderForTask(task) ?? '')} onClick={() => void startDev()}>Executar Dev</button></div>
        </>}
        {activeExecution && <button className="full-action" disabled={busy} onClick={() => void cancelRun()}>Cancelar {activeExecutions.length > 1 ? activeExecutions.length + ' execuções' : 'execução'}</button>}
        {task.status === 'completed' && <div className="complete">{operational.awaitingIntegrationTaskIds.includes(task.id) ? 'Entrega aprovada · falta integrar' : 'Entrega concluída e aprovada'}</div>}
      </section>}
  </>
  const agentTools = <>
      {instructionNotice && <div className="instruction-impact-notice" role="status"><strong>Grito registrado para {instructionNotice.agentName}</strong><ul>{instructionNotice.impacts.map((impact) => <li key={impact}>{impact}</li>)}</ul></div>}
      {task && <details className="office-context"><summary>Contexto e consulta</summary><div className="context-composer"><div className="context-heading"><label htmlFor="shared-context">Contexto para o time</label><button className="text-action is-quiet" disabled={busy} onClick={() => void compactMemory()}>Condensar memória</button></div><textarea id="shared-context" value={contextDraft} onChange={(event) => setContextDraft(event.target.value)} placeholder="Decisões e restrições verificáveis" rows={3} /><button disabled={busy || !contextDraft.trim()} onClick={() => void shareContext()}>Compartilhar contexto</button></div>{consultants.length > 0 && (task.status === 'queued' || task.status === 'failed') && <div className="consultation-composer"><div><strong>Consultar o time</strong><small>{activeConsultations.length ? activeConsultations.length + ' em andamento' : 'somente leitura'}</small></div><div className="consultant-picker">{consultants.map((agent) => <label key={agent.id} className={consultantIds.includes(agent.id) ? 'selected' : ''}><input type="checkbox" checked={consultantIds.includes(agent.id)} onChange={() => toggleConsultant(agent.id)} /><span>{agent.name}</span><small>{agent.role}</small></label>)}</div><button disabled={busy || !workspacePath || !consultantIds.length || Boolean(activeConsultations.length)} onClick={() => void consultSquad()}>Consultar especialistas</button></div>}</details>}
    {selectedAgent && selectedAgent.runtime !== 'human' && <details className="office-context"><summary>Detalhes do agente</summary><Inspector agentId={selectedAgentId} taskId={selectedOfficeAgent?.taskId} providers={selectableRuntimeProviders} onSetRuntime={setAgentRuntime} /></details>}
  </>

  const operationsBoard = <Operations awaitingYou={operational.counters.awaitingYou} selectedTaskId={task?.id} onSelectTask={setSelectedTaskId} onDispatchBatch={() => void startReadyBatch()} busy={busy} workspaceReady={Boolean(workspacePath)} awaitingIntegrationTaskIds={operational.awaitingIntegrationTaskIds} />
  const activityTimeline = <section className="activity-timeline panel"><div className="panel-title"><span>Histórico de atividades</span><small>{events.length} eventos guardados</small></div><ol>{events.length ? [...events].reverse().map((event) => <li key={event.id}><span className="event-signal" /><div><b>{labels[event.type] ?? event.type}</b><small>{new Date(event.occurredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {event.actorId}</small></div><code>{event.correlationId}</code></li>) : <li className="empty">Aguardando eventos guardados do Main.</li>}</ol></section>
  const settingsSummary = <>
    <ToolsSettingsPanel
      detections={toolDetections}
      profiles={declaredToolProfiles}
      workspaceReady={Boolean(workspacePath)}
      busy={busy}
      checking={checkingTools}
      error={toolsError}
      onRecheck={recheckTools}
      onDeclareProfile={declarePersonalProfile}
    />
    <Panel labelledBy="role-presets-title" className="role-presets-panel">
      <PanelHeader id="role-presets-title" title="Papéis do time" meta="Mirante, Desenvolvedor e Revisor" />
      <RolePresetActions
        agents={agents}
        detections={toolDetections}
        busy={busy}
        onApplyPreset={applyRolePreset}
      />
    </Panel>
    <Panel labelledBy="settings-verification-title" className="verification-settings-panel">
      <PanelHeader id="settings-verification-title" title="Verificação do projeto" />
      <VerificationCommandField
        id="settings-verification-command"
        savedCommand={project?.verificationCommand}
        suggestedCommand={projectInspection?.suggestedVerificationCommand}
        busy={busy}
        disabled={!workspacePath}
        onSave={saveVerificationCommand}
      />
    </Panel>
    <section className="settings-summary panel">
      <div><span>Pasta do projeto</span><strong>{workspacePath ?? 'Nenhuma pasta escolhida'}</strong><button className="text-action is-quiet" onClick={() => void chooseWorkspace()}>Escolher pasta</button></div>
      <div><span>Time</span><strong>{agents.filter((agent) => agent.role !== 'human').length} agentes operacionais</strong><small>{connections.length} conexões · {specialists.length} versões registradas</small></div>
      <div><span>Auditoria</span><strong>{events.length} eventos</strong><small>{exportStatus ?? 'Pronta para exportação'}</small></div>
    </section>
  </>

  const session: OperatorSessionValue = {
    busy, launchError, clearLaunchError: () => setLaunchError(null),
    projectName, projectGoal, tasks, selectedTaskId, setSelectedTaskId, navigate,
    openSettings: () => { if (policy) { setPolicyDraft(policy.rules); if (policy.limits) setLimitsDraft(policy.limits) }; setShowPolicy(true); navigate('settings') },
    recoveryPanel, mirantePanel, miranteChat: null, taskForm, projectConfiguration, policyConfiguration,
    operationsBoard, activityTimeline, settingsSummary,
    settings: {
      project,
      workspacePath: workspacePath ?? undefined,
      projectInspection,
      agents,
      connections,
      activeAgentIds: allActiveExecutions.map((execution) => execution.agentId),
      runtimeProviders: selectableRuntimeProviders,
      toolDetections,
      apiKeyConfigured,
      declaredToolProfiles,
      checkingTools,
      toolsError,
      policy,
      policyDecisions,
      eventsCount: events.length,
      executionsCount: executions.length,
      connectionsCount: connections.length,
      specialistsCount: specialists.length,
      exportStatus,
      worktreeSettings,
      appPreferences,
      notificationPreferences,
      onRemoveCommand: command => void execute(async () => window.mirante?.commands.removeAllowedCommand({ command, projectId: project?.id })),
      onSaveModels: models => void execute(async () => window.mirante?.commands.setProjectModels({ models, projectId: project?.id })),
      onSaveProject: saveProjectSettings,
      onChooseWorkspace: () => void chooseWorkspace(),
      onSaveAgent: saveAgentSettings,
      onOpenAgentCreator: () => setAgentCreator({}),
      onSetReviewRoute: setReviewRoute,
      onApplyRolePreset: applyRolePreset,
      onSaveVerificationCommand: saveVerificationCommand,
      onSaveWorktreeInclude: saveWorktreeIncludeSettings,
      onListWorkFolders: async (projectId) => {
        if (isDemo || !window.mirante?.commands.listWorkFolders) return []
        return window.mirante.commands.listWorkFolders({ projectId })
      },
      onRemoveWorkFolder: async (input) => {
        if (isDemo || !window.mirante?.commands.removeWorkFolder) throw new Error('A remoção de pastas requer o app Electron.')
        await window.mirante.commands.removeWorkFolder(input)
      },
      onImportProjectProfile: importProjectProfile,
      onSavePolicy: savePolicySettings,
      onUpdateAppPreferences: updateAppPreferences,
      onResetAppPreferences: resetAppPreferences,
      onUpdateNotificationPreferences: updateNotificationPreferences,
      onRecheckTools: recheckTools,
      ...(isDemo ? {} : { onReviewOnboarding: () => { setConfirmedSteps([]); setReviewingOnboarding(true); navigate('ade') } }),
      onDeclarePersonalProfile: declarePersonalProfile,
      ...(isDemo || !window.mirante?.privacy ? {} : { privacy: {
        pendingDeliveries: executions.filter((execution) => execution.isolation === 'git_worktree' && execution.status === 'succeeded' && execution.commitSha && !execution.integratedAt).length,
        deleteHistory: () => deleteHistory(project?.id),
        oldCopies: () => window.mirante!.privacy.oldCopies(),
        openDataFolder: () => window.mirante!.privacy.openDataFolder(),
        openRules: (provider: ToolProvider) => window.mirante!.privacy.openRules(provider),
        prepareReport: (input: PrepareReportInput) => window.mirante!.feedback.prepare(input),
        openReport: (id: string) => window.mirante!.feedback.open(id)
      } })
    },
    showTaskForm, showPolicy, openPolicy, openProjectForm, exportAudit: () => void exportAudit(),
    toggleTaskForm: () => setShowTaskForm((value) => !value)
  }

  const modal = Boolean(review) || Boolean(drawer)
  const demoStrip = useMemo(() => isDemo ? demoProjectStrip(project ? { project, working: operational.counters.running + operational.counters.reviewing, needsYou: operational.counters.awaitingYou } : undefined) : undefined, [isDemo, project, operational])
  const workMode = activeView === 'ade' || activeView === 'office' ? activeView : undefined
  const lastWorkMode = useRef<AppTab>('ade')
  if (workMode) lastWorkMode.current = workMode
  useEffect(() => {
    if (workMode || typeof document === 'undefined') return
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.cz-terminal')) document.activeElement.blur()
  }, [workMode])
  const pendingCount = operational.requests.length
  const agentRunning = Boolean(selectedAgent && task && isTaskExecutionActive(selectedAgent.id, task.id, executions))
  const isMirante = selectedAgent?.role === 'maestro'
  const agentHasTask = Boolean(selectedAgent && task && (task.assigneeId === selectedAgent.id || executions.some((execution) => execution.taskId === task.id && execution.agentId === selectedAgent.id && ['queued', 'starting', 'running'].includes(execution.status))))
  const sendHint = !window.mirante && !isMirante ? (isDemo ? 'Envio desligado na demonstração.' : 'Enviar mensagem requer o app desktop.')
    : isMirante ? undefined : !agentHasTask ? 'Este agente ainda não tem uma tarefa.'
    : agentRunning ? `Enviar interrompe a execução atual de ${selectedAgent?.name ?? 'agente'}.` : undefined
  const drawerTitle: Record<DrawerId, string> = { plan: 'Plano do projeto', tasks: 'Quadro', agent: selectedAgent ? `Detalhes de ${selectedAgent.name}` : 'Detalhes', mirante: 'Planejar com o Mirante', project: 'Projeto' }
  const openDrawer = (id: DrawerId) => { if (id === 'mirante') setShowMirante(true); if (id === 'plan' || id === 'mirante') setSelectedPlanId(null); setDrawer(id) }

  return <LanguageContext.Provider value={appPreferences.language}><OperatorSessionProvider value={session}>
    <main className={'app-shell cz' + (workMode ? '' : ' is-page')}>
    <header className="cz-top" inert={modal || undefined}>
      <div className="cz-brand"><img className="cz-brand-logo" src={brandLogo} alt="" width={40} height={40} draggable={false} /><h1>Mirante Sabiá</h1>
        {isDemo && <span className="cz-demo">{texts.top.demo}</span>}
        <button type="button" className="cz-project" aria-label={texts.top.project(projectName)} title={project?.workspacePath ?? projectGoal} onClick={() => setDrawer('project')}><Icon name="folder" size={22} /></button>
        <div className="cz-projects-host"><ProjectStrip activeId={project?.id} demo={demoStrip} /></div></div>
      <AppTabs activeView={activeView} onSelectTab={selectTab} />
      <div className="cz-top-end">
        <button type="button" className={'cz-bell' + (pendingCount ? '' : ' is-empty')} title={texts.top.nextRequest(appPreferences.nextRequestShortcut)} onClick={goNextRequest}><Icon name="bell" size={24} />{texts.top.requests(pendingCount)}</button>
        <button type="button" className="cz-icon-button" aria-label={texts.top.activity} title={texts.top.activity} aria-current={activeView === 'activity' ? 'page' : undefined} onClick={() => navigate('activity')}><Icon name="activity" size={24} /></button>
        <button type="button" className="cz-icon-button" aria-label={texts.top.settings} title={texts.top.settings} aria-current={activeView === 'settings' ? 'page' : undefined} onClick={() => { setSettingsInitialSection('project'); session.openSettings() }}><Icon name="gear" size={26} /></button>
      </div>
    </header>
    <p className="sr-only" role="status">{requestStatus}</p>

    {projectError && <div className="global-error" role="alert">{projectError}</div>}
    {launchError && isGitMissingError(launchError) && <div className="global-error"><strong>Ação não concluída</strong><GitMissingNotice onFound={(inspection) => { gitFound(inspection); setLaunchError(null) }} /><button type="button" className="text-action is-quiet" onClick={() => setLaunchError(null)}>Fechar</button></div>}
    {launchError && !isGitMissingError(launchError) && <div className="global-error" role="alert"><strong>Ação não concluída</strong><span>{launchError}</span><button type="button" className="text-action is-quiet" onClick={() => setLaunchError(null)}>Fechar</button></div>}
    <div
      hidden={!workMode}
      inert={modal || !workMode || undefined}
      aria-hidden={!workMode || undefined}
      style={!workMode ? { display: 'none' } : undefined}
      role={workMode ? 'tabpanel' : undefined}
      id={workMode ? tabPanelId : undefined}
      aria-labelledby={workMode ? tabId(selectedTab(activeView)!) : undefined}
      className="cz-panel-host"
    >
      {apiKeyNotice && <p className="ob-resume" role="status">{apiKeyNotice}</p>}
      {workMode === 'ade' && !onboarding && !isDemo && setupSkipped && !prepared && <p className="ob-resume">Falta terminar a configuração. <button type="button" onClick={resumeOnboarding}>Continuar configuração</button></p>}
      {workMode === 'ade' && onboardingScreen ? onboardingScreen : <Workspace mode={workMode ?? lastWorkMode.current} demo={isDemo} conversationMode={appPreferences.conversationMode} sessionOpenRequest={sessionOpenRequest} agentHasTask={agentHasTask} agentWorking={agentRunning} selectedTaskTitle={selectedAgent && !isMirante && agentHasTask ? task?.title : undefined} reviewPreference={project?.reviewPreference ?? demoReviewPreference} reviewPreferenceRequired={Boolean(project)} onChooseReviewPreference={chooseReviewPreference} firstRunWelcome={isFirstUsePreview || (welcomeStage === 'open' && !project && agents.length === 0)} usageNotice={usageLimitItems.length ? <UsageLimitNotice items={usageLimitItems} busyProvider={usageLimitBusy ?? undefined} error={usageLimitError?.message} errorProvider={usageLimitError?.provider} onRetry={(provider) => { void retryUsageLimit(provider) }} /> : undefined} agents={workAgents} selectedAgentId={selectedAgentId} onSelectAgent={selectAgent} onOpenSession={openSessionFromOffice} onDistance={(next) => { if (next === 'office') openOffice(false); else openSessionFromOffice(selectedAgentId) }} onStartMiranteConversation={startMiranteConversation} delegation={officeDelegation}
        onPermission={(requestId, decision) => window.mirante!.commands.decidePermission({ projectId: project?.id, requestId, decision })}
        permissions={projected.permissions} permissionFocus={permissionFocus}
        requests={operational.requests} onOpenRequest={openRequest} strip={strip} failureInfo={failureInfo}
        requestPosition={visitPosition >= 0 && currentVisit?.agentId === selectedAgentId ? `${visitPosition + 1} de ${requestItems.length}` : undefined}
        nextRequestControl={<button type="button" id="next-request" className="cz-f8" aria-label="Próximo pedido" aria-keyshortcuts={appPreferences.nextRequestShortcut} onClick={goNextRequest}>{appPreferences.nextRequestShortcut}</button>}
        timeline={timeline} files={files} projection={operational} miranteMessages={autoPlannedReply ? miranteLog.map((message) => message.id === autoPlannedReply ? { ...message, actions: message.actions?.filter((action) => action.type !== 'propose_plan') } : message) : miranteLog}
        miranteLive={miranteLive ? { text: liveText(miranteLive) } : undefined} miranteAnnouncement={miranteAnnounce} miranteControls={miranteControls}
        miranteIntro={miranteIntro} unprepared={unprepared} prepareCard={prepareCard} terminalRequest={terminalPrefill?.id} onCreateAgent={(seat) => setAgentCreator(seat !== undefined ? { seat } : {})}
        terminal={<TerminalPanel bridge={typeof window === 'undefined' ? undefined : window.mirante?.terminal} events={typeof window === 'undefined' ? undefined : window.mirante?.events} demo={isDemo} prefill={terminalPrefill} selectSessionId={terminalSessionToSelect}
          agentId={selectedAgentId} member={selectedAgent} agentName={selectedAgent?.name} projectId={project?.id} executions={executions} projectPath={workspacePath ?? undefined} preferences={terminalPreferencesFrom(appPreferences)} />}
        draft={messageDraft} onDraft={setMessageDraft} busy={busy} sendHint={sendHint}
        canSend={isMirante || Boolean(window.mirante && selectedAgent && agentHasTask)}
        onSend={() => { if (isMirante) { submitMirante(messageDraft, () => setMessageDraft('')) } else void sendMessage() }}
        quick={{ enabled: quick, toggle: () => setQuick(!quick), notice: noticeText(quickNotice, tasks) }} hasDeveloper={hasDeveloper} onMiranteSend={submitMirante} onDrawer={openDrawer} usage={usage} />}
    </div>
    {activeView === 'activity' && <ActivityPage />}
    {activeView === 'settings' && <SettingsPage initialSection={settingsInitialSection} />}
    {agentCreator && <Drawer key="new-agent" title="Novo agente" onClose={() => setAgentCreator(null)}>
      <AgentCreateForm
        key={`${agentCreator.seat ?? 'any'}-${agentCreator.suggestionId ?? 'choose'}`}
        usedAnimals={workAgents.filter((agent) => !agent.member.mirante).map((agent) => agent.member.animal)}
        detections={toolDetections}
        apiKeyConfigured={apiKeyReady}
        checking={checkingTools}
        toolsError={toolsError}
        busy={busy}
        initialSuggestionId={agentCreator.suggestionId}
        onSubmit={createAgentFromForm}
        onCancel={() => setAgentCreator(null)}
        onOpenTools={() => { setAgentCreator(null); setSettingsInitialSection('tools'); navigate('settings') }}
      />
    </Drawer>}
    {drawer && !review && <Drawer key={drawer} title={drawerTitle[drawer]} wide={drawer === 'tasks'} onClose={() => { setDrawer(null); setSelectedPlanId(null) }}>
      {(drawer === 'plan' || drawer === 'mirante') && (mirantePanel || <p className="cz-empty">Nenhum plano aguardando decisão.</p>)}
      {drawer === 'agent' && <>{recoveryPanel}{agentTools}</>}
      {drawer === 'project' && <>
        <ProjectPreparationPanel
          projectId={project?.id}
          workspacePath={workspacePath ?? undefined}
          inspection={projectInspection}
          profiles={declaredToolProfiles}
          verificationCommand={project?.verificationCommand}
          busy={busy}
          isDemo={isDemo}
          onChooseOtherFolder={() => void chooseWorkspace()}
          onGitFound={gitFound}
          onSaveVerificationCommand={saveVerificationCommand}
        />
        <p>{projectGoal}</p>
        <button type="button" onClick={openProjectForm}>Editar projeto</button>{projectConfiguration}
      </>}
      {drawer === 'tasks' && <>
        {taskForm}
        <KanbanBoard
          tasks={tasks}
          agents={agents}
          executions={executions}
          approvals={approvals}
          policy={policy}
          awaitingIntegrationTaskIds={operational.awaitingIntegrationTaskIds}
          usageLimits={projected.usageLimits}
          now={operationalNow}
          awaitingYou={operational.counters.awaitingYou}
          spritesByAgentId={new Map(workAgents.map((item) => [item.id, item.member.sprite]))}
          selectedTaskId={selectedTaskId}
          busy={busy}
          workspaceReady={Boolean(workspacePath)}
          showNewTaskForm={showTaskForm}
          onToggleNewTask={() => setShowTaskForm((value) => !value)}
          onSelectTask={setSelectedTaskId}
          onOpenAgentSession={(agentId, taskIdValue) => {
            setSelectedAgentId(agentId)
            setSelectedTaskId(taskIdValue)
            setDrawer(null)
            navigate('ade')
          }}
          onStartTask={(targetTask) => {
            setSelectedTaskId(targetTask.id)
            void execute(() => { setResumeRefusal(null); return startAssignedTask(targetTask) })
          }}
          onReviewTask={(targetTask, agentId) => {
            if (!project) return
            setSelectedAgentId(agentId)
            setSelectedTaskId(targetTask.id)
            setDrawer(null)
            setReviewTarget({ projectId: project.id, taskId: targetTask.id, agentId, executionId: latestImplementationId(targetTask, executions, project.id) })
          }}
          onDispatchBatch={(batch) => void startReadyBatch(batch)}
        />
        {focusedTask}{commandCenter}</>}
    </Drawer>}
    {review && <TaskReviewDialog key={reviewedId} folder={reviewedId && folderEditors.length ? { editors: folderEditors, busy: folderBusy, error: folderError, onOpen: openReviewFolder } : undefined} continuation={reviewedId && continueEligibility?.executionId === reviewedId && continueEligibility.allowed ? {
      allowed: true, busy: continueBusy, error: continueError, onContinue: () => { void continueReviewInTerminal() }
    } : undefined} publish={reviewedId ? {
      preview: prPreview?.executionId === reviewedId ? prPreview : undefined, opening, checking: prChecking, busy,
      error: !reviewApproval ? launchError ?? undefined : undefined, message: prMessage,
      open: secretConfirmed => {
        if (!prPreview?.available || !prPreview.baseBranch || prPreview.executionId !== reviewedId || busy) return
        const baseBranch = prPreview.baseBranch
        setOpening(true)
        setPrMessage('')
        void execute(async () => {
          await window.mirante!.commands.openPullRequest({ executionId: reviewedId, projectId: project?.id, approvalId: reviewApproval?.id,
            commitSha: prPreview.commitSha, repository: prPreview.repository, baseBranch, humanConfirmed: true, secretConfirmed })
        }).finally(() => setOpening(false))
      },
      refresh: () => void execute(async () => setPrMessage(await window.mirante!.commands.refreshPullRequest({ executionId: reviewedId, projectId: project?.id }))),
      visit: () => void execute(() => window.mirante!.commands.openPullRequestPage({ executionId: reviewedId }))
    } : undefined} ciFix={canRequestCiFix && reviewedId ? { onStart: async () => {
      const result = await window.mirante!.commands.startCiFix({ executionId: reviewedId, projectId: project?.id })
      if (!result.started) throw new Error(result.reason ?? 'O Dev ainda não começou a correção.')
      closeReview()
      setSelectedTaskId(result.taskId)
    } } : undefined} review={review} onClose={closeReview} decision={reviewApproval ? {
      busy, adjust: reviewTarget?.adjust, error: launchError ?? undefined,
      onDecide: (approved, reason) => {
        if (approved && !review.approvalDiff.allowed) return
        if (approved) void decideApprovalFor(reviewApproval.id, true)
        else void requestChanges(reviewApproval.id, reviewedTask, reason)
      },
      ...(checkableExecution ? { integration: {
        loading: integrationLoading,
        error: integrationError,
        preview: integrationPreview?.executionId === checkableExecution.id ? integrationPreview : undefined,
        projectName: project?.name,
        onApproveAndIntegrate: (input) => { if (review.approvalDiff.allowed) void approveAndIntegrate(reviewApproval.id, checkableExecution.id, input) }
      } } : {})
    } : undefined} integration={reviewIntegrableExecution ? {
      busy,
      loading: integrationLoading,
      projectName: project?.name,
      preview: integrationPreview,
      error: integrationError ?? launchError ?? undefined,
      onIntegrate: (input) => { if (!isDemo) void integrateExecutionFor(reviewIntegrableExecution.id, input) },
      onRefresh: isDemo ? () => undefined : () => { setIntegrationError(undefined); setLaunchError(null); setIntegrationTick((tick) => tick + 1) }
    } : undefined} pauseNotice={reviewPauseNotice} next={nextStep} />}
  </main>
  </OperatorSessionProvider></LanguageContext.Provider>
}
