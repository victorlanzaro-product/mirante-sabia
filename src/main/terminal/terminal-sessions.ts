// Sessões de terminal por worktree, só no processo Main (A1b-1).
// O renderer só pede "abrir o terminal do worktree X" e manda teclas ou colar; comando, argumentos,
// diretório e ambiente são decididos aqui. O conteúdo do terminal nunca vai para o Event Log.
import { randomUUID } from 'node:crypto'
import { isAbsolute, normalize, resolve } from 'node:path'
import type { SessionAgent } from './agent-session'
import { createSessionActivity, type ActivitySignal } from './session-activity'
import { createProgramStatusScanner, PROGRAM_STATUS_QUERY_REPLY, signalFromProgramStatus } from './program-status'

export interface KnownWorktree { id: string; path: string }

/** Processo de shell já iniciado. `pid` é o líder do grupo: sinais vão para `-pid`. */
export interface ShellProcess {
  pid: number
  write(data: string): void
  resize(cols: number, rows: number): void
  onData(listener: (data: string) => void): void
  onExit(listener: (exitCode: number) => void): void
}
export interface ShellSpawnOptions { command: string; args: string[]; cwd: string; env: Record<string, string>; cols: number; rows: number }
export type ShellFactory = (options: ShellSpawnOptions) => ShellProcess

export type TerminalEvent =
  | { type: 'terminal.opened'; projectId: string; payload: { sessionId: string; worktreeId: string; openedAt: string; agent?: SessionAgent; conversationId?: string; path?: string; executionId?: string; providerThreadId?: string } }
  | { type: 'terminal.closed'; projectId: string; payload: { sessionId: string; worktreeId: string; closedAt: string; exitCode: number | null; reason: 'exited' | 'closed_by_user' | 'app_quit' | 'app_crashed' } }
  | { type: 'terminal.activity.changed'; projectId: string; payload: { sessionId: string; worktreeId: string; state: 'working' | 'waiting' | 'turn_done' | 'closed'; kind?: 'permission' | 'question' | 'auth'; at: string } }

export interface TerminalDeps {
  /** Projeto ativo do Main, lido na abertura; a sessão guarda o seu até fechar. */
  projectId: string | (() => string)
  spawn: ShellFactory
  publish: (event: TerminalEvent) => void | Promise<unknown>
  /** Worktrees conhecidos do projeto; o Main é a única fonte da lista. */
  knownWorktrees: () => KnownWorktree[]
  exists: (path: string) => boolean
  sourceEnv: NodeJS.ProcessEnv
  kill: (pid: number, signal: NodeJS.Signals) => void
  /**
   * Processos da sessão do shell (o líder é o próprio shell, via setsid). Com PTY o shell é interativo
   * e põe cada job em segundo plano num grupo próprio; sinal só para o grupo do líder deixaria órfãos.
   */
  sessionMembers?: (sessionLeaderPid: number) => number[]
  now?: () => string
  newId?: () => string
  closeStatus?: (sessionId: string) => void
  killGraceMs?: number
  scrollbackChars?: number
}

/** Só estas variáveis do app passam para o shell (aceite A1b, item 3). */
export const ENV_ALLOWLIST = ['PATH', 'HOME', 'LANG', 'TERM', 'SHELL', 'USER'] as const

export function minimalEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of ENV_ALLOWLIST) { const value = source[key]; if (typeof value === 'string') env[key] = value }
  env.TERM ??= 'xterm-256color'
  return env
}

export class TerminalRequestError extends Error {}

/** Valida o pedido de abrir vindo do renderer: só `{ worktreeId }`, id de um worktree conhecido. */
export function parseOpenRequest(input: unknown): { worktreeId: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TerminalRequestError('pedido inválido')
  const keys = Object.keys(input)
  if (keys.length !== 1 || keys[0] !== 'worktreeId') throw new TerminalRequestError('o renderer só pode pedir o terminal de um worktree')
  const worktreeId = (input as { worktreeId: unknown }).worktreeId
  if (typeof worktreeId !== 'string' || !/^[\w.-]{1,128}$/.test(worktreeId) || worktreeId.includes('..')) throw new TerminalRequestError('worktree inválido')
  return { worktreeId }
}

export type InputKind = 'key' | 'paste'
/** Valida bytes vindos do renderer: só tecla ou colar do usuário chegam ao processo. */
export function parseInput(input: unknown): { sessionId: string; data: string; kind: InputKind } {
  if (!input || typeof input !== 'object') throw new TerminalRequestError('entrada inválida')
  const { sessionId, data, kind, ...rest } = input as Record<string, unknown>
  if (Object.keys(rest).length) throw new TerminalRequestError('entrada inválida')
  if (kind !== 'key' && kind !== 'paste') throw new TerminalRequestError('só tecla ou colar do usuário chegam ao terminal')
  if (typeof sessionId !== 'string' || typeof data !== 'string' || data.length > 64 * 1024) throw new TerminalRequestError('entrada inválida')
  return { sessionId, data, kind }
}

export type SessionStatus = { state: 'running' } | { state: 'closed'; exitCode: number | null; message: string }
interface Session { id: string; projectId: string; worktreeId: string; process: ShellProcess; status: SessionStatus; screen: string; listeners: Set<(data: string) => void>; agent?: SessionAgent; conversationId?: string; providerConversationId?: string; resumeThreadId?: string; executionId?: string; statusToken?: string; openedAt: string; path: string; killTimer?: ReturnType<typeof setTimeout>; closeReason?: 'closed_by_user' | 'app_quit'; statusScanner?: ReturnType<typeof createProgramStatusScanner> }

export const closedMessage = (exitCode: number | null) => `sessão encerrada (código ${exitCode ?? '?'})`

export class TerminalSessions {
  private readonly sessions = new Map<string, Session>()
  private readonly byWorktree = new Map<string, string>()
  /** Sessões encerradas guardam só o status (sem tela nem assinantes), no máximo as 50 últimas. */
  private readonly closed = new Map<string, SessionStatus>()
  private readonly activity: ReturnType<typeof createSessionActivity>
  constructor(private readonly deps: TerminalDeps) {
    this.activity = createSessionActivity({ publish: (event) => { void deps.publish(event) }, now: () => this.now() })
  }

  /**
   * Abre o terminal do worktree, ou devolve a sessão viva que já existe para ele.
   * Só deve ser chamado por um gesto do usuário (clique ou atalho); nada aqui reabre sessões sozinho.
   */
  open(request: unknown): { sessionId: string; reused: boolean } {
    const { worktreeId } = parseOpenRequest(request)
    const existingId = this.byWorktree.get(worktreeId)
    const existing = existingId ? this.sessions.get(existingId) : undefined
    if (existing?.status.state === 'running') return { sessionId: existing.id, reused: true }

    const worktree = this.deps.knownWorktrees().find((item) => item.id === worktreeId)
    if (!worktree || !isAbsolute(worktree.path) || normalize(worktree.path) !== worktree.path || !this.deps.exists(worktree.path)) throw new TerminalRequestError('worktree não encontrado')
    const env = minimalEnv(this.deps.sourceEnv)
    const command = env.SHELL && isAbsolute(env.SHELL) ? env.SHELL : '/bin/sh'
    return this.start({ worktreeId, path: worktree.path, command, args: [] })
  }

  /** Abre uma CLI selecionada pelo Main, sem ocupar o limite de uma sessão shell por pasta. */
  openAgent(input: { sessionId?: string; statusToken?: string; worktreeId: string; agent: SessionAgent; conversationId: string; providerConversationId?: string; command: string; args: string[]; resumeThreadId?: string; executionId?: string }): { sessionId: string; reused: false } {
    const worktree = this.deps.knownWorktrees().find((item) => item.id === input.worktreeId)
    if (!worktree || !isAbsolute(worktree.path) || normalize(worktree.path) !== worktree.path || !this.deps.exists(worktree.path)) throw new TerminalRequestError('pasta de trabalho não encontrada')
    if (input.agent !== 'claude-code' && input.agent !== 'codex-cli' && input.agent !== 'cursor-agent') throw new TerminalRequestError('agente inválido')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.conversationId)) throw new TerminalRequestError('conversa inválida')
    if (input.providerConversationId !== undefined && (input.agent !== 'claude-code' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.providerConversationId))) throw new TerminalRequestError('conversa do agente inválida')
    if (input.sessionId !== undefined && !/^[\w-]{1,128}$/.test(input.sessionId)) throw new TerminalRequestError('sessão inválida')
    if (!isAbsolute(input.command) || input.args.some((arg) => typeof arg !== 'string')) throw new TerminalRequestError('CLI inválida')
    if (input.executionId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.executionId)) throw new TerminalRequestError('execução inválida')
    if (input.resumeThreadId !== undefined && (typeof input.resumeThreadId !== 'string' || !input.resumeThreadId || input.resumeThreadId.length > 500)) throw new TerminalRequestError('conversa inválida')
    if (input.statusToken !== undefined && (input.agent !== 'claude-code' || !/^mirante_hook_[a-f0-9]{64}$/.test(input.statusToken))) throw new TerminalRequestError('gancho de estado inválido')
    return this.start({ sessionId: input.sessionId, statusToken: input.statusToken, worktreeId: input.worktreeId, path: worktree.path, command: input.command, args: input.args, agent: input.agent, conversationId: input.conversationId, providerConversationId: input.providerConversationId, resumeThreadId: input.resumeThreadId, executionId: input.executionId })
  }

  newAgentSessionId(): string { return (this.deps.newId ?? randomUUID)() }

  input(request: unknown): void {
    const { sessionId, data } = parseInput(request)
    const session = this.running(sessionId)
    session.process.write(data)
  }

  resize(sessionId: string, cols: number, rows: number): void {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 1 || cols > 1000 || rows > 1000) throw new TerminalRequestError('tamanho inválido')
    this.running(sessionId).process.resize(cols, rows)
  }

  /** Assina a saída de uma sessão; devolve primeiro o que já está na tela (só em memória). */
  subscribe(sessionId: string, listener: (data: string) => void): () => void {
    const session = this.sessions.get(sessionId)
    if (!session) throw new TerminalRequestError(this.closed.has(sessionId) ? 'sessão encerrada' : 'sessão não encontrada')
    if (session.screen) listener(session.screen)
    session.listeners.add(listener)
    return () => session.listeners.delete(listener)
  }

  status(sessionId: string): SessionStatus | undefined { return this.sessions.get(sessionId)?.status ?? this.closed.get(sessionId) }
  hasRunning(): boolean { return [...this.sessions.values()].some((session) => session.status.state === 'running') }
  hasRunningInProject(projectId: string): boolean { return [...this.sessions.values()].some((session) => session.projectId === projectId && session.status.state === 'running') }
  hasRunningSessionInFolder(folder: string): boolean {
    const target = resolve(folder)
    return [...this.sessions.values()].some((session) => session.status.state === 'running' && resolve(session.path) === target)
  }
  sessionFor(worktreeId: string): string | undefined { return this.byWorktree.get(worktreeId) }
  runningAgent(conversationId: string, projectId: string): string | undefined {
    return [...this.sessions.values()].find((session) => session.projectId === projectId && session.conversationId === conversationId && session.status.state === 'running')?.id
  }
  hookConversationId(sessionId: string): string | undefined { return this.sessions.get(sessionId)?.providerConversationId ?? this.sessions.get(sessionId)?.conversationId }
  projectForSession(sessionId: string): string | undefined { return this.sessions.get(sessionId)?.projectId }
  runningSessionForExecution(executionId: string, projectId?: string): string | undefined {
    return [...this.sessions.values()].find((session) => session.executionId === executionId && (!projectId || session.projectId === projectId) && session.status.state === 'running')?.id
  }
  hasRunningSessionForExecution(executionId: string, projectId?: string): boolean { return Boolean(this.runningSessionForExecution(executionId, projectId)) }
  liveAgentSessions(projectId: string) {
    return [...this.sessions.values()].filter((session) => session.projectId === projectId && session.agent && session.conversationId).map((session) => {
      const activity = this.activity.current(session.id)
      return {
        sessionId: session.id, agent: session.agent!, conversationId: session.conversationId!, worktreeId: session.worktreeId,
        folder: session.path, openedAt: session.openedAt, state: session.status.state,
        ...(activity ? { activity: activity.state, ...(activity.kind ? { waitingKind: activity.kind } : {}), activitySince: activity.since } : {}),
        ...(session.executionId ? { executionId: session.executionId } : {})
      }
    })
  }

  reportActivity(signal: ActivitySignal): void { this.activity.report(signal) }
  activityFor(sessionId: string) { return this.activity.current(sessionId) }

  /** Fecha o grupo de processos: primeiro SIGTERM, depois SIGKILL após o prazo. */
  close(sessionId: string, reason: 'closed_by_user' | 'app_quit' = 'closed_by_user'): void {
    const session = this.sessions.get(sessionId)
    if (!session || session.status.state !== 'running') return
    session.closeReason = reason
    this.deps.closeStatus?.(session.id)
    session.statusToken = undefined
    session.statusScanner = undefined
    this.signal(session, 'SIGTERM')
    session.killTimer = setTimeout(() => {
      // Só força se ainda há alguém: o shell vivo ou jobs que sobraram na sessão.
      if (session.status.state === 'running' || (this.deps.sessionMembers?.(session.process.pid).length ?? 0) > 0) this.signal(session, 'SIGKILL')
    }, this.deps.killGraceMs ?? 2000)
  }

  closeAll(): void { for (const id of this.sessions.keys()) this.close(id, 'app_quit') }

  /** Na saída do app não dá para esperar o prazo: manda o sinal forçado a todo grupo ainda vivo. */
  killAll(): void { for (const session of this.sessions.values()) if (session.status.state === 'running') { this.deps.closeStatus?.(session.id); session.statusToken = undefined; session.statusScanner = undefined; this.signal(session, 'SIGKILL') } }

  private signal(session: Session, signal: NodeJS.Signals) {
    try { this.deps.kill(-session.process.pid, signal) } catch { /* o grupo já saiu */ }
    for (const pid of this.deps.sessionMembers?.(session.process.pid) ?? []) {
      try { this.deps.kill(pid, signal) } catch { /* já saiu */ }
    }
  }

  private finish(session: Session, exitCode: number) {
    if (session.status.state === 'closed') return
    // O shell saiu, mas jobs em segundo plano podem seguir na sessão: SIGHUP, como um terminal que fecha.
    // Se foi um fechamento pedido, o SIGKILL agendado continua valendo para quem sobrou.
    if (!session.closeReason) this.signal(session, 'SIGHUP')
    session.status = { state: 'closed', exitCode, message: closedMessage(exitCode) }
    this.deps.closeStatus?.(session.id)
    session.statusToken = undefined
    session.statusScanner = undefined
    this.activity.closed(session.id)
    // A tela pode conter segredos: some da memória assim que a sessão termina.
    session.screen = ''
    session.listeners.clear()
    this.sessions.delete(session.id)
    if (this.byWorktree.get(session.worktreeId) === session.id) this.byWorktree.delete(session.worktreeId)
    this.closed.set(session.id, session.status)
    while (this.closed.size > 50) {
      const oldest = this.closed.keys().next().value!
      this.closed.delete(oldest)
      this.activity.forget(oldest)
    }
    void this.deps.publish({ type: 'terminal.closed', projectId: session.projectId, payload: { sessionId: session.id, worktreeId: session.worktreeId, closedAt: this.now(), exitCode, reason: session.closeReason ?? 'exited' } })
  }

  private start(input: { sessionId?: string; statusToken?: string; worktreeId: string; path: string; command: string; args: string[]; agent?: SessionAgent; conversationId?: string; providerConversationId?: string; resumeThreadId?: string; executionId?: string }): { sessionId: string; reused: false } {
    const env = minimalEnv(this.deps.sourceEnv)
    if (input.statusToken) env.MIRANTE_HOOK_TOKEN = input.statusToken
    const id = input.sessionId ?? (this.deps.newId ?? randomUUID)()
    const openedAt = this.now()
    const projectId = typeof this.deps.projectId === 'function' ? this.deps.projectId() : this.deps.projectId
    const process = this.deps.spawn({ command: input.command, args: input.args, cwd: input.path, env, cols: 80, rows: 24 })
    const session: Session = { id, projectId, worktreeId: input.worktreeId, process, status: { state: 'running' }, screen: '', listeners: new Set(), agent: input.agent, conversationId: input.conversationId, providerConversationId: input.providerConversationId, resumeThreadId: input.resumeThreadId, executionId: input.executionId, statusToken: input.statusToken, openedAt, path: input.path }
    this.sessions.set(id, session)
    if (input.agent) this.activity.opened(id, projectId, input.worktreeId)
    if (!input.agent) this.byWorktree.set(input.worktreeId, id)
    process.onData((data) => {
      if (session.agent && !session.closeReason) {
        for (const event of (session.statusScanner ??= createProgramStatusScanner()).push(data)) {
          if (event.type === 'query') {
            if (session.agent === 'codex-cli' && session.status.state === 'running') process.write(PROGRAM_STATUS_QUERY_REPLY)
            continue
          }
          if (session.agent === 'claude-code' && session.statusToken) continue
          if (session.agent === 'cursor-agent') continue
          const signal = signalFromProgramStatus(event, () => this.now())
          if (signal) this.activity.report({ ...signal, sessionId: session.id, source: 'osc' })
        }
      }
      const cap = this.deps.scrollbackChars ?? 200_000
      session.screen = (session.screen + data).slice(-cap)
      for (const listener of session.listeners) listener(data)
    })
    process.onExit((exitCode) => this.finish(session, exitCode))
    const payload: Extract<TerminalEvent, { type: 'terminal.opened' }>['payload'] = { sessionId: id, worktreeId: input.worktreeId, openedAt }
    if (input.agent && input.conversationId) Object.assign(payload, { agent: input.agent, conversationId: input.conversationId, path: input.path }, input.executionId ? { executionId: input.executionId } : {}, input.resumeThreadId ? { providerThreadId: input.resumeThreadId } : {})
    void this.deps.publish({ type: 'terminal.opened', projectId, payload })
    return { sessionId: id, reused: false }
  }

  private running(sessionId: string): Session {
    const session = this.sessions.get(sessionId)
    const closed = this.closed.get(sessionId)
    if (!session && closed?.state === 'closed') throw new TerminalRequestError(closed.message)
    if (!session) throw new TerminalRequestError('sessão não encontrada')
    if (session.status.state !== 'running') throw new TerminalRequestError(session.status.message)
    return session
  }

  private now() { return (this.deps.now ?? (() => new Date().toISOString()))() }
}

/**
 * Replay do Event Log: `terminal.opened` sem `terminal.closed` (o app caiu) vira sessão encerrada.
 * Nada aqui recria processo.
 */
export function terminalHistory(events: Array<{ type: string; payload: unknown; occurredAt?: string }>) {
  const sessions = new Map<string, { worktreeId: string; state: 'closed'; exitCode: number | null; reason: string }>()
  for (const event of events) {
    const payload = event.payload as { sessionId?: string; worktreeId?: string; exitCode?: number | null; reason?: string }
    if (!payload?.sessionId || !payload.worktreeId) continue
    if (event.type === 'terminal.opened') sessions.set(payload.sessionId, { worktreeId: payload.worktreeId, state: 'closed', exitCode: null, reason: 'app_crashed' })
    if (event.type === 'terminal.closed') sessions.set(payload.sessionId, { worktreeId: payload.worktreeId, state: 'closed', exitCode: payload.exitCode ?? null, reason: payload.reason ?? 'exited' })
  }
  return sessions
}
