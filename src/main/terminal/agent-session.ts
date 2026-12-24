import { randomUUID } from 'node:crypto'
import { isAbsolute, normalize } from 'node:path'
import { TerminalRequestError, type KnownWorktree, type TerminalSessions } from './terminal-sessions'
import { projectEvents } from '../../core/projector'
import type { AgentSessionItem, DomainEvent, SessionActivity, SessionAgent, TerminalOpenRequest, WaitingKind } from '../../shared/domain'
import { claudeStatusSettings } from './claude-status-hooks'
export type { AgentSessionItem, SessionAgent, TerminalOpenRequest } from '../../shared/domain'

export interface AgentEvent { type: string; projectId?: string; payload: unknown; occurredAt?: string }

/** Nome de modelo, sem espaço e sem começar com hífen: nunca vira outra opção da ferramenta. */
const MODEL = /^[A-Za-z0-9][^\s]{0,119}$/

export function agentCommand(agent: SessionAgent, mode: { kind: 'new'; conversationId: string } | { kind: 'resume'; conversationId?: string }, extra?: { settings?: string; model?: string }): string[] {
  // Conversa retomada já tem o modelo dela.
  const model = mode.kind === 'new' && extra?.model && MODEL.test(extra.model) ? ['--model', extra.model] : []
  const settings = agent === 'claude-code' && extra?.settings ? ['--settings', extra.settings] : []
  if (agent === 'claude-code') {
    if (mode.kind === 'new') return [...settings, ...model, '--session-id', mode.conversationId]
    return mode.conversationId ? [...settings, '--resume', mode.conversationId] : [...settings, '--resume']
  }
  if (agent === 'cursor-agent') {
    if (mode.kind === 'new') return model
    return mode.conversationId ? ['--resume', mode.conversationId] : ['--resume']
  }
  if (mode.kind === 'new') return model
  return mode.conversationId ? ['resume', mode.conversationId] : ['resume']
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const WORKTREE_ID = /^[\w.-]{1,128}$/
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const isAgent = (value: unknown): value is SessionAgent => value === 'claude-code' || value === 'codex-cli' || value === 'cursor-agent'
const agentMissing = (agent: SessionAgent) => agent === 'claude-code' ? 'Claude Code não encontrado.' : agent === 'cursor-agent' ? 'Cursor CLI não encontrado.' : 'Codex não encontrado.'

function parseRequest(input: unknown): TerminalOpenRequest {
  if (!isRecord(input)) throw new TerminalRequestError('pedido inválido')
  const keys = Object.keys(input).sort().join(',')
  if (keys === 'worktreeId') {
    if (typeof input.worktreeId !== 'string' || !WORKTREE_ID.test(input.worktreeId) || input.worktreeId.includes('..')) throw new TerminalRequestError('pasta de trabalho inválida')
    return { worktreeId: input.worktreeId }
  }
  if (keys === 'agent,worktreeId' || keys === 'agent,agentId,worktreeId') {
    if (typeof input.worktreeId !== 'string' || !WORKTREE_ID.test(input.worktreeId) || input.worktreeId.includes('..')) throw new TerminalRequestError('pasta de trabalho inválida')
    if (!isAgent(input.agent)) throw new TerminalRequestError('agente inválido')
    if ('agentId' in input && (typeof input.agentId !== 'string' || !input.agentId || input.agentId.length > 300)) throw new TerminalRequestError('agente inválido')
    return { worktreeId: input.worktreeId, agent: input.agent, ...(typeof input.agentId === 'string' ? { agentId: input.agentId } : {}) }
  }
  if (keys === 'resumeSessionId') {
    if (typeof input.resumeSessionId !== 'string' || !input.resumeSessionId || input.resumeSessionId.length > 200) throw new TerminalRequestError('sessão inválida')
    return { resumeSessionId: input.resumeSessionId }
  }
  if (keys === 'executionId') {
    if (typeof input.executionId !== 'string' || !UUID.test(input.executionId)) throw new TerminalRequestError('execução inválida')
    return { executionId: input.executionId }
  }
  throw new TerminalRequestError('pedido de terminal inválido')
}

interface OpenedAgentSession {
  sessionId: string
  agent: SessionAgent
  conversationId: string
  worktreeId: string
  folder: string
  openedAt: string
  resumeThreadId?: string
  executionId?: string
  activity?: SessionActivity
  waitingKind?: WaitingKind
  activitySince?: string
}

export interface AgentSessionServiceDeps {
  terminal: TerminalSessions
  projectId: () => string
  worktrees: () => KnownWorktree[]
  exists: (path: string) => boolean
  resolveExecutable: (agent: SessionAgent) => string | undefined | Promise<string | undefined>
  listEvents: (projectId: string) => Promise<AgentEvent[]>
  newConversationId?: () => string
  statusGateway?: { openStatus(sessionId: string): { token: string; url: string }; closeStatus(sessionId: string): void }
  now?: () => string
}

export function createAgentSessionService(deps: AgentSessionServiceDeps) {
  async function executable(agent: SessionAgent): Promise<string> {
    const command = await deps.resolveExecutable(agent)
    if (!command || !isAbsolute(command)) throw new TerminalRequestError(agentMissing(agent))
    return command
  }

  function worktree(worktreeId: string): KnownWorktree {
    const found = deps.worktrees().find((item) => item.id === worktreeId)
    if (!found || !isAbsolute(found.path) || normalize(found.path) !== found.path || !deps.exists(found.path)) throw new TerminalRequestError('A pasta de trabalho não existe mais.')
    return found
  }

  /** Modelo do agente aberto na tela, só quando a ferramenta pedida é a dele. */
  async function modelOf(projectId: string, agent: SessionAgent, agentId?: string): Promise<string | undefined> {
    if (!agentId) return undefined
    const member = projectEvents(await deps.listEvents(projectId) as DomainEvent[]).agents[agentId]
    return member?.runtime === agent ? member.model : undefined
  }

  async function openedSessions(projectId: string): Promise<OpenedAgentSession[]> {
    const events = await deps.listEvents(projectId)
    const activityBySession = new Map<string, { activity: SessionActivity; waitingKind?: WaitingKind; activitySince: string }>()
    for (const event of events) {
      if (event.projectId && event.projectId !== projectId || !isRecord(event.payload)) continue
      const payload = event.payload
      if (event.type === 'terminal.activity.changed' && typeof payload.sessionId === 'string' && typeof payload.at === 'string' &&
        ['working', 'waiting', 'turn_done', 'closed'].includes(String(payload.state)) &&
        (payload.kind === undefined || ['permission', 'question', 'auth'].includes(String(payload.kind)))) {
        const previous = activityBySession.get(payload.sessionId)
        if (!previous || Date.parse(payload.at) >= Date.parse(previous.activitySince)) {
          const activity = payload.state as SessionActivity
          activityBySession.set(payload.sessionId, { activity, ...(activity === 'waiting' && payload.kind ? { waitingKind: payload.kind as WaitingKind } : {}), activitySince: payload.at })
        }
      } else if (event.type === 'terminal.closed' && typeof payload.sessionId === 'string' && typeof payload.closedAt === 'string') {
        const previous = activityBySession.get(payload.sessionId)
        if (!previous || Date.parse(payload.closedAt) >= Date.parse(previous.activitySince)) {
          activityBySession.set(payload.sessionId, { activity: 'closed', activitySince: payload.closedAt })
        }
      }
    }
    return events.flatMap((event) => {
      if (event.projectId && event.projectId !== projectId) return []
      if (event.type !== 'terminal.opened' || !isRecord(event.payload)) return []
      const payload = event.payload
      const openedAt = typeof payload.openedAt === 'string' ? payload.openedAt : event.occurredAt
      if (typeof payload.sessionId !== 'string' || !payload.sessionId || typeof payload.worktreeId !== 'string' || !isAgent(payload.agent) || typeof payload.conversationId !== 'string' || !UUID.test(payload.conversationId) || typeof payload.path !== 'string' || !isAbsolute(payload.path) || !openedAt) return []
      const activity = activityBySession.get(payload.sessionId)
      return [{ sessionId: payload.sessionId, agent: payload.agent, conversationId: payload.conversationId, worktreeId: payload.worktreeId, folder: payload.path, openedAt,
        ...(activity ? { activity: activity.activity, ...(activity.waitingKind ? { waitingKind: activity.waitingKind } : {}), activitySince: activity.activitySince } : {}),
        ...(typeof payload.providerThreadId === 'string' && payload.providerThreadId ? { resumeThreadId: payload.providerThreadId } : {}),
        ...(typeof payload.executionId === 'string' && UUID.test(payload.executionId) ? { executionId: payload.executionId } : {}) }]
    })
  }

  async function executionToContinue(executionId: string): Promise<{ agent: SessionAgent; worktree: KnownWorktree; threadId: string }> {
    const projectId = deps.projectId()
    const events = await deps.listEvents(projectId)
    const state = projectEvents(events as unknown as DomainEvent[])
    const execution = state.executions[executionId]
    const task = execution?.projectId === projectId ? state.tasks[execution.taskId] : undefined
    if (!execution || !task || task.projectId !== projectId) throw new TerminalRequestError('execução não encontrada neste projeto')
    if (execution.kind !== 'implementation' || !['failed', 'timed_out', 'cancelled'].includes(execution.status)) throw new TerminalRequestError('Esta execução não pode continuar no terminal.')
    if (task.executionIds.at(-1) !== execution.id) throw new TerminalRequestError('Só a execução mais recente da tarefa pode continuar no terminal.')
    if (!execution.providerThreadId) throw new TerminalRequestError('A conversa da execução não está disponível para retomada.')
    if (Object.values(state.executions).some((item) => item.taskId === task.id && ['queued', 'starting', 'running'].includes(item.status))) throw new TerminalRequestError('A tarefa tem uma execução ativa.')
    if (deps.terminal.liveAgentSessions(projectId).some((item) => item.executionId && item.executionId !== execution.id && state.executions[item.executionId]?.taskId === task.id)) throw new TerminalRequestError('Encerre a sessão do terminal antes de devolver ao Dev.')
    if (execution.isolation !== 'git_worktree' || !execution.workspacePath || !isAbsolute(execution.workspacePath) || normalize(execution.workspacePath) !== execution.workspacePath || !deps.exists(execution.workspacePath)) {
      throw new TerminalRequestError('A pasta própria desta execução não existe mais.')
    }
    const worktree = deps.worktrees().find((item) => item.path === execution.workspacePath && isAbsolute(item.path) && normalize(item.path) === item.path)
    if (!worktree) throw new TerminalRequestError('A pasta própria desta execução não existe mais.')
    const agent: SessionAgent | undefined = execution.provider === 'claude-code' || execution.provider === 'codex-cli' || execution.provider === 'cursor-agent' ? execution.provider : undefined
    if (!agent) throw new TerminalRequestError('Este agente não pode continuar no terminal.')
    return { agent, worktree, threadId: execution.providerThreadId }
  }

  async function canContinue(executionId: string): Promise<{ allowed: boolean; reason?: string }> {
    try {
      const candidate = await executionToContinue(executionId)
      await executable(candidate.agent)
      return { allowed: true }
    } catch (error) {
      return { allowed: false, reason: error instanceof Error ? error.message : String(error) }
    }
  }

  async function continueExecution(executionId: string): Promise<{ sessionId: string; reused: boolean }> {
    const candidate = await executionToContinue(executionId)
    const running = deps.terminal.runningSessionForExecution(executionId, deps.projectId())
    if (running) return { sessionId: running, reused: true }
    const command = await executable(candidate.agent)
    const projectId = deps.projectId()
    if (projectId !== deps.projectId() || !deps.worktrees().some((item) => item.id === candidate.worktree.id && item.path === candidate.worktree.path)) throw new TerminalRequestError('o projeto ativo mudou; abra a sessão de novo')
    const conversationId = (deps.newConversationId ?? randomUUID)()
    if (!UUID.test(conversationId)) throw new TerminalRequestError('conversa inválida')
    const sessionId = deps.terminal.newAgentSessionId()
    const status = candidate.agent === 'claude-code' ? deps.statusGateway?.openStatus(sessionId) : undefined
    const args = agentCommand(candidate.agent, { kind: 'resume', conversationId: candidate.threadId }, status ? { settings: claudeStatusSettings(status.url) } : undefined)
    try {
      return deps.terminal.openAgent({
        sessionId, statusToken: status?.token, worktreeId: candidate.worktree.id, agent: candidate.agent, conversationId,
        ...(candidate.agent === 'claude-code' && UUID.test(candidate.threadId) ? { providerConversationId: candidate.threadId } : {}),
        command, args, resumeThreadId: candidate.threadId, executionId
      })
    } catch (error) {
      if (status) deps.statusGateway?.closeStatus(sessionId)
      throw error
    }
  }

  async function open(input: unknown): Promise<{ sessionId: string; reused: boolean }> {
    const request = parseRequest(input)
    if ('worktreeId' in request && !('agent' in request)) return deps.terminal.open(request)
    const projectId = deps.projectId()

    if ('executionId' in request) return continueExecution(request.executionId)

    if ('agent' in request) {
      const target = worktree(request.worktreeId)
      const command = await executable(request.agent)
      const model = await modelOf(projectId, request.agent, request.agentId)
      if (projectId !== deps.projectId() || !deps.worktrees().some((item) => item.id === target.id && item.path === target.path)) throw new TerminalRequestError('o projeto ativo mudou; abra a sessão de novo')
      const conversationId = (deps.newConversationId ?? randomUUID)()
      if (!UUID.test(conversationId)) throw new TerminalRequestError('conversa inválida')
      const sessionId = deps.terminal.newAgentSessionId()
      const status = request.agent === 'claude-code' ? deps.statusGateway?.openStatus(sessionId) : undefined
      try {
        return deps.terminal.openAgent({
          sessionId, statusToken: status?.token, worktreeId: target.id, agent: request.agent, conversationId, command,
          args: agentCommand(request.agent, { kind: 'new', conversationId }, { ...(status ? { settings: claudeStatusSettings(status.url) } : {}), ...(model ? { model } : {}) })
        })
      } catch (error) {
        if (status) deps.statusGateway?.closeStatus(sessionId)
        throw error
      }
    }

    const running = deps.terminal.liveAgentSessions(projectId).find((item) => item.sessionId === request.resumeSessionId)
    if (running) return { sessionId: running.sessionId, reused: true }
    const previous = (await openedSessions(projectId)).find((item) => item.sessionId === request.resumeSessionId)
    if (!previous) throw new TerminalRequestError('sessão não encontrada neste projeto')
    const existing = deps.terminal.runningAgent(previous.conversationId, projectId)
    if (existing) return { sessionId: existing, reused: true }
    const target = worktree(previous.worktreeId)
    if (target.path !== previous.folder) throw new TerminalRequestError('A pasta de trabalho não existe mais.')
    const command = await executable(previous.agent)
    if (projectId !== deps.projectId() || !deps.worktrees().some((item) => item.id === target.id && item.path === target.path)) throw new TerminalRequestError('o projeto ativo mudou; abra a sessão de novo')
    // Falta provar no Mac que o Codex aceita hooks só por execução. Até lá, sem id registrado, a retomada abre a lista dele.
    const sessionId = deps.terminal.newAgentSessionId()
    const status = previous.agent === 'claude-code' ? deps.statusGateway?.openStatus(sessionId) : undefined
    const providerConversationId = previous.resumeThreadId ?? previous.conversationId
    const args = previous.agent === 'codex-cli' && !previous.resumeThreadId
      ? agentCommand(previous.agent, { kind: 'resume' })
      : agentCommand(previous.agent, { kind: 'resume', conversationId: providerConversationId }, status ? { settings: claudeStatusSettings(status.url) } : undefined)
    try {
      return deps.terminal.openAgent({ sessionId, statusToken: status?.token, worktreeId: target.id, agent: previous.agent, conversationId: previous.conversationId,
        ...(previous.agent === 'claude-code' && UUID.test(providerConversationId) ? { providerConversationId } : {}), command, args, resumeThreadId: previous.resumeThreadId, executionId: previous.executionId })
    } catch (error) {
      if (status) deps.statusGateway?.closeStatus(sessionId)
      throw error
    }
  }

  async function sessions(): Promise<AgentSessionItem[]> {
    const projectId = deps.projectId()
    const opened = await openedSessions(projectId)
    const newestByConversation = new Map<string, OpenedAgentSession>()
    for (const item of opened) {
      const current = newestByConversation.get(item.conversationId)
      if (!current || item.openedAt >= current.openedAt) newestByConversation.set(item.conversationId, item)
    }
    for (const live of deps.terminal.liveAgentSessions(projectId)) {
      const item: OpenedAgentSession = { ...live, folder: live.folder, ...(live.state === 'running' ? {} : { activity: 'closed' }) }
      const current = newestByConversation.get(item.conversationId)
      if (!current || item.openedAt >= current.openedAt) newestByConversation.set(item.conversationId, item)
    }
    const recent = [...newestByConversation.values()].sort((a, b) => b.openedAt.localeCompare(a.openedAt)).slice(0, 30)
    const output = await Promise.all(recent.map(async (item) => {
      const state: AgentSessionItem['state'] = deps.terminal.status(item.sessionId)?.state === 'running' ? 'running' : 'closed'
      let blockReason: string | undefined
      if (!deps.exists(item.folder)) blockReason = 'A pasta de trabalho não existe mais.'
      else {
        try { if (!(await deps.resolveExecutable(item.agent))) blockReason = agentMissing(item.agent) }
        catch { blockReason = agentMissing(item.agent) }
      }
      const liveActivity = state === 'running' ? deps.terminal.activityFor(item.sessionId) : undefined
      const activity = liveActivity ?? (state === 'closed' ? { state: 'closed' as const, since: item.activitySince ?? item.openedAt } : undefined)
      return { sessionId: item.sessionId, agent: item.agent, worktreeId: item.worktreeId, folder: item.folder, openedAt: item.openedAt, state, canResume: !blockReason,
        ...(activity ? { activity: activity.state, ...(activity.kind ? { waitingKind: activity.kind } : {}), activitySince: activity.since } : {}),
        ...(blockReason ? { blockReason } : {}), ...(item.executionId ? { executionId: item.executionId } : {}) }
    }))
    if (deps.projectId() !== projectId) return []
    return recent.map((item, index) => output[index])
  }

  return { open, sessions, canContinue }
}
