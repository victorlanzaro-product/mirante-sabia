// Terminal no centro da ADE (A1b-2): xterm acessível ligado à sessão do worktree do agente selecionado.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { AgentSessionItem, Execution, SessionAgent } from '../../shared/domain'
import type { MiranteBridge } from '../../shared/bridge'
import type { TerminalPreferences } from './app-preferences'
import { palette } from './palette'
import { SessionList } from './SessionList'
import { handleTerminalKey, TerminalController, terminalPathFor, terminalShortcut, terminalTargetFor, type KnownWorktree, type TerminalBridge, type TerminalPhase, type TerminalTarget } from './terminal-controller'
import { applySessionActivity, defaultSessionWorktreeId, lastSessionAgent, rememberSessionAgent, sessionRows, sessionTabIndex } from './session-list-model'

export interface TerminalPanelProps {
  /** `window.mirante?.terminal`; ausente na versão web. */
  bridge?: TerminalBridge
  events?: MiranteBridge['events']
  demo?: boolean
  agentId?: string
  member?: { runtime: string; model?: string }
  agentName?: string
  projectId?: string
  executions: Execution[]
  projectPath?: string
  preferences?: TerminalPreferences
  /** Sessão iniciada por outra ação da interface; seleciona e conecta a aba após a consulta ao Main. */
  selectSessionId?: string
  /** Texto colado no terminal sem Enter (ex.: comando de login). Muda o `id` a cada pedido; abre a sessão se preciso. */
  prefill?: TerminalPrefill
}

export interface TerminalPrefill { id: number; text: string }

export const WEB_ONLY_MESSAGE = 'Terminal só no app desktop.'
export const DEMO_MESSAGE = 'Terminal desligado na demonstração.'

/** Terminal fora do fluxo visível (hidden/inert/aria-hidden) não recebe foco nem atalhos. */
export function isTerminalInteractive(host: Element | null): boolean {
  if (!host || !host.isConnected) return false
  return !host.closest('[hidden], [inert], [aria-hidden="true"]')
}

/** Só redimensiona o xterm quando o contêiner está visível e com dimensões válidas. */
export function canFitTerminal(host: HTMLElement | null): boolean {
  return isTerminalInteractive(host) && Boolean(host && host.clientWidth > 0 && host.clientHeight > 0)
}

export function TerminalPanel(props: TerminalPanelProps) {
  if (!props.bridge) return <section className="ade-terminal" aria-label="Terminal"><h3>Terminal</h3><p className="ade-empty">{WEB_ONLY_MESSAGE}</p></section>
  if (props.demo) return <section className="ade-terminal" aria-label="Terminal"><h3>Terminal</h3><p className="ade-empty">{DEMO_MESSAGE}</p></section>
  return <DesktopTerminal {...props} bridge={props.bridge} />
}

function DesktopTerminal(props: TerminalPanelProps & { bridge: TerminalBridge }) {
  const [target, setTarget] = useState<TerminalTarget | null>(null)
  const [worktrees, setWorktrees] = useState<KnownWorktree[]>([])
  const [sessions, setSessions] = useState<AgentSessionItem[]>([])
  const [listError, setListError] = useState<string | null>(null)
  const [sessionError, setSessionError] = useState<string | undefined>()
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [newSessionOpen, setNewSessionOpen] = useState(false)
  const [agent, setAgent] = useState<SessionAgent>(() => lastSessionAgent())
  const [selectedWorktreeId, setSelectedWorktreeId] = useState('')
  const [starting, setStarting] = useState(false)
  const startingRef = useRef(false)
  const executions = useRef(props.executions)
  executions.current = props.executions
  // Relê os worktrees sempre que muda a pasta pedida: uma execução nova pode ter criado um worktree.
  const wantedPath = terminalPathFor(props.agentId, props.executions, props.projectPath)
  useEffect(() => {
    let live = true
    Promise.all([props.bridge.worktrees(), props.bridge.sessions().catch((error: unknown) => { if (live) setSessionError(error instanceof Error ? error.message : String(error)); return [] })])
      .then(([nextWorktrees, nextSessions]) => { if (live) {
        setWorktrees(nextWorktrees); setSessions(nextSessions)
        setTarget(terminalTargetFor(props.agentId, executions.current, props.projectPath, nextWorktrees)); setListError(null)
      } })
      .catch((error: unknown) => { if (live) setListError(error instanceof Error ? error.message : String(error)) })
    return () => { live = false }
  }, [props.bridge, props.agentId, props.projectPath, props.projectId, wantedPath])

  useEffect(() => props.events?.subscribe((event) => setSessions((current) => applySessionActivity(current, event))), [props.events])

  useEffect(() => {
    if (target?.kind !== 'ok') return
    setSelectedWorktreeId((current) => worktrees.some((item) => item.id === current)
      ? current
      : defaultSessionWorktreeId(worktrees, props.projectPath, target.worktree.id))
  }, [target?.kind === 'ok' ? target.worktree.id : '', worktrees, props.projectPath])

  useEffect(() => {
    const sessionId = props.selectSessionId
    if (!sessionId) return
    let live = true
    Promise.all([props.bridge.worktrees(), props.bridge.sessions()]).then(([nextWorktrees, nextSessions]) => {
      if (!live) return
      setWorktrees(nextWorktrees)
      setSessions(nextSessions)
      setTarget(terminalTargetFor(props.agentId, executions.current, props.projectPath, nextWorktrees))
      setSelectedSessionId(nextSessions.some((item) => item.sessionId === sessionId) ? sessionId : null)
      setNewSessionOpen(false)
      setSessionError(nextSessions.some((item) => item.sessionId === sessionId) ? undefined : 'A sessão não está mais aberta.')
    }).catch((error: unknown) => { if (live) setSessionError(error instanceof Error ? error.message : String(error)) })
    return () => { live = false }
  }, [props.bridge, props.selectSessionId, props.agentId, props.projectPath])

  const refreshSessions = async () => {
    try { setSessions(await props.bridge.sessions()); setSessionError(undefined) }
    catch (error) { setSessionError(error instanceof Error ? error.message : String(error)) }
  }
  const refreshWorktrees = async () => {
    try {
      const next = await props.bridge.worktrees()
      setWorktrees(next)
      setTarget(terminalTargetFor(props.agentId, executions.current, props.projectPath, next))
    } catch (error) { setListError(error instanceof Error ? error.message : String(error)) }
  }
  const startAgentSession = async () => {
    if (!selectedWorktreeId || startingRef.current) return
    startingRef.current = true
    setStarting(true); setSessionError(undefined)
    try {
      const result = await props.bridge.open({ worktreeId: selectedWorktreeId, agent, ...(props.agentId ? { agentId: props.agentId } : {}) })
      const error = result && typeof result === 'object' && 'error' in result ? String(result.error) : undefined
      if (error) { setSessionError(error); return }
      const sessionId = (result as { sessionId: string }).sessionId
      rememberSessionAgent(agent)
      setSelectedSessionId(sessionId); setNewSessionOpen(false)
      await refreshSessions()
    } catch (error) { setSessionError(error instanceof Error ? error.message : String(error)) }
    finally { startingRef.current = false; setStarting(false) }
  }
  const resumeSession = async (sessionId: string) => {
    setSessionError(undefined)
    try {
      const result = await props.bridge.open({ resumeSessionId: sessionId })
      const error = result && typeof result === 'object' && 'error' in result ? String(result.error) : undefined
      if (error) { setSessionError(error); return }
      const item = sessions.find((candidate) => candidate.sessionId === sessionId)
      if (item) { setAgent(item.agent); rememberSessionAgent(item.agent) }
      setSelectedSessionId((result as { sessionId: string }).sessionId)
      await refreshSessions()
    } catch (error) { setSessionError(error instanceof Error ? error.message : String(error)) }
  }
  const changeAgent = (next: SessionAgent) => setAgent(next)
  const showNewSession = () => { setSelectedSessionId(null); setNewSessionOpen(true); setSessionError(undefined) }
  const toggleNewSession = () => { setSelectedSessionId(null); setNewSessionOpen((current) => !current); setSessionError(undefined) }
  const selectedSession = sessions.find((item) => item.sessionId === selectedSessionId)
  const liveSessions = sessions.filter((item) => item.state === 'running')
  const sessionTabIds = ['terminal-tab-shell', ...liveSessions.map((item) => `terminal-tab-${item.sessionId}`)]
  const moveSessionTab = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = sessionTabIndex(event.key, index, sessionTabIds.length)
    if (next === undefined) return
    event.preventDefault(); document.getElementById(sessionTabIds[next])?.focus()
    setSelectedSessionId(next === 0 ? null : liveSessions[next - 1].sessionId)
  }

  let body
  if (selectedSession) body = <TerminalView key={selectedSession.sessionId} bridge={props.bridge} worktree={{ id: selectedSession.worktreeId, path: selectedSession.folder, sessionId: selectedSession.state === 'running' ? selectedSession.sessionId : null }} agentName={selectedSession.agent === 'claude-code' ? 'Claude Code' : selectedSession.agent === 'cursor-agent' ? 'Cursor CLI' : 'Codex'} sessionId={selectedSession.sessionId} agentSession={selectedSession} preferences={props.preferences} onResume={() => void resumeSession(selectedSession.sessionId)} onNewSession={showNewSession} onSessionClosed={() => void refreshSessions()} />
  else if (listError) body = <p className="ade-empty" role="alert">{listError}</p>
  else if (!target) body = <p className="ade-empty">Carregando pastas de trabalho…</p>
  else if (target.kind === 'none') body = <p className="ade-empty">Escolha uma pasta para abrir o terminal.</p>
  else if (target.kind === 'missing') body = <p className="ade-empty" role="alert">Pasta de trabalho não encontrada.</p>
  else body = <TerminalView key={target.worktree.id} secondary={newSessionOpen} bridge={props.bridge} worktree={target.worktree} agentName={props.agentName} preferences={props.preferences} prefill={props.prefill} onSessionOpened={() => { void refreshWorktrees() }} />

  const activeLive = Boolean(selectedSession && selectedSession.state === 'running')
  const currentTabId = activeLive ? `terminal-tab-${selectedSessionId}` : 'terminal-tab-shell'
  return <section className="ade-terminal" aria-label="Terminal">
    <div className="ade-terminal-sessions-head">
      <h3>Terminal</h3>
      <div className="ade-terminal-session-tabs" role="tablist" aria-label="Sessões abertas">
        <button id="terminal-tab-shell" type="button" role="tab" aria-selected={currentTabId === 'terminal-tab-shell'} aria-controls="terminal-session-panel" tabIndex={currentTabId === 'terminal-tab-shell' ? 0 : -1} onClick={() => setSelectedSessionId(null)} onKeyDown={(event) => moveSessionTab(event, 0)}>Terminal</button>
        {liveSessions.map((item, index) => {
          const row = sessionRows([item])[0]
          const title = `${row.title} · ${row.detail}`
          return <button key={item.sessionId} id={`terminal-tab-${item.sessionId}`} type="button" role="tab" aria-label={title} title={title} data-session-waiting={item.activity === 'waiting' || undefined} aria-selected={currentTabId === `terminal-tab-${item.sessionId}`} aria-controls="terminal-session-panel" tabIndex={currentTabId === `terminal-tab-${item.sessionId}` ? 0 : -1} onClick={() => setSelectedSessionId(item.sessionId)} onKeyDown={(event) => moveSessionTab(event, index + 1)}>{title}</button>
        })}
      </div>
      {!props.demo && <button type="button" className="cz-outline" aria-expanded={newSessionOpen} aria-controls={newSessionOpen ? 'cz-new-session' : undefined} onClick={toggleNewSession}>Nova sessão</button>}
    </div>
    {!props.demo && <SessionList items={sessions} worktrees={worktrees} selectedWorktreeId={selectedWorktreeId} agent={agent} newSessionOpen={newSessionOpen} member={props.member} projectPath={props.projectPath} starting={starting} startError={sessionError} demo={false} showNewSessionButton={false} onSelectWorktree={setSelectedWorktreeId} onSelectAgent={changeAgent} onNewSession={toggleNewSession} onStart={() => void startAgentSession()} onOpenSession={(id) => void resumeSession(id)} />}
    {sessionError && !newSessionOpen && <p className="ade-terminal-note" role="alert">{sessionError}</p>}
    <div id="terminal-session-panel" role="tabpanel" aria-labelledby={currentTabId} className="ade-terminal-session-panel">{body}</div>
  </section>
}

function TerminalView({ bridge, worktree, agentName, preferences, prefill, sessionId, agentSession, onResume, onNewSession, onSessionClosed, onSessionOpened, secondary }: { /** Outra ação já é a principal nesta tela. */ secondary?: boolean; bridge: TerminalBridge; worktree: KnownWorktree; agentName?: string; preferences?: TerminalPreferences; prefill?: TerminalPrefill; sessionId?: string; agentSession?: AgentSessionItem; onResume?: () => void; onNewSession?: () => void; onSessionClosed?: () => void; onSessionOpened?: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const controller = useRef<TerminalController | null>(null)
  const term = useRef<Terminal | null>(null)
  const fitAddon = useRef<FitAddon | null>(null)
  const [phase, setPhase] = useState<TerminalPhase>({ phase: 'idle' })
  const label = `Terminal de ${agentName ?? 'agente'} em ${worktree.path}`

  useEffect(() => {
    const xterm = new Terminal({
      screenReaderMode: true,
      scrollback: preferences?.scrollback ?? 5000,
      cursorBlink: preferences?.cursorBlink ?? true,
      cursorStyle: preferences?.cursorStyle ?? 'block',
      fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
      fontSize: preferences?.fontSize ?? 13,
      theme: { background: palette.bg, foreground: palette.text, cursor: palette.focus, selectionBackground: palette.line }
    })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    const ctl = new TerminalController(bridge, worktree.id, { write: (data) => xterm.write(data), clear: () => xterm.reset() }, setPhase)
    controller.current = ctl
    term.current = xterm
    fitAddon.current = fit
    xterm.open(host.current!)
    xterm.textarea?.setAttribute('aria-label', label)

    // O colar passa por um evento `paste` do navegador antes de virar dado no xterm: só ele marca "paste".
    let pasting = false
    const onPaste = () => { pasting = true; queueMicrotask(() => { pasting = false }) }
    host.current!.addEventListener('paste', onPaste, true)
    const data = xterm.onData((chunk) => ctl.send(chunk, pasting ? 'paste' : 'key'))

    xterm.attachCustomKeyEventHandler((event) => handleTerminalKey(event, {
      hasSelection: () => xterm.hasSelection(),
      getSelection: () => xterm.getSelection(),
      clipboard: navigator.clipboard,
      paste: (text) => ctl.send(text, 'paste')
    }))

    const doFit = () => {
      if (!canFitTerminal(host.current)) return
      try { fit.fit(); ctl.resize(xterm.cols, xterm.rows) } catch { /* sem tamanho ainda */ }
    }
    const observer = new ResizeObserver(doFit)
    observer.observe(host.current!)
    doFit()
    if (sessionId) ctl.connectTo(sessionId)
    else void ctl.attach()
    return () => {
      observer.disconnect(); data.dispose(); host.current?.removeEventListener('paste', onPaste, true)
      ctl.detach(); xterm.dispose(); controller.current = null; term.current = null; fitAddon.current = null
    }
  }, [bridge, worktree.id, sessionId])

  useEffect(() => {
    const xterm = term.current
    if (!xterm || !preferences) return
    xterm.options.fontSize = preferences.fontSize
    xterm.options.cursorStyle = preferences.cursorStyle
    xterm.options.cursorBlink = preferences.cursorBlink
    xterm.options.scrollback = preferences.scrollback
    if (canFitTerminal(host.current)) {
      try { fitAddon.current?.fit(); controller.current?.resize(xterm.cols, xterm.rows) } catch { /* sem tamanho ainda */ }
    }
  }, [preferences?.fontSize, preferences?.cursorStyle, preferences?.cursorBlink, preferences?.scrollback])

  useEffect(() => { if (phase.phase === 'open' && isTerminalInteractive(host.current)) term.current?.focus() }, [phase])
  useEffect(() => { if (phase.phase === 'closed') onSessionClosed?.() }, [phase.phase])
  useEffect(() => { if (phase.phase === 'open' && !agentSession) onSessionOpened?.() }, [phase.phase])

  const open = () => { void controller.current?.open() }
  // Comando pedido pela pessoa (ex.: "Abrir no terminal" das boas-vindas): abre a sessão e cola, sem executar.
  const pendingPrefill = useRef<TerminalPrefill | undefined>(undefined)
  const appliedPrefill = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!prefill || appliedPrefill.current === prefill.id) return
    pendingPrefill.current = prefill
    if (controller.current?.current.phase !== 'open') void controller.current?.open()
  }, [prefill])
  useEffect(() => {
    const pending = pendingPrefill.current
    if (phase.phase !== 'open' || !pending || appliedPrefill.current === pending.id) return
    appliedPrefill.current = pending.id
    pendingPrefill.current = undefined
    controller.current?.send(pending.text, 'paste')
    term.current?.focus()
  }, [phase, prefill])
  // Ctrl+` de qualquer lugar da ADE: abre o terminal do agente selecionado ou foca a sessão aberta (1 tecla).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (terminalShortcut(event) !== 'open') return
      // Um diálogo modal (ex.: Revisar tarefa) ou o terminal oculto/inerte deixam este atalho inativo.
      if (document.querySelector('[aria-modal="true"]') || !isTerminalInteractive(host.current)) return
      event.preventDefault()
      if (controller.current?.current.phase === 'open') term.current?.focus()
      else void controller.current?.open()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const running = phase.phase === 'open'
  return <div className="ade-terminal-body">
    <div className="ade-terminal-bar">
      <small title={worktree.path}>{worktree.path}</small>
      {running
        ? <button type="button" onClick={() => void controller.current?.close()}>Encerrar sessão</button>
        : agentSession
          ? <><button type="button" className="is-primary" disabled={phase.phase === 'opening'} onClick={onResume}>Retomar</button><button type="button" onClick={onNewSession}>Nova sessão</button></>
        : <button type="button" className={secondary ? 'cz-outline' : 'is-primary'} disabled={phase.phase === 'opening'} onClick={open} aria-keyshortcuts="Control+`">
          {phase.phase === 'closed' || phase.phase === 'error' ? 'Abrir de novo' : 'Abrir terminal'} <kbd>Ctrl+`</kbd></button>}
    </div>
    {phase.phase === 'closed' && <p className="ade-terminal-note" role="status">{phase.message}</p>}
    {phase.phase === 'error' && <p className="ade-terminal-note" role="alert">{phase.message}</p>}
    {running && <p className="ade-terminal-help"><small>Copiar: Cmd+C / Ctrl+Shift+C · Colar: Cmd+V / Ctrl+Shift+V · Rolagem: roda do mouse ou Shift+PageUp</small></p>}
    <div ref={host} className={'ade-terminal-screen' + (running ? '' : ' is-idle')} aria-label={label} />
  </div>
}
