// Terminal no centro da ADE (A1b-2). Sem DOM: a tela (xterm) entra por `TerminalScreen`, o Main por `TerminalBridge`.
// O controlador só manda ao processo o que vem de tecla ou colar do usuário; o app nunca escreve no terminal.
import type { MiranteBridge } from '../../shared/bridge'
import type { Execution } from '../../shared/domain'

export type TerminalBridge = MiranteBridge['terminal']
export interface KnownWorktree { id: string; path: string; sessionId: string | null; kind?: 'project' | 'worktree' }

export type TerminalTarget =
  | { kind: 'ok'; worktree: KnownWorktree }
  | { kind: 'missing'; path: string }
  | { kind: 'none' }

/**
 * Pasta que o terminal do agente deve usar: a da execução mais recente ainda não integrada,
 * ou a pasta do projeto quando não há execução ativa ou quando a mais recente já foi integrada.
 */
export function terminalPathFor(agentId: string | undefined, executions: Execution[], projectPath: string | undefined): string | undefined {
  const latest = executions
    .filter((execution) => execution.agentId === agentId && execution.workspacePath)
    .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))[0]
  if (latest?.integratedAt) return projectPath
  return latest?.workspacePath ?? projectPath
}

function projectWorktreeOf(worktrees: KnownWorktree[], projectPath: string | undefined): KnownWorktree | undefined {
  return worktrees.find((item) => item.kind === 'project') ?? (projectPath ? worktrees.find((item) => item.path === projectPath) : undefined)
}

export function terminalTargetFor(agentId: string | undefined, executions: Execution[], projectPath: string | undefined, worktrees: KnownWorktree[]): TerminalTarget {
  const path = terminalPathFor(agentId, executions, projectPath)
  const fallback = projectWorktreeOf(worktrees, projectPath)
  if (!path) {
    const chosen = fallback ?? worktrees[0]
    return chosen ? { kind: 'ok', worktree: chosen } : { kind: 'none' }
  }
  const worktree = worktrees.find((item) => item.path === path) ?? fallback
  return worktree ? { kind: 'ok', worktree } : { kind: 'missing', path }
}

export type TerminalPhase =
  | { phase: 'idle' }
  | { phase: 'opening' }
  | { phase: 'open'; sessionId: string }
  | { phase: 'closed'; message: string }
  | { phase: 'error'; message: string }

export interface TerminalScreen { write(data: string): void; clear(): void }

const errorOf = (value: unknown): string | undefined =>
  value && typeof value === 'object' && 'error' in value ? String((value as { error: unknown }).error) : undefined

/** Uma instância por worktree visível. Desmontar (trocar de agente) solta a tela; a sessão continua viva no Main. */
export class TerminalController {
  private state: TerminalPhase = { phase: 'idle' }
  private unsubscribe?: () => void
  private poll?: ReturnType<typeof setInterval>
  private size?: { cols: number; rows: number }

  constructor(
    private readonly bridge: TerminalBridge,
    private readonly worktreeId: string,
    private readonly screen: TerminalScreen,
    private readonly onChange: (state: TerminalPhase) => void,
    private readonly pollMs = 1000
  ) {}

  get current(): TerminalPhase { return this.state }

  /** Ao montar: liga na sessão que já existe para este worktree. Nunca cria shell (item 2). */
  async attach(): Promise<void> {
    const list = await this.bridge.worktrees()
    const sessionId = list.find((item) => item.id === this.worktreeId)?.sessionId
    if (sessionId) this.connectTo(sessionId)
  }

  /** Só por clique ou atalho do usuário. Abrir de novo no mesmo worktree foca a sessão existente. */
  async open(): Promise<void> {
    if (this.state.phase === 'open' || this.state.phase === 'opening') return
    this.set({ phase: 'opening' })
    const result = await this.bridge.open({ worktreeId: this.worktreeId })
    const error = errorOf(result)
    if (error) return this.set({ phase: 'error', message: error })
    this.screen.clear()
    this.connectTo((result as { sessionId: string }).sessionId)
  }

  /** Liga a tela numa sessão escolhida sem criar processo nem manter a assinatura anterior. */
  connectTo(sessionId: string): void {
    if (!sessionId || (this.state.phase === 'open' && this.state.sessionId === sessionId)) return
    this.screen.clear()
    this.connect(sessionId)
  }

  send(data: string, kind: 'key' | 'paste'): void {
    if (this.state.phase !== 'open' || !data) return
    void this.bridge.input({ sessionId: this.state.sessionId, data, kind })
  }

  resize(cols: number, rows: number): void {
    if (cols < 2 || rows < 1) return
    this.size = { cols, rows }
    if (this.state.phase === 'open') void this.bridge.resize(this.state.sessionId, cols, rows)
  }

  async close(): Promise<void> {
    if (this.state.phase !== 'open') return
    await this.bridge.close(this.state.sessionId)
    await this.check()
  }

  /** Lê o status no Main; sessão encerrada mostra "sessão encerrada (código N)" e o botão de abrir de novo. */
  async check(): Promise<void> {
    if (this.state.phase !== 'open') return
    const sessionId = this.state.sessionId
    const status = await this.bridge.status(sessionId)
    if (this.state.phase !== 'open' || this.state.sessionId !== sessionId) return
    if (!status || errorOf(status)) return this.finish('sessão encerrada')
    if ('state' in status && status.state === 'closed') this.finish(status.message)
  }

  detach(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    if (this.poll) clearInterval(this.poll)
    this.poll = undefined
  }

  private connect(sessionId: string) {
    this.detach()
    this.unsubscribe = this.bridge.subscribe(sessionId, (data) => this.screen.write(data))
    this.set({ phase: 'open', sessionId })
    if (this.size) void this.bridge.resize(sessionId, this.size.cols, this.size.rows)
    this.poll = setInterval(() => { void this.check() }, this.pollMs)
  }

  private finish(message: string) {
    this.detach()
    this.set({ phase: 'closed', message })
  }

  private set(state: TerminalPhase) { this.state = state; this.onChange(state) }
}

/** Atalhos do terminal. Ctrl+` abre; Cmd+C / Ctrl+Shift+C copia a seleção; Cmd+V / Ctrl+Shift+V cola. */
export type TerminalShortcut = 'open' | 'copy' | 'paste'
export function terminalShortcut(event: { key: string; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean; altKey?: boolean; type?: string }): TerminalShortcut | undefined {
  if (event.type && event.type !== 'keydown') return undefined
  const lower = event.key.toLowerCase()
  if (event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    if (lower === 'c') return 'copy'
    if (lower === 'v') return 'paste'
  }
  const mod = event.ctrlKey || event.metaKey
  if (!mod) return undefined
  if (event.key === '`' && !event.shiftKey && !event.altKey) return 'open'
  if (event.shiftKey && !event.altKey && lower === 'c') return 'copy'
  if (event.shiftKey && !event.altKey && lower === 'v') return 'paste'
  return undefined
}

/** Relê a lista do Main a cada chamada: uma execução pode ter criado um worktree depois da última leitura. */
export async function loadTerminalTarget(bridge: Pick<TerminalBridge, 'worktrees'>, agentId: string | undefined, executions: Execution[], projectPath: string | undefined): Promise<TerminalTarget> {
  return terminalTargetFor(agentId, executions, projectPath, await bridge.worktrees())
}

export interface TerminalKeyDeps {
  hasSelection(): boolean
  getSelection(): string
  clipboard: { writeText(text: string): Promise<void>; readText(): Promise<string> }
  paste(text: string): void
}
export interface TerminalKeyEvent { type?: string; key: string; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean; altKey?: boolean; preventDefault?(): void }

/**
 * Handler de teclado do xterm. Devolve `true` quando o xterm deve processar a tecla.
 * Copiar/colar são tratados aqui, então o `preventDefault` impede que o navegador/Electron
 * dispare também o evento nativo `paste` (o que colaria o texto duas vezes).
 */
export function handleTerminalKey(event: TerminalKeyEvent, deps: TerminalKeyDeps): boolean {
  // Campos explícitos: espalhar um KeyboardEvent real perde key/type/modificadores (getters do protótipo).
  const shortcut = terminalShortcut({ key: event.key, type: event.type, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, metaKey: event.metaKey, altKey: event.altKey })
  if (shortcut !== 'copy' && shortcut !== 'paste') return true
  event.preventDefault?.()
  if (event.type && event.type !== 'keydown') return false
  if (shortcut === 'copy') {
    if (deps.hasSelection()) void deps.clipboard.writeText(deps.getSelection()).catch(() => {})
  } else {
    void deps.clipboard.readText().then(deps.paste).catch(() => {})
  }
  return false
}
