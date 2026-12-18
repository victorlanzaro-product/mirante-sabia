// Terminal no centro da ADE (A1b-2): xterm acessível ligado à sessão do worktree do agente selecionado.
import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { Execution } from '../../shared/domain'
import type { TerminalPreferences } from './app-preferences'
import { palette } from './palette'
import { handleTerminalKey, loadTerminalTarget, TerminalController, terminalPathFor, terminalShortcut, type KnownWorktree, type TerminalBridge, type TerminalPhase, type TerminalTarget } from './terminal-controller'

export interface TerminalPanelProps {
  /** `window.mirante?.terminal`; ausente na versão web. */
  bridge?: TerminalBridge
  demo?: boolean
  agentId?: string
  agentName?: string
  executions: Execution[]
  projectPath?: string
  preferences?: TerminalPreferences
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
  const [listError, setListError] = useState<string | null>(null)
  const executions = useRef(props.executions)
  executions.current = props.executions
  // Relê os worktrees sempre que muda a pasta pedida: uma execução nova pode ter criado um worktree.
  const wantedPath = terminalPathFor(props.agentId, props.executions, props.projectPath)
  useEffect(() => {
    let live = true
    loadTerminalTarget(props.bridge, props.agentId, executions.current, props.projectPath)
      .then((next) => { if (live) { setTarget(next); setListError(null) } })
      .catch((error: unknown) => { if (live) setListError(error instanceof Error ? error.message : String(error)) })
    return () => { live = false }
  }, [props.bridge, props.agentId, props.projectPath, wantedPath])

  let body
  if (listError) body = <p className="ade-empty" role="alert">{listError}</p>
  else if (!target) body = <p className="ade-empty">Carregando worktrees…</p>
  else if (target.kind === 'none') body = <p className="ade-empty">Escolha um workspace para abrir o terminal.</p>
  else if (target.kind === 'missing') body = <p className="ade-empty" role="alert">worktree não encontrado</p>
  else body = <TerminalView key={target.worktree.id} bridge={props.bridge} worktree={target.worktree} agentName={props.agentName} preferences={props.preferences} prefill={props.prefill} />
  return <section className="ade-terminal" aria-label="Terminal"><h3>Terminal</h3>{body}</section>
}

function TerminalView({ bridge, worktree, agentName, preferences, prefill }: { bridge: TerminalBridge; worktree: KnownWorktree; agentName?: string; preferences?: TerminalPreferences; prefill?: TerminalPrefill }) {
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
    void ctl.attach()
    return () => {
      observer.disconnect(); data.dispose(); host.current?.removeEventListener('paste', onPaste, true)
      ctl.detach(); xterm.dispose(); controller.current = null; term.current = null; fitAddon.current = null
    }
  }, [bridge, worktree.id])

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
        : <button type="button" className="ade-primary" disabled={phase.phase === 'opening'} onClick={open} aria-keyshortcuts="Control+`">
          {phase.phase === 'closed' || phase.phase === 'error' ? 'Abrir de novo' : 'Abrir terminal'} <kbd>Ctrl+`</kbd></button>}
    </div>
    {phase.phase === 'closed' && <p className="ade-terminal-note" role="status">{phase.message}</p>}
    {phase.phase === 'error' && <p className="ade-terminal-note" role="alert">{phase.message}</p>}
    {running && <p className="ade-terminal-help"><small>Copiar: Cmd+C / Ctrl+Shift+C · Colar: Cmd+V / Ctrl+Shift+V · Rolagem: roda do mouse ou Shift+PageUp</small></p>}
    <div ref={host} className={'ade-terminal-screen' + (running ? '' : ' is-idle')} aria-label={label} />
  </div>
}
