/// <reference types="vite/client" />
import guara from '../../brand/guara-32.png'
import { buildTaskPrompt, runWithCodex } from './actions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MaestroCommandCenter } from './MaestroCommandCenter'
import { PlanEditor } from './PlanEditor'
import { MaestroChat } from './MaestroChat'
import { useAppStore } from './store'
import { ProjectPicker } from './ProjectPicker'
import { isDemoSearch, useEventStream } from './events'
import { Inspector } from './Inspector'
import { getRecoverySummary } from './recovery'
import { Operations } from './Operations'
import { projectOfficeScene } from './office-scene-model'
import { createDemoOfficeEvents, DEMO_NOW } from './demo-office'
import { onboardingPending, onboardingStorageKey, WelcomeOnboarding, type AutonomyMode } from './WelcomeOnboarding'
import { autonomyModeForPolicy, autonomyModeFromMessage, autonomyRules, formatSquadStatus, resolveMaestroIntent, type MaestroIntentKind } from '../../shared/maestro-intent'
import { ActivityPage } from './ActivityPage'
import { SettingsPage } from './SettingsPage'
import { runtimeProviderRows } from './runtime-provider-view'
import { OperatorSessionProvider, type OperatorSessionValue } from './operator-session'
import { nextOperatorAction } from './operator-next-action'
import { projectAttention } from './project-attention'
import { handleAttentionAction } from './attention-action'
import { viewFromHash, type AppView } from './app-views'
import { AppTabs, selectedTab, tabId, tabPanelId, type AppTab } from './AppTabs'
import { AdeShell } from './AdeShell'
import { TerminalPanel } from './TerminalPanel'
import { EixoScene, pageOf } from './EixoScene'
import { TaskReviewDialog } from './TaskReviewDialog'
import { latestImplementationId, taskReview } from './task-review-model'
import { adeAgentRows, adeSession, boardFor, usageRows } from './ade-model'
import { paletteCssVariables } from './palette'
import { EMPTY_TEXT, focusAllowsShortcut, focusTargetFor, isNextRequestKey, nextRequest, requestQueue, revalidatePending, shortcutViews, type NextRequestStep } from './next-request'
import type { PlanProposal, PolicyAction, PolicyEffect, ResourceLimits } from '../../shared/domain'

const labels: Record<string, string> = {
  'message.sent': 'Mensagem enviada', 'task.started': 'Tarefa iniciada', 'task.completed': 'Implementação entregue',
  'review.requested': 'Revisão solicitada', 'review.completed': 'Revisão concluída', 'human.approval.requested': 'Aprovação necessária',
  'human.approval.granted': 'Entrega aprovada', 'approval.requested': 'Gate humano aberto', 'approval.granted': 'Entrega aprovada',
  'approval.rejected': 'Aprovação rejeitada', 'execution.created': 'Execução criada', 'execution.started': 'Execução iniciada',
  'execution.succeeded': 'Execução concluída', 'execution.failed': 'Execução falhou', 'execution.cancelled': 'Execução cancelada',
  'evidence.recorded': 'Evidência registrada', 'agent.status.changed': 'Status atualizado', 'agent.instruction.issued': 'Grito do Maestro', 'plan.proposed': 'Plano proposto',
  'plan.edited': 'Plano ajustado', 'plan.applied': 'Plano aplicado', 'plan.rejected': 'Plano rejeitado', 'execution.integrated': 'Entrega integrada'
}
export function App() {
  const projectError = useEventStream()
  const { project, projects, specialists, agents, connections, tasks, executions, evidence, approvals, messages, plans, policy, policyDecisions, events, hydrate } = useAppStore()
  const demoMode = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('demo') ?? ''
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [contextDraft, setContextDraft] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [instructionNotice, setInstructionNotice] = useState<{ agentName: string; impacts: string[] } | null>(null)
  const [maestroChatFeedback, setMaestroChatFeedback] = useState<string | null>(null)
  const [messageAct, setMessageAct] = useState<'request' | 'query' | 'propose' | 'inform'>('inform')
  const [busy, setBusy] = useState(false)
  const [returnView, setReturnView] = useState<AppView>('ade')
  const [leftCollapsed, setLeftCollapsed] = useState(false)
  const [rightCollapsed, setRightCollapsed] = useState(false)
  const [scenePaused, setScenePaused] = useState(false)
  const [scenePage, setScenePage] = useState(0)
  const [activeView, setActiveView] = useState<AppView>(viewFromHash)
  const [selectedAgentId, setSelectedAgentId] = useState<string>('')
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [showTaskForm, setShowTaskForm] = useState(false)
  // G2: a revisão fixa projeto, tarefa, agente selecionado e a implementação no momento em que abre.
  const [reviewTarget, setReviewTarget] = useState<{ projectId: string; taskId: string; agentId: string; executionId?: string } | null>(null)
  const reviewButtonRef = useRef<HTMLButtonElement>(null)
  // G5: o percurso guarda só o pedido visitado e a ordem vista; a fila continua derivada dos eventos.
  const [visit, setVisit] = useState<{ projectId: string; key: string; order: string[]; agentId: string; taskId: string } | null>(null)
  const [requestStatus, setRequestStatus] = useState('')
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
  const [showMaestro, setShowMaestro] = useState(false)
  const [planEditorOpen, setPlanEditorOpen] = useState(false)
  const [maestroGoal, setMaestroGoal] = useState('')
  const [showPolicy, setShowPolicy] = useState(false)
  const [policyDraft, setPolicyDraft] = useState<Record<PolicyAction, PolicyEffect>>({ planning: 'allow', consultation: 'allow', implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' })
  const [autonomyDraft, setAutonomyDraft] = useState<AutonomyMode>('approval')
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    if (typeof window === 'undefined') return false
    let stored: string | null = null
    try { stored = window.localStorage.getItem(onboardingStorageKey) } catch { /* sem storage: mostra a faixa */ }
    return onboardingPending(window.location.search, stored)
  })
  const [limitsDraft, setLimitsDraft] = useState<ResourceLimits>({ timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 })
  const [exportStatus, setExportStatus] = useState<string | null>(null)
  const [codexAvailability, setCodexAvailability] = useState<{ available: boolean; version?: string; error?: string } | null>(null)
  const [runtimeProviders, setRuntimeProviders] = useState<Array<{ provider: import('../../shared/domain').ProviderId; available: boolean; version?: string; error?: string }>>([])
  const [sceneNow, setSceneNow] = useState(() => Date.now())
  useEffect(() => { const timer = window.setInterval(() => setSceneNow(Date.now()), 30000); return () => window.clearInterval(timer) }, [])

  useEffect(() => {
    const demoValue = new URLSearchParams(window.location.search).get('demo')
    if (demoValue !== '6' && demoValue !== '12') return
    hydrate(createDemoOfficeEvents(demoValue === '12' ? 12 : 6))
    setRuntimeProviders([{ provider: 'codex-cli', available: true, version: 'simulada' }, { provider: 'claude-code', available: true, version: 'simulada' }])
    setSelectedTaskId('demo-task-1')
  }, [hydrate])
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
  const pendingPlan = [...plans].reverse().find((plan) => plan.status === 'proposed')
  const planningExecution = [...executions].reverse().find((execution) => execution.kind === 'planning' && ['queued', 'starting', 'running'].includes(execution.status))
  const attention = useMemo(() => projectAttention(events), [events])
  const adeRows = useMemo(() => adeAgentRows(agents, attention, project?.id), [agents, attention, project?.id])
  const selectedRow = adeRows.find((row) => row.id === selectedAgentId)
  const adeSessionView = useMemo(() => adeSession(selectedRow, events, messages), [selectedRow, events, messages])
  const board = useMemo(() => boardFor(tasks), [tasks])
  const review = useMemo(() => reviewTarget && reviewTarget.projectId === project?.id
    ? taskReview({ projectId: project.id, task: tasks.find((item) => item.id === reviewTarget.taskId), executions, evidence, agents }, reviewTarget.executionId)
    : undefined, [reviewTarget, project?.id, tasks, executions, evidence, agents])
  const openReview = () => {
    if (!project || !task) return
    setReviewTarget({ projectId: project.id, taskId: task.id, agentId: selectedAgentId, executionId: latestImplementationId(task, executions, project.id) })
  }
  const closeReview = () => {
    setReviewTarget(null)
    requestAnimationFrame(() => (reviewButtonRef.current ?? document.getElementById('active-task'))?.focus())
  }
  // Trocar projeto, tarefa ou agente invalida a revisão aberta; rascunhos e seleção ficam como estão.
  useEffect(() => {
    if (reviewTarget && (reviewTarget.projectId !== project?.id || reviewTarget.taskId !== selectedTaskId || reviewTarget.agentId !== selectedAgentId)) closeReview()
  })
  const usage = useMemo(() => usageRows(executions), [executions])
  // Abrir o app já mostra quem precisa de você: sem seleção válida, vale o topo da fila do G1.
  useEffect(() => {
    if (adeRows.length && !adeRows.some((row) => row.id === selectedAgentId)) setSelectedAgentId(adeRows[0].id)
  }, [adeRows, selectedAgentId])
  const officeScene = useMemo(() => projectOfficeScene({ agents, tasks, executions, connections, approvals, messages, policy, attention, now: demoMode ? DEMO_NOW : new Date(sceneNow).toISOString(), offlineAgentIds: demoMode === '12' ? ['demo-agent-11'] : [] }), [agents, tasks, executions, connections, approvals, messages, policy, attention, demoMode, sceneNow])
  const selectedOfficeAgent = officeScene.agents.find((agent) => agent.id === selectedAgentId)

  useEffect(() => {
    if (!tasks.length) return
    // Pedido sem tarefa não herda a tarefa mais recente enquanto a visita do G5 durar.
    if (visit && !visit.taskId && !selectedTaskId) return
    if (!tasks.some((item) => item.id === selectedTaskId)) setSelectedTaskId([...tasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0].id)
  }, [selectedTaskId, tasks, visit])

  useEffect(() => {
    const syncView = () => setActiveView(viewFromHash())
    window.addEventListener('hashchange', syncView)
    return () => window.removeEventListener('hashchange', syncView)
  }, [])

  useEffect(() => {
    if (demoMode === '6' || demoMode === '12' || !window.mirante) return
    void window.mirante.codex.providers().then((items) => { setRuntimeProviders(items); setCodexAvailability(items.find((item) => item.provider === 'codex-cli') ?? null) }).catch((error) => {
      const value = error instanceof Error ? error.message : String(error); setCodexAvailability({ available: false, error: value })
    })
  }, [demoMode])

  const selectAgent = (agentId: string) => {
    const row = adeRows.find((item) => item.id === agentId)
    setSelectedAgentId(agentId)
    const agentTaskId = row?.needsYou?.taskId ?? tasks.find((item) => item.assigneeId === agentId && item.status !== 'completed')?.id
    if (agentTaskId) setSelectedTaskId(agentTaskId)
  }
  const focusSelectedAgent = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('.ade-agent.is-selected')?.focus())
  const openOffice = (moveFocus = true) => {
    if (activeView !== 'office') setReturnView(activeView)
    setScenePage(pageOf(adeRows, selectedAgentId))
    navigate('office')
    if (moveFocus) requestAnimationFrame(() => document.querySelector<HTMLElement>('.eixo-hit.is-selected')?.focus())
  }
  // Pelas abas o foco fica na aba (padrão WAI-ARIA); agente, tarefa e sessão vivem no App e não mudam.
  const selectTab = (tab: AppTab) => { if (tab === 'office') openOffice(false); else navigate('ade') }
  const backFromOffice = () => { navigate(returnView); if (returnView === 'ade') focusSelectedAgent() }
  const openSessionFromOffice = (agentId: string) => { selectAgent(agentId); navigate('ade'); focusSelectedAgent() }
  useEffect(() => {
    if (activeView !== 'office') return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') backFromOffice() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const navigate = (view: AppView) => {
    setActiveView(view)
    window.history.replaceState(null, '', `#/${view}`)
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
    if (!currentVisit) visitOrigin.current = { view: activeView, agentId: selectedAgentId, taskId: selectedTaskId, focus: document.activeElement, centerScroll: document.querySelector('.ade-center')?.scrollTop ?? 0 }
    setVisit({ projectId: project.id, key: step.item.key, order: step.order, agentId, taskId: needsYou.taskId ?? '' })
    setSelectedAgentId(agentId)
    setSelectedTaskId(needsYou.taskId ?? '')
    if (activeView !== 'ade') navigate('ade')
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
      const center = document.querySelector('.ade-center')
      if (center) center.scrollTop = origin.centerScroll
      const fallback = origin.view === 'office' ? '.eixo-hit.is-selected' : '.ade-agent.is-selected'
      const target = origin.focus instanceof HTMLElement && origin.focus.isConnected && origin.focus !== document.body ? origin.focus : document.querySelector<HTMLElement>(fallback) ?? document.getElementById('next-request')
      target?.focus()
    }))
  }
  useEffect(() => {
    if (!requestFocus) return
    const frame = requestAnimationFrame(() => {
      const plan = requestFocus.target === 'plan' ? document.getElementById('plan-proposal-title') : null
      const target = plan ?? document.getElementById('ade-request-title')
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
    setRequestStatus(`Pedido não está mais pendente. ${EMPTY_TEXT}.`)
    const active = document.activeElement
    if (!active || active === document.body || !active.isConnected) document.getElementById('next-request')?.focus()
  }
  // Fila mudou com foco ainda pendente: revalida já, antes do quadro do foco.
  useEffect(() => {
    const pending = pendingFocus.current
    const step = pending && revalidatePending(requestItems, pending)
    if (step) redirectPending(step)
  }, [requestItems])
  // Troca manual de projeto, agente, tarefa ou vista encerra o percurso; o próximo F8 recomeça.
  useEffect(() => {
    if (visit && (visit.projectId !== project?.id || visit.agentId !== selectedAgentId || visit.taskId !== selectedTaskId || activeView !== 'ade')) { setVisit(null); visitOrigin.current = null }
  })
  // Decisão confirmada no Event Log tira o pedido da fila: sem salto automático, sem roubar foco.
  useEffect(() => {
    if (!currentVisit || requestItems.some((item) => item.key === currentVisit.key) || announcedGone.current === currentVisit.key) return
    announcedGone.current = currentVisit.key
    setRequestStatus(requestItems.length ? `Pedido não está mais pendente. Restam ${requestItems.length}.` : `Pedido não está mais pendente. ${EMPTY_TEXT}.`)
    if (!document.activeElement || document.activeElement === document.body) requestAnimationFrame(() => document.getElementById('ade-session-title')?.focus())
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const context = { target: event.target instanceof Element ? event.target : null, modalOpen: Boolean(document.querySelector('[aria-modal="true"]')) }
      if (event.key === 'Escape' && currentVisit && activeView === 'ade' && !event.defaultPrevented && focusAllowsShortcut(context)) { event.preventDefault(); restoreOrigin(); return }
      if (!isNextRequestKey(event) || !shortcutViews.includes(activeView) || !focusAllowsShortcut(context)) return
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
    try { await action() } catch (error) { setLaunchError(error instanceof Error ? error.message : String(error)) } finally { setBusy(false) }
  }
  const chooseWorkspace = () => execute(async () => {
    const path = await window.mirante?.workspace.choose()
    if (path) setWorkspace(path)
  })
  const setAgentRuntime = (input: { agentId: string; provider: import('../../shared/domain').ProviderId; model?: string }) => void execute(async () => {
    if (!window.mirante) throw new Error('A seleção de runtime requer o app Electron.')
    await window.mirante.commands.setAgentRuntime(input)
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
  const startDev = () => task && execute(() => runWithCodex(task))
  const startCommandCenterDev = () => {
    const target = (task?.status === 'queued' || task?.status === 'failed' ? task : undefined) ?? readyTasks[0]
    if (!target) return
    if (target.id !== selectedTaskId) setSelectedTaskId(target.id)
    void execute(() => runWithCodex(target))
  }
  const resumeTask = () => task && execute(async () => {
    if (!window.mirante) throw new Error('A retomada requer o app Electron.')
    await window.mirante.codex.resume(task.id)
  })
  const startReadyBatch = () => execute(async () => {
    if (!window.mirante) throw new Error('O dispatch em lote requer o app Electron.')
    const results = await window.mirante.codex.startBatch(readyTasks.map((item) => ({ taskId: item.id, prompt: buildTaskPrompt(item) })))
    // Falha parcial continua visível como erro; as execuções que iniciaram seguem rodando.
    const failed = results.filter((item) => !item.ok).map((item) => `${tasks.find((task) => task.id === item.taskId)?.title ?? item.taskId}: ${item.ok ? '' : item.reason}`)
    if (failed.length) throw new Error(`Não iniciou: ${failed.join(' · ')}`)
  })
  const proposePlanFor = (goal: string) => execute(async () => {
    if (!window.mirante) throw new Error('O Maestro requer o app Electron.')
    await window.mirante.codex.proposePlan(goal)
    setMaestroChatFeedback('O Maestro está analisando o workspace. A proposta aparecerá no Posto de comando.')
  })
  const proposePlan = () => proposePlanFor(maestroGoal)
  const decidePlan = (approved: boolean) => pendingPlan && execute(async () => {
    if (!window.mirante) throw new Error('A decisão do plano requer o app Electron.')
    await window.mirante.commands.decidePlan({ planId: pendingPlan.id, approved, reason: approved ? undefined : 'O plano precisa ser reformulado.' })
    if (!approved) setMaestroGoal(pendingPlan.goal)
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
  const completeOnboarding = (mode: AutonomyMode) => execute(async () => {
    const rules = autonomyRules(mode)
    if (window.mirante) {
      await window.mirante.commands.bootstrap()
      await window.mirante.commands.configurePolicy(rules)
    }
    setAutonomyDraft(mode)
    setPolicyDraft((current) => ({ ...current, ...rules }))
    try { window.localStorage.setItem(onboardingStorageKey, 'complete') } catch { /* private browsing can still finish this session */ }
    setOnboardingOpen(false)
  })
  const exportAudit = () => execute(async () => {
    if (!window.mirante) throw new Error('A exportação requer o app Electron.')
    const result = await window.mirante.commands.exportAudit()
    if (!result.cancelled) setExportStatus(`${result.eventCount ?? 0} eventos exportados para ${result.path}`)
  })
  const consultSquad = () => task && execute(async () => {
    if (!window.mirante) throw new Error('A consulta ao squad requer o app Electron.')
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
  const handleMaestroIntent = (value: string) => {
    const body = value.trim()
    if (!body) return
    const facts = {
      hasPendingPlan: Boolean(pendingPlan),
      hasPendingApproval: Boolean(commandApproval),
      hasActiveExecution: allActiveExecutions.length > 0,
      hasWorkspace: Boolean(workspace ?? project?.workspacePath),
      hasTask: Boolean(task),
      selectedAgentRole: selectedAgent?.role
    }
    const applyUi = (kind: MaestroIntentKind, reply: string, impacts?: string[]) => {
      if (kind === 'set_autonomy') {
        const autonomy = autonomyModeFromMessage(body)
        if (autonomy) {
          setAutonomyDraft(autonomy)
          setPolicyDraft((current) => ({ ...current, ...autonomyRules(autonomy) }))
        }
      }
      if (kind === 'edit_plan') {
        setPlanEditorOpen(true)
        setShowMaestro(true)
      }
      if (kind === 'propose_plan') {
        setMaestroGoal(body)
        setShowMaestro(true)
      }
      if (kind === 'shout' && selectedAgent && impacts) {
        setInstructionNotice({ agentName: selectedAgent.name, impacts })
      }
      setMaestroChatFeedback(reply)
    }
    if (!window.mirante) {
      const resolved = resolveMaestroIntent(body, facts)
      const reply = resolved.kind === 'status' ? formatSquadStatus(officeScene.summary) : resolved.reply
      applyUi(resolved.kind, reply)
      return reply
    }
    return execute(async () => {
      const result = await window.mirante!.commands.recordMaestroIntent({
        body, taskId: task?.id, selectedAgentId: selectedAgent && selectedAgent.role !== 'human' ? selectedAgent.id : undefined
      })
      applyUi(result.kind, result.reply, result.impacts)
    })
  }
  const cancelRun = () => activeExecutions.length && execute(async () => {
    if (!window.mirante) throw new Error('A execução requer o app Electron.')
    await Promise.all(activeExecutions.map((execution) => window.mirante!.codex.cancel(execution.id)))
  })
  const decideApprovalFor = (approvalId: string, approved: boolean) => execute(async () => {
    if (!window.mirante) throw new Error('A aprovação requer o app Electron.')
    await window.mirante.commands.decideApproval({
      approvalId,
      approved,
      reason: approved ? undefined : 'A entrega precisa de ajustes antes da aprovação.'
    })
  })
  const decideApproval = (approved: boolean) => pendingApproval ? decideApprovalFor(pendingApproval.id, approved) : undefined
  const decideCommandApproval = (approved: boolean) => commandApproval ? decideApprovalFor(commandApproval.id, approved) : undefined

  const projectName = project?.name ?? 'Mirante Sabiá'
  const projectGoal = project?.goal ?? 'Projeto local · aguardando missão'
  const headerDetail = leftCollapsed && project?.workspacePath ? project.workspacePath : projectGoal
  const taskStatus = task?.status.replace('_', ' ') ?? 'sincronizando'
  const statusText = !task ? 'Sincronizando eventos' : task.status === 'queued' ? 'Pronto para executar' : task.status === 'in_progress' ? 'Dev em execução' : task.status === 'in_review' ? (reviewExecution?.status === 'succeeded' ? 'Revisão concluída' : 'Reviewer analisando') : task.status === 'awaiting_human' ? 'Sua aprovação é necessária' : task.status === 'completed' ? 'Entrega aprovada' : 'Execução encerrada — tente novamente'
  const workspacePath = workspace ?? project?.workspacePath
  const setupAction = nextOperatorAction({
    hasBridge: Boolean(window.mirante),
    demoMode: demoMode === '6' || demoMode === '12',
    codexAvailable: demoMode === '6' || demoMode === '12' ? true : (codexAvailability?.available),
    claudeAvailable: demoMode === '6' || demoMode === '12' ? true : runtimeProviders.find((item) => item.provider === 'claude-code')?.available,
    usedProviders: agents.filter((agent) => agent.runtime !== 'human' && agent.runtime !== 'unsupported').map((agent) => agent.runtime as import('../../shared/domain').ProviderId),
    workspaceReady: Boolean(workspacePath),
    taskCount: tasks.length,
    focusedTaskStatus: task?.status
  })
  const recovery = task ? getRecoverySummary(task, executions, evidence, Boolean(workspacePath)) : undefined
  const taskForm = showTaskForm && <section className="task-create panel" aria-label="Nova missão">
    <div className="panel-title"><span>Nova missão</span><small>hot desk criada quando a execução começar</small></div>
    <div className="task-form-grid">
      <label>Título<input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Ex.: Criar página de login" /></label>
      <label>Objetivo<textarea value={taskObjective} onChange={(event) => setTaskObjective(event.target.value)} rows={2} placeholder="Descreva o resultado esperado" /></label>
      <label>Responsável<select value={taskAssigneeId} onChange={(event) => setTaskAssigneeId(event.target.value)}><option value="">Maestro delega via Canvas</option>{developers.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>
      <label>Escopo opcional<input value={taskScope} onChange={(event) => setTaskScope(event.target.value)} placeholder="Pastas, arquivos ou limites" /></label>
      <label className="wide-field">Critérios de aceite<textarea value={taskCriteria} onChange={(event) => setTaskCriteria(event.target.value)} rows={3} placeholder={'Um critério por linha\nBuild passa\nFluxo principal testado'} /></label>
      {tasks.length > 0 && <fieldset className="dependency-picker wide-field"><legend>Depende de</legend><p>A missão ficará bloqueada até todas as selecionadas serem aprovadas.</p><div>{tasks.map((candidate) => <label key={candidate.id} className={taskDependencyIds.includes(candidate.id) ? 'selected' : ''}><input type="checkbox" checked={taskDependencyIds.includes(candidate.id)} onChange={() => toggleTaskDependency(candidate.id)} /><span>{candidate.title}</span><small>{candidate.status.replace('_', ' ')}</small></label>)}</div></fieldset>}
      <div className="task-form-actions"><button className="secondary" onClick={() => setShowTaskForm(false)}>Cancelar</button><button disabled={busy || !taskTitle.trim() || !taskObjective.trim() || !taskCriteria.trim()} onClick={() => void createTask()}>Criar missão</button></div>
    </div>
  </section>

  const maestroChat = <MaestroChat messages={messages} feedback={maestroChatFeedback ?? undefined} busy={busy} hasWorkspace={Boolean(workspacePath)} hasPendingPlan={Boolean(pendingPlan)} hasActiveExecution={allActiveExecutions.length > 0} selectedTarget={selectedAgent && selectedAgent.role !== 'maestro' ? { name: selectedAgent.name, task: task?.title } : undefined} onIntent={handleMaestroIntent} />

  const maestroPanel = (showMaestro || pendingPlan || planningExecution) && <section className="maestro-planner panel">
    <div className="panel-title"><span>Maestro / Planejamento</span><small>{planningExecution ? 'analisando o workspace' : pendingPlan ? 'aguardando sua decisão' : 'nenhuma mudança será aplicada sem aprovação'}</small></div>
    {!pendingPlan && <div className="maestro-prompt"><label>Objetivo para decompor<textarea rows={3} value={maestroGoal} onChange={(event) => setMaestroGoal(event.target.value)} placeholder="Descreva o resultado que o squad deve entregar" /></label><button disabled={busy || Boolean(planningExecution) || !workspacePath || !maestroGoal.trim()} onClick={() => void proposePlan()}>{planningExecution ? 'Maestro planejando…' : 'Gerar proposta de squad e DAG'}</button></div>}
    {pendingPlan && (planEditorOpen ? <PlanEditor plan={pendingPlan} busy={busy} onCancel={() => setPlanEditorOpen(false)} onSave={editPlan} /> : <div className="plan-proposal"><div className="plan-summary"><span>Proposta persistida</span><h3 id="plan-proposal-title" className="plan-proposal-title" tabIndex={-1}>{pendingPlan.summary}</h3><p>{pendingPlan.goal}</p>{pendingPlan.impactSummary && <div className="plan-impact-warning"><strong>Última revisão registrada</strong><ul>{pendingPlan.impactSummary.map((impact) => <li key={impact}>{impact}</li>)}</ul></div>}</div><div className="plan-columns"><div><h4>Especialistas ({pendingPlan.specialists.length})</h4>{pendingPlan.specialists.map((specialist) => <article key={specialist.key}><strong>{specialist.name}</strong><small>{specialist.role}</small><p>{specialist.mission}</p></article>)}</div><div><h4>DAG ({pendingPlan.tasks.length} tarefas)</h4>{pendingPlan.tasks.map((proposed) => <article key={proposed.key}><strong>{proposed.title}</strong><small>{proposed.dependencyKeys.length ? 'depende de ' + proposed.dependencyKeys.join(', ') : 'pronta no início'}</small><p>{proposed.objective}</p></article>)}</div></div><div className="plan-actions"><button className="secondary" disabled={busy} onClick={() => setPlanEditorOpen(true)}>Editar proposta</button><button className="secondary" disabled={busy} onClick={() => void decidePlan(false)}>Rejeitar plano</button><button disabled={busy} onClick={() => void decidePlan(true)}>Aplicar squad e DAG</button></div></div>)}
  </section>

  const projectConfiguration = showProjectForm && <section className="project-config panel"><div className="panel-title"><span>Identidade do projeto</span><small>contexto-base do squad</small></div><div className="project-form-grid"><label>Nome<input value={projectNameDraft} onChange={(event) => setProjectNameDraft(event.target.value)} /></label><label>Objetivo do projeto<textarea rows={2} value={projectGoalDraft} onChange={(event) => setProjectGoalDraft(event.target.value)} /></label><div className="task-form-actions"><button className="secondary" onClick={() => setShowProjectForm(false)}>Cancelar</button><button disabled={busy || !projectNameDraft.trim() || !projectGoalDraft.trim()} onClick={() => void configureProject()}>Salvar projeto</button></div></div></section>

  const policyConfiguration = showPolicy && <section className="policy-panel panel">
    <div className="panel-title"><span>Governança do projeto</span><small>{policyDecisions.length} decisões auditadas</small></div>
    <div className="autonomy-setting"><label htmlFor="autonomy-mode"><span>Modo de autonomia do Maestro</span><select id="autonomy-mode" value={autonomyDraft} onChange={(event) => { const mode = event.target.value as AutonomyMode; setAutonomyDraft(mode); setPolicyDraft((current) => ({ ...current, ...autonomyRules(mode) })) }}><option value="autonomous">Executar sozinho</option><option value="approval">Sempre pedir minha aprovação</option></select></label><p>{autonomyDraft === 'autonomous' ? 'O Maestro pode planejar, delegar e integrar sem interromper o fluxo.' : 'O Maestro prepara cada avanço e aguarda sua confirmação antes de executar.'}</p></div>
    <div className="policy-grid">{([['planning', 'Planejamento do Maestro'], ['consultation', 'Consultas somente leitura'], ['implementation', 'Implementação individual'], ['batch_dispatch', 'Dispatch em lote'], ['integration', 'Integração no projeto'], ['plan_apply', 'Aplicação de plano']] as Array<[PolicyAction, string]>).map(([action, label]) => <label key={action}><span>{label}</span><select value={policyDraft[action]} onChange={(event) => { const effect = event.target.value as PolicyEffect; setPolicyDraft((current) => ({ ...current, [action]: effect })); if (action === 'implementation') setAutonomyDraft(effect === 'allow' ? 'autonomous' : 'approval') }}><option value="allow">Permitir</option><option value="ask">Pedir confirmação</option><option value="deny">Bloquear</option></select></label>)}</div>
    <div className="resource-limits"><div><span>Limites de execução</span><small>aplicados antes de iniciar agentes</small></div><label>Timeout (min)<input type="number" min="1" max="240" value={limitsDraft.timeoutMinutes} onChange={(event) => setLimitsDraft((current) => ({ ...current, timeoutMinutes: Number(event.target.value) }))} /></label><label>Execuções simultâneas<input type="number" min="1" max="20" value={limitsDraft.maxConcurrentExecutions} onChange={(event) => setLimitsDraft((current) => ({ ...current, maxConcurrentExecutions: Number(event.target.value) }))} /></label><label>Falhas para abrir breaker<input type="number" min="1" max="20" value={limitsDraft.consecutiveFailureLimit} onChange={(event) => setLimitsDraft((current) => ({ ...current, consecutiveFailureLimit: Number(event.target.value) }))} /></label></div>
    {policyDecisions.some((decision) => !decision.allowed && decision.reason.includes('Circuit breaker')) && <p className="breaker-status">Circuit breaker aberto — corrija a causa antes de aumentar o limite.</p>}
    <div className="plan-actions"><button className="secondary" onClick={() => setShowPolicy(false)}>Fechar</button><button disabled={busy} onClick={() => void savePolicy()}>Salvar política</button></div>
  </section>

  const recoveryPanel = recovery && <section className="recovery-center panel" aria-label="Retomada operacional"><div className="recovery-signal"><span>Retomada operacional</span><strong>{recovery.title}</strong><small>{task?.title}</small></div><div className="recovery-explanation"><p>{recovery.reason}</p><small>{recovery.detail}</small><ul>{recovery.preserved.map((item) => <li key={item}>{item}</li>)}</ul></div><div className="recovery-actions"><button className="secondary" disabled={busy} onClick={() => { setShowTaskForm(true); setTaskTitle((task?.title ?? 'Missão') + ' — alternativa'); setTaskObjective(task?.objective ?? ''); setTaskCriteria(task?.acceptanceCriteria.join('\n') ?? '') }}>Abrir nova missão</button><button disabled={busy || Boolean(activeConsultations.length)} onClick={() => void (workspacePath ? (recovery.canResume ? resumeTask() : startDev()) : chooseWorkspace())}>{recovery.actionLabel}</button></div></section>

  const commandCenter = <div className="ade-command">
      <MaestroCommandCenter
        summary={officeScene.summary}
        projectGoal={projectGoal}
        pendingPlan={pendingPlan}
        planning={Boolean(planningExecution)}
        pendingApproval={commandApproval ? { title: commandApprovalTask?.title ?? 'Entrega em aprovação', count: pendingApprovals.length } : undefined}
        busy={busy}
        workspaceReady={Boolean(workspacePath)}
        setupAction={setupAction}
        onChooseWorkspace={() => void chooseWorkspace()}
        onStartDev={() => void startCommandCenterDev()}
        onOpenSettings={() => navigate('settings')}
        onSelectMaestro={() => setSelectedAgentId('maestro')}
        onOpenPlanner={() => { setSelectedAgentId('maestro'); setMaestroGoal(projectGoal); setShowMaestro(true) }}
        onOpenTask={() => { setSelectedAgentId('maestro'); setShowTaskForm(true) }}
        onDecidePlan={(approved) => void decidePlan(approved)}
        onDecideApproval={(approved) => { if (commandApprovalTask) setSelectedTaskId(commandApprovalTask.id); void decideCommandApproval(approved) }}
      />
  </div>
  const focusedTask = <>
      {!task && <p className="task-review-empty">Escolha uma tarefa para revisar</p>}
      {task && <section className="focused-task">
        <div><span>Tarefa em foco</span><strong>{taskStatus}</strong></div><h3>{task.title}</h3><p>{statusText}</p>
        <button type="button" ref={reviewButtonRef} className="secondary full-action" aria-haspopup="dialog" onClick={openReview}>Revisar tarefa</button>
        {(task.status === 'queued' || task.status === 'failed') && <div className="task-runtime-actions"><button className="secondary" disabled={busy} onClick={() => void chooseWorkspace()}>{workspacePath ? 'Trocar workspace' : 'Escolher workspace'}</button><button disabled={busy || !workspacePath || Boolean(activeConsultations.length)} onClick={() => void startDev()}>Executar Dev</button></div>}
        {activeExecution && <button className="secondary full-action" disabled={busy} onClick={() => void cancelRun()}>Cancelar {activeExecutions.length > 1 ? activeExecutions.length + ' execuções' : 'execução'}</button>}
        {task.status === 'awaiting_human' && pendingApproval && <div className="approval-actions"><button disabled={busy} onClick={() => void decideApproval(true)}>Aprovar entrega</button><button className="secondary" disabled={busy} onClick={() => void decideApproval(false)}>Solicitar ajustes</button></div>}
        {task.status === 'completed' && <div className="complete">Entrega concluída e aprovada</div>}
      </section>}
  </>
  const agentTools = <>
      {instructionNotice && <div className="instruction-impact-notice" role="status"><strong>Grito registrado para {instructionNotice.agentName}</strong><ul>{instructionNotice.impacts.map((impact) => <li key={impact}>{impact}</li>)}</ul></div>}
      {selectedAgent && selectedAgent.runtime !== 'human' && selectedAgent.role !== 'maestro' && task && <div className="message-composer office-message"><div className="message-composer-heading"><label htmlFor="agent-message">Dar um grito em {selectedAgent.name}</label></div><textarea id="agent-message" value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} placeholder="A instrução aparece no escritório e fica no Event Log" rows={2} /><button className="secondary" disabled={busy || !messageDraft.trim()} onClick={() => void sendMessage()}>Dar grito</button></div>}
      {task && <details className="office-context"><summary>Contexto e consulta</summary><div className="context-composer"><div className="context-heading"><label htmlFor="shared-context">Contexto para o squad</label><button className="text-action" disabled={busy} onClick={() => void compactMemory()}>Condensar memória</button></div><textarea id="shared-context" value={contextDraft} onChange={(event) => setContextDraft(event.target.value)} placeholder="Decisões e restrições verificáveis" rows={3} /><button className="secondary" disabled={busy || !contextDraft.trim()} onClick={() => void shareContext()}>Compartilhar contexto</button></div>{consultants.length > 0 && (task.status === 'queued' || task.status === 'failed') && <div className="consultation-composer"><div><strong>Consultar squad</strong><small>{activeConsultations.length ? activeConsultations.length + ' em andamento' : 'somente leitura'}</small></div><div className="consultant-picker">{consultants.map((agent) => <label key={agent.id} className={consultantIds.includes(agent.id) ? 'selected' : ''}><input type="checkbox" checked={consultantIds.includes(agent.id)} onChange={() => toggleConsultant(agent.id)} /><span>{agent.name}</span><small>{agent.role}</small></label>)}</div><button className="secondary" disabled={busy || !workspacePath || !consultantIds.length || Boolean(activeConsultations.length)} onClick={() => void consultSquad()}>Consultar especialistas</button></div>}</details>}
    {selectedAgent && selectedAgent.runtime !== 'human' && <details className="office-context"><summary>Detalhes do agente</summary><Inspector agentId={selectedAgentId} taskId={selectedOfficeAgent?.taskId} providers={runtimeProviders} onSetRuntime={setAgentRuntime} /></details>}
  </>

  const operationsBoard = <Operations selectedTaskId={task?.id} onSelectTask={setSelectedTaskId} onDispatchBatch={() => void startReadyBatch()} busy={busy} workspaceReady={Boolean(workspacePath)} />
  const activityTimeline = <section className="activity-timeline panel"><div className="panel-title"><span>Activity / Event Log</span><small>{events.length} eventos persistidos</small></div><ol>{events.length ? [...events].reverse().map((event) => <li key={event.id}><span className="event-signal" /><div><b>{labels[event.type] ?? event.type}</b><small>{new Date(event.occurredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {event.actorId}</small></div><code>{event.correlationId}</code></li>) : <li className="empty">Aguardando eventos persistidos do Main.</li>}</ol></section>
  const settingsSummary = <section className="settings-summary panel"><div><span>Workspace</span><strong>{workspacePath ?? 'Não selecionado'}</strong><button className="text-action" onClick={() => void chooseWorkspace()}>Selecionar workspace</button><span>Runtimes registrados</span>{runtimeProviderRows(runtimeProviders, { ...project?.runtimeProfiles, ...(project?.runtimeProfile ? { 'codex-cli': project.runtimeProfile } : {}) }).map((item) => { const profile = item.profile; const status = item.status; return <article key={item.provider}><strong>{item.label} · {status}</strong>{item.version && <small>Versão {item.version}</small>}<small>{item.error ?? 'CLI disponível e autenticado.'}</small><small>Perfil pessoal: {profile ?? 'não declarado'}</small><button className="text-action" disabled={busy || !workspacePath || !item.canDeclare} onClick={() => void execute(async () => { if (!window.mirante) throw new Error('Requer o app Electron.'); await window.mirante.commands.selectRuntimePersonalProfile(item.provider) })}>Declarar perfil pessoal</button></article>})}<small>A presença do CLI e o status de login não provam que a conta é pessoal. Declare somente perfis pessoais ou de teste.</small></div><div><span>Squad</span><strong>{agents.filter((agent) => agent.role !== 'human').length} agentes operacionais</strong><small>{connections.length} conexões · {specialists.length} versões registradas</small></div><div><span>Auditoria</span><strong>{events.length} eventos</strong><small>{exportStatus ?? 'Pronta para exportação'}</small></div></section>

  const needsYou = selectedRow?.needsYou
  const needsYouActions = needsYou?.action === 'decide' && needsYou.approvalId ? <div>
      <button type="button" className="ade-primary" disabled={busy} onClick={() => void decideApprovalFor(needsYou.approvalId!, true)}>Aprovar entrega</button>
      <button type="button" disabled={busy} onClick={() => void decideApprovalFor(needsYou.approvalId!, false)}>Pedir ajustes</button>
    </div>
    : needsYou?.action === 'view_error' ? <div><button type="button" onClick={() => navigate('activity')}>Ver o erro na atividade</button></div>
    : needsYou?.action === 'open_settings' ? <div><button type="button" onClick={() => session.openSettings()}>Abrir configurações</button></div>
    : undefined

  const session: OperatorSessionValue = {
    busy, launchError, clearLaunchError: () => setLaunchError(null),
    projectName, projectGoal, tasks, selectedTaskId, setSelectedTaskId, navigate,
    openSettings: () => { if (policy) { setPolicyDraft(policy.rules); if (policy.limits) setLimitsDraft(policy.limits) }; setShowPolicy(true); navigate('settings') },
    recoveryPanel, maestroPanel, maestroChat, taskForm, projectConfiguration, policyConfiguration,
    operationsBoard, activityTimeline, settingsSummary,
    showTaskForm, showPolicy, openPolicy, openProjectForm, exportAudit: () => void exportAudit(),
    toggleTaskForm: () => setShowTaskForm((value) => !value)
  }

  return <OperatorSessionProvider value={session}>
    <main className="app-shell">
    {(demoMode === '6' || demoMode === '12') && <div role="status" className="demo-runtime-banner">DEMONSTRAÇÃO FICTÍCIA · Codex e Claude Code simulados · nenhum CLI será executado</div>}
    <header className="app-shell-header" inert={Boolean(review) || undefined}>
      <div className="app-brand">
        <img src={guara} width="32" height="32" alt=""
          onError={({ currentTarget }) => { currentTarget.hidden = true }}
          onLoad={({ currentTarget }) => {
            currentTarget.hidden = currentTarget.naturalWidth !== 32 || currentTarget.naturalHeight !== 32
          }} />
        <div>
          <h1>Mirante Sabiá</h1>
          <p>{project && projectName !== 'Mirante Sabiá' && <>{projectName} · </>}{headerDetail}</p>
        </div>
      </div>
      <AppTabs activeView={activeView} onSelectTab={selectTab} onOpenActivity={() => navigate('activity')} onOpenSettings={() => session.openSettings()} />
      {shortcutViews.includes(activeView) && <div className="next-request-bar" style={paletteCssVariables}>
        <button type="button" id="next-request" className="next-request" aria-label="Próximo pedido" aria-keyshortcuts="F8" onClick={goNextRequest}>Próximo pedido · F8</button>
        <p className="next-request-status" role="status">{requestStatus}</p>
      </div>}
      <div className="header-task-switcher"><label htmlFor="active-task">Tarefa em foco</label><select id="active-task" value={selectedTaskId} onChange={(event) => setSelectedTaskId(event.target.value)}><option value="">{tasks.length ? 'Selecione uma tarefa' : 'Nenhuma tarefa criada'}</option>{tasks.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.status.replace('_', ' ')}</option>)}</select></div>
    </header>
    {onboardingOpen && <WelcomeOnboarding busy={busy} onComplete={(mode) => void completeOnboarding(mode)} onDismiss={() => setOnboardingOpen(false)} />}

    {projectError && <div className="global-error" role="alert">{projectError}</div>}
    {launchError && <div className="global-error" role="alert"><strong>Ação não concluída</strong><span>{launchError}</span><button type="button" className="text-action" onClick={() => setLaunchError(null)}>Fechar</button></div>}
    {selectedTab(activeView) && <div inert={Boolean(review) || undefined} role="tabpanel" id={tabPanelId} aria-labelledby={tabId(selectedTab(activeView)!)} className="app-tab-panel">
    {activeView === 'ade' && <AdeShell
      projects={projects} activeProjectId={project?.id}
      projectPicker={project && typeof window !== 'undefined' && window.mirante?.projects && !isDemoSearch(window.location.search)
        ? <ProjectPicker activeId={project.id} busy={busy} /> : undefined}
      rows={adeRows} selectedAgentId={selectedAgentId} onSelectAgent={selectAgent}
      session={adeSessionView} needsYouActions={needsYouActions}
      requestPosition={visitPosition >= 0 && currentVisit?.agentId === selectedAgentId ? `${visitPosition + 1} de ${requestItems.length}` : undefined}
      sessionExtras={<>{recoveryPanel}{selectedAgent?.role === 'maestro' && maestroChat}{agentTools}
        {maestroPanel && <section className="ade-plan"><h3>Plano do projeto</h3>{maestroPanel}</section>}</>}
      terminal={<TerminalPanel bridge={typeof window === 'undefined' ? undefined : window.mirante?.terminal} demo={Boolean(demoMode)}
        agentId={selectedAgentId} agentName={selectedAgent?.name} executions={executions} projectPath={workspacePath ?? undefined} />}
      board={board} selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId}
      tasksExtras={<>{commandCenter}{focusedTask}<button type="button" aria-expanded={showTaskForm} onClick={() => setShowTaskForm((value) => !value)}>{showTaskForm ? 'Fechar nova tarefa' : 'Nova tarefa'}</button>{taskForm}</>}
      usage={usage}
      leftCollapsed={leftCollapsed} rightCollapsed={rightCollapsed}
      onToggleLeft={() => setLeftCollapsed((value) => !value)} onToggleRight={() => setRightCollapsed((value) => !value)}
      onOpenOffice={() => openOffice()}
    />}
    {activeView === 'office' && <EixoScene
      projectName={projectName} rows={adeRows} board={board} agentNames={Object.fromEntries(agents.map((agent) => [agent.id, agent.name]))}
      selectedAgentId={selectedAgentId} page={scenePage} paused={scenePaused} demo={demoMode === '6' || demoMode === '12'}
      onOpenSession={openSessionFromOffice} onPage={setScenePage} onTogglePause={() => setScenePaused((value) => !value)} onBack={backFromOffice}
    />}
    </div>}
    {activeView === 'activity' && <ActivityPage />}
    {activeView === 'settings' && <SettingsPage />}
    {review && <TaskReviewDialog review={review} onClose={closeReview} />}
  </main>
  </OperatorSessionProvider>
}
