import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Execution } from '../../src/shared/domain'
import { handleTerminalKey, loadTerminalTarget, TerminalController, terminalPathFor, terminalShortcut, terminalTargetFor, type KnownWorktree, type TerminalBridge, type TerminalPhase } from '../../src/renderer/src/terminal-controller'
import { canFitTerminal, DEMO_MESSAGE, isTerminalInteractive, TerminalPanel, WEB_ONLY_MESSAGE } from '../../src/renderer/src/TerminalPanel'
import { Workspace } from '../../src/renderer/src/cerrado/Workspace'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { createIpeEvents, IPE_NOW } from '../../src/renderer/src/demo-ipe'
import { projectEvents } from '../../src/core/projector'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { palette } from '../../src/renderer/src/palette'

/** Main falso: uma sessão por worktree, saída separada por sessão, status como o do Main real. */
function fakeBridge(worktrees: KnownWorktree[]) {
  const calls: Array<{ method: string; args: unknown[] }> = []
  const listeners = new Map<string, Set<(data: string) => void>>()
  const status = new Map<string, { state: 'running' } | { state: 'closed'; exitCode: number | null; message: string }>()
  let next = 1
  const bridge: TerminalBridge = {
    worktrees: async () => worktrees.map((w) => ({ ...w })),
    sessions: async () => [],
    open: async (input) => {
      calls.push({ method: 'open', args: [input] })
      const worktreeId = 'worktreeId' in input ? input.worktreeId : ''
      const wt = worktrees.find((w) => w.id === worktreeId)
      if (!wt) return { error: 'worktree não encontrado' }
      if (wt.sessionId) return { sessionId: wt.sessionId, reused: true }
      wt.sessionId = `s${next++}`; status.set(wt.sessionId, { state: 'running' })
      return { sessionId: wt.sessionId, reused: false }
    },
    input: async (input) => { calls.push({ method: 'input', args: [input] }) },
    resize: async (...args) => { calls.push({ method: 'resize', args }) },
    close: async (sessionId) => { calls.push({ method: 'close', args: [sessionId] }); status.set(sessionId, { state: 'closed', exitCode: 137, message: 'sessão encerrada (código 137)' }); for (const w of worktrees) if (w.sessionId === sessionId) w.sessionId = null },
    status: async (sessionId) => status.get(sessionId) ?? null,
    subscribe: (sessionId, listener) => {
      const set = listeners.get(sessionId) ?? new Set(); set.add(listener); listeners.set(sessionId, set)
      return () => set.delete(listener)
    }
  }
  const emit = (sessionId: string, data: string) => listeners.get(sessionId)?.forEach((l) => l(data))
  const exit = (sessionId: string, code: number) => status.set(sessionId, { state: 'closed', exitCode: code, message: `sessão encerrada (código ${code})` })
  return { bridge, calls, emit, exit, listeners }
}

function screen() { const out: string[] = []; return { out, screen: { write: (d: string) => out.push(d), clear: () => out.splice(0) } } }
const make = (bridge: TerminalBridge, worktreeId: string) => {
  const phases: TerminalPhase[] = []; const s = screen()
  const ctl = new TerminalController(bridge, worktreeId, s.screen, (p) => phases.push(p), 60_000)
  return { ctl, phases, out: s.out }
}
const wts = (): KnownWorktree[] => [{ id: 'wt-a', path: '/ficticio/a', sessionId: null }, { id: 'wt-b', path: '/ficticio/b', sessionId: null }]
afterEach(() => vi.useRealTimers())

describe('A1b-2 · só por ação do usuário (item 2)', () => {
  it('montar não cria shell; sem sessão fica em "abrir terminal"', async () => {
    const fake = fakeBridge(wts())
    const { ctl } = make(fake.bridge, 'wt-a')
    await ctl.attach()
    expect(ctl.current).toEqual({ phase: 'idle' })
    expect(fake.calls.filter((c) => c.method === 'open')).toHaveLength(0)
  })
  it('o controlador nunca escreve no processo por conta própria: só tecla ou colar chegam ao input', async () => {
    const fake = fakeBridge(wts())
    const { ctl } = make(fake.bridge, 'wt-a')
    ctl.resize(100, 30)
    await ctl.open()
    fake.emit('s1', 'prompt$ ')
    expect(fake.calls.filter((c) => c.method === 'input')).toHaveLength(0)
    ctl.send('ls\r', 'key'); ctl.send('texto colado', 'paste'); ctl.send('', 'key')
    expect(fake.calls.filter((c) => c.method === 'input').map((c) => c.args[0])).toEqual([
      { sessionId: 's1', data: 'ls\r', kind: 'key' }, { sessionId: 's1', data: 'texto colado', kind: 'paste' }])
  })
  it('antes de abrir, teclas não vão a lugar nenhum', async () => {
    const fake = fakeBridge(wts())
    const { ctl } = make(fake.bridge, 'wt-a')
    ctl.send('rm -rf /\r', 'key')
    expect(fake.calls).toEqual([])
  })
})

describe('A1b-2 · trocar de agente/worktree com sessão aberta (caso de borda)', () => {
  it('a saída de A nunca aparece em B, e a sessão de A continua viva e volta com a tela', async () => {
    const fake = fakeBridge(wts())
    const a = make(fake.bridge, 'wt-a'); await a.ctl.open()
    fake.emit('s1', 'SAIDA_DE_A')
    a.ctl.detach() // selecionou B: a tela de A desmonta, a sessão fica
    const b = make(fake.bridge, 'wt-b'); await b.ctl.attach()
    expect(b.ctl.current).toEqual({ phase: 'idle' })
    fake.emit('s1', 'MAIS_DE_A')
    expect(b.out.join('')).not.toContain('A')
    expect(fake.calls.filter((c) => c.method === 'close')).toHaveLength(0)
    const back = make(fake.bridge, 'wt-a'); await back.ctl.attach()
    expect(back.ctl.current).toEqual({ phase: 'open', sessionId: 's1' })
    expect(fake.calls.filter((c) => c.method === 'open')).toHaveLength(1)
  })
  it('dois worktrees abertos: dois processos; fechar um não afeta o outro', async () => {
    const fake = fakeBridge(wts())
    const a = make(fake.bridge, 'wt-a'); const b = make(fake.bridge, 'wt-b')
    await a.ctl.open(); await b.ctl.open()
    await a.ctl.close()
    expect(a.ctl.current).toEqual({ phase: 'closed', message: 'sessão encerrada (código 137)' })
    expect(b.ctl.current).toEqual({ phase: 'open', sessionId: 's2' })
  })
})

describe('A1b-2 · fechar e reabrir (itens 4 e 8)', () => {
  it('fechar mostra "sessão encerrada (código N)"; abrir de novo cria um shell novo', async () => {
    const fake = fakeBridge(wts())
    const { ctl, out } = make(fake.bridge, 'wt-a'); await ctl.open()
    fake.emit('s1', 'TELA_ANTIGA')
    await ctl.close()
    expect(ctl.current).toEqual({ phase: 'closed', message: 'sessão encerrada (código 137)' })
    await ctl.open()
    expect(ctl.current).toEqual({ phase: 'open', sessionId: 's2' })
    expect(out.join('')).not.toContain('TELA_ANTIGA')
  })
  it('shell que sai sozinho (exit) aparece como encerrado na checagem periódica', async () => {
    vi.useFakeTimers()
    const fake = fakeBridge(wts())
    const phases: TerminalPhase[] = []
    const ctl = new TerminalController(fake.bridge, 'wt-a', screen().screen, (p) => phases.push(p), 1000)
    await ctl.open()
    fake.exit('s1', 0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(ctl.current).toEqual({ phase: 'closed', message: 'sessão encerrada (código 0)' })
  })
  it('worktree recusado pelo Main mostra o erro exato e oferece abrir de novo', async () => {
    const fake = fakeBridge(wts())
    const { ctl } = make(fake.bridge, 'wt-apagado')
    await ctl.open()
    expect(ctl.current).toEqual({ phase: 'error', message: 'worktree não encontrado' })
  })
  it('redimensionar manda colunas e linhas ao Main; tamanho inválido é ignorado', async () => {
    const fake = fakeBridge(wts())
    const { ctl } = make(fake.bridge, 'wt-a')
    ctl.resize(120, 33); await ctl.open(); ctl.resize(0, 0); ctl.resize(80, 24)
    expect(fake.calls.filter((c) => c.method === 'resize').map((c) => c.args)).toEqual([['s1', 120, 33], ['s1', 80, 24]])
  })
})

describe('A1b-2 · qual worktree abre para o agente selecionado (item 1)', () => {
  const exec = (agentId: string, workspacePath: string, startedAt: string, extra: Partial<Execution> = {}) =>
    ({ id: `${agentId}-${startedAt}`, agentId, workspacePath, startedAt, ...extra } as Execution)
  it('pasta da execução mais recente do agente; sem execução, a pasta do projeto', () => {
    const list = wts()
    const executions = [exec('ag-1', '/ficticio/a', '2026-12-13T10:00:00Z'), exec('ag-1', '/ficticio/b', '2026-12-13T11:00:00Z')]
    expect(terminalTargetFor('ag-1', executions, '/ficticio/a', list)).toEqual({ kind: 'ok', worktree: list[1] })
    expect(terminalTargetFor('ag-2', executions, '/ficticio/a', list)).toEqual({ kind: 'ok', worktree: list[0] })
  })
  it('execução já integrada faz fallback para a raiz do projeto em vez de abrir worktree encerrado', () => {
    const list = wts()
    const integrated = [exec('ag-1', '/ficticio/b', '2026-12-13T11:00:00Z', { integratedAt: '2026-12-13T12:00:00Z' })]
    expect(terminalPathFor('ag-1', integrated, '/ficticio/a')).toBe('/ficticio/a')
    expect(terminalTargetFor('ag-1', integrated, '/ficticio/a', list)).toEqual({ kind: 'ok', worktree: list[0] })
  })
  it('worktree da execução removido da lista conhecida faz fallback para a raiz do projeto', () => {
    const list = wts()
    expect(terminalTargetFor('ag-1', [exec('ag-1', '/ficticio/apagado', '2026-12-13T10:00:00Z')], '/ficticio/a', list)).toEqual({ kind: 'ok', worktree: list[0] })
    const withProjectKind: KnownWorktree[] = [{ id: 'wt-proj', path: '/ficticio/raiz', sessionId: null, kind: 'project' }]
    expect(terminalTargetFor('ag-1', [exec('ag-1', '/ficticio/apagado', '2026-12-13T10:00:00Z')], '/ficticio/outro', withProjectKind)).toEqual({ kind: 'ok', worktree: withProjectKind[0] })
  })
  it('quando nem o worktree da execução nem a raiz do projeto existem na lista, retorna "missing"', () => {
    expect(terminalTargetFor('ag-1', [exec('ag-1', '/ficticio/apagado', '2026-12-13T10:00:00Z')], '/ficticio/raiz-apagada', wts())).toEqual({ kind: 'missing', path: '/ficticio/apagado' })
  })
  it('execução nova cria worktree depois da primeira leitura: relê a lista e abre o terminal nele', async () => {
    const list = wts()
    const fake = fakeBridge(list)
    const before = [exec('ag-1', '/ficticio/a', '2026-12-13T10:00:00Z')]
    expect(await loadTerminalTarget(fake.bridge, 'ag-1', before, '/ficticio/a')).toEqual({ kind: 'ok', worktree: list[0] })
    list.push({ id: 'wt-novo', path: '/ficticio/novo', sessionId: null })
    const after = [...before, exec('ag-1', '/ficticio/novo', '2026-12-13T12:00:00Z')]
    expect(terminalPathFor('ag-1', after, '/ficticio/a')).toBe('/ficticio/novo')
    const target = await loadTerminalTarget(fake.bridge, 'ag-1', after, '/ficticio/a')
    expect(target).toEqual({ kind: 'ok', worktree: { id: 'wt-novo', path: '/ficticio/novo', sessionId: null } })
    const { ctl, phases } = make(fake.bridge, 'wt-novo')
    await ctl.open()
    expect(fake.calls.find((c) => c.method === 'open')?.args[0]).toMatchObject({ worktreeId: 'wt-novo' })
    expect(phases.at(-1)).toMatchObject({ phase: 'open' })
  })
  it('o painel relê os worktrees quando muda a pasta pedida, não só ao trocar agente/projeto', () => {
    const source = readFileSync('src/renderer/src/TerminalPanel.tsx', 'utf8')
    expect(source).toMatch(/\[props\.bridge, props\.agentId, props\.projectPath, props\.projectId, wantedPath\]/)
  })
  it('sem workspace nem worktree: nada para abrir', () => {
    expect(terminalTargetFor(undefined, [], undefined, [])).toEqual({ kind: 'none' })
  })
})

describe('A1b-2 · atalhos de teclado (itens 6 e 8)', () => {
  const key = (k: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, type: 'keydown', ...mods })
  it('Ctrl+` abre; Ctrl+Shift+C e Cmd+C copiam; Ctrl+Shift+V e Cmd+V colam; Ctrl+C continua indo ao shell', () => {
    expect(terminalShortcut(key('`', { ctrlKey: true }))).toBe('open')
    expect(terminalShortcut(key('C', { ctrlKey: true, shiftKey: true }))).toBe('copy')
    expect(terminalShortcut(key('V', { ctrlKey: true, shiftKey: true }))).toBe('paste')
    expect(terminalShortcut(key('c', { metaKey: true }))).toBe('copy')
    expect(terminalShortcut(key('C', { metaKey: true }))).toBe('copy')
    expect(terminalShortcut(key('v', { metaKey: true }))).toBe('paste')
    expect(terminalShortcut(key('V', { metaKey: true }))).toBe('paste')
    expect(terminalShortcut(key('c', { metaKey: true, altKey: true }))).toBeUndefined()
    expect(terminalShortcut(key('c', { metaKey: true, ctrlKey: true }))).toBeUndefined()
    expect(terminalShortcut(key('c', { ctrlKey: true }))).toBeUndefined()
    expect(terminalShortcut(key('`'))).toBeUndefined()
  })
})

describe('A1b-2 · versão web e demonstração (item 6)', () => {
  it('sem ponte do Electron aparece "Terminal só no app desktop.", sem simulação', () => {
    const html = renderToStaticMarkup(createElement(TerminalPanel, { executions: [] }))
    expect(html).toContain(WEB_ONLY_MESSAGE)
    expect(html).not.toContain('xterm')
    expect(html).not.toContain('Abrir terminal')
  })
  it('na demonstração fictícia o terminal fica desligado', () => {
    const html = renderToStaticMarkup(createElement(TerminalPanel, { executions: [], demo: true, bridge: fakeBridge(wts()).bridge }))
    expect(html).toContain(DEMO_MESSAGE)
  })
  it('xterm em modo leitor de tela, com rolagem e rótulo acessível', () => {
    const source = readFileSync('src/renderer/src/TerminalPanel.tsx', 'utf8')
    expect(source).toContain('screenReaderMode: true')
    expect(source).toContain('scrollback: preferences?.scrollback ?? 5000,')
    expect(source).toContain("setAttribute('aria-label'")
  })
})

describe('A1b-2 · contraste da dica de atalho (item 6)', () => {
  it('kbd sem opacidade: texto branco sobre o botão verde fica em ≥ 4,5:1', () => {
    const css = readFileSync('src/renderer/src/ade.css', 'utf8')
    const rule = css.match(/\.ade-terminal-bar kbd \{([^}]*)\}/)?.[1] ?? ''
    expect(rule).not.toMatch(/opacity/)
    const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
    expect((lum('#ffffff') + 0.05) / (lum(palette.primary) + 0.05)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('moldura do terminal', () => {
  const css = readFileSync('src/renderer/src/ade.css', 'utf8')
  const rule = (selector: string) => css.split('\n').find((line) => line.startsWith(selector + ' {')) ?? ''

  it('a altura lida pelo FitAddon não inclui margem nem borda, para a última linha não cobrir a borda de baixo', () => {
    expect(rule('.ade-terminal-screen')).toContain('box-sizing: content-box')
  })

  it('com foco mostra o anel do app, por dentro da área de rolagem e sem apagá-lo quando o terminal está parado', () => {
    expect(rule('.ade-terminal-screen:focus-within')).toContain('outline: 3px solid var(--color-focus); outline-offset: -3px')
    expect(rule('.ade-terminal-screen.is-idle:focus-within')).toContain('opacity: 1')
  })
})

describe('Escopo C · trocar de modo não perde o terminal nem expõe terminal oculto', () => {
  const fakeHost = (opts: { connected?: boolean; hiddenAncestor?: boolean; width?: number; height?: number } = {}) => ({
    isConnected: opts.connected ?? true,
    clientWidth: opts.width ?? 608,
    clientHeight: opts.height ?? 320,
    closest: (selector: string) => (opts.hiddenAncestor && selector.includes('[hidden]') ? ({} as Element) : null)
  }) as unknown as HTMLElement

  it('terminal oculto ou inerte não é interativo nem aceita fit com tamanho zero', () => {
    expect(isTerminalInteractive(null)).toBe(false)
    expect(isTerminalInteractive(fakeHost({ connected: false }))).toBe(false)
    expect(isTerminalInteractive(fakeHost({ hiddenAncestor: true }))).toBe(false)
    expect(isTerminalInteractive(fakeHost())).toBe(true)

    expect(canFitTerminal(null)).toBe(false)
    expect(canFitTerminal(fakeHost({ hiddenAncestor: true }))).toBe(false)
    expect(canFitTerminal(fakeHost({ width: 0, height: 320 }))).toBe(false)
    expect(canFitTerminal(fakeHost({ width: 608, height: 0 }))).toBe(false)
    expect(canFitTerminal(fakeHost({ width: 411, height: 320 }))).toBe(true)
  })

  it('Workspace no modo Escritório mantém .cz-center montado, porém oculto, inerte e fora do leitor de tela', () => {
    const events = createIpeEvents()
    const state = projectEvents(events)
    const projectId = Object.keys(state.projects)[0]
    const agents = Object.values(state.agents).filter((a) => a.projectId === projectId)
    const operational = projectOperational(state, { now: Date.parse(IPE_NOW), projectId })
    const cast = castFor(events, agents, projectId)
    const workAgents = cast.map((member) => {
      const ag = operational.agents.find((a) => a.id === member.agentId)!
      return { id: ag.id, name: ag.name, state: ag.state as 'idle', reason: ag.reason, member, requests: [] }
    })
    const baseProps = {
      demo: true,
      agents: workAgents,
      selectedAgentId: workAgents[0].id,
      onSelectAgent: () => {},
      onOpenSession: () => {},
      requests: [],
      onOpenRequest: () => {},
      nextRequestControl: null,
      timeline: [],
      files: [],
      terminal: createElement('div', { 'data-testid': 'terminal-slot' }, 'terminal-ficticio'),
      projection: operational,
      miranteMessages: [],
      draft: '',
      onDraft: () => {},
      onSend: () => {},
      canSend: false,
      busy: false,
      onMiranteSend: () => {},
      onDrawer: () => {},
      usage: []
    }
    const officeHtml = renderToStaticMarkup(createElement(Workspace, { ...baseProps, mode: 'office' }))
    expect(officeHtml).toMatch(/<section[^>]*class="cz-center"[^>]*hidden=""[^>]*inert=""[^>]*aria-hidden="true"/)
    expect(officeHtml).toMatch(/<section[^>]*class="cz-center"[^>]*style="display:none"/)

    const adeHtml = renderToStaticMarkup(createElement(Workspace, { ...baseProps, mode: 'ade' }))
    const adeCenter = adeHtml.match(/<section[^>]*class="cz-center"[^>]*>/)?.[0] ?? ''
    expect(adeCenter).not.toContain('hidden')
    expect(adeCenter).not.toContain('inert')
    expect(adeCenter).not.toContain('aria-hidden')
  })

  it('App mantém Workspace montado (oculto e inerte) ao visitar Atividade e Configurações', () => {
    const appSource = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(appSource).not.toMatch(/\{workMode && <div[^>]*className="cz-panel-host"/)
    expect(appSource).toMatch(/hidden=\{!workMode\}/)
    expect(appSource).toMatch(/aria-hidden=\{!workMode \|\| undefined\}/)
  })

  it('TerminalPanel protege Ctrl+`, foco automático e ResizeObserver contra terminal oculto', () => {
    const source = readFileSync('src/renderer/src/TerminalPanel.tsx', 'utf8')
    expect(source).toContain('isTerminalInteractive(host.current)')
    expect(source).toContain('canFitTerminal(host.current)')
  })
})

describe('handleTerminalKey · copiar e colar sem colar duas vezes', () => {
  const base = { ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, type: 'keydown' }
  const setup = (selection = 'texto selecionado', clipboardText = 'texto colado') => {
    const calls = { write: [] as string[], paste: [] as string[], prevented: 0 }
    const deps = {
      hasSelection: () => selection !== '', getSelection: () => selection,
      clipboard: { writeText: async (text: string) => { calls.write.push(text) }, readText: async () => clipboardText },
      paste: (text: string) => { calls.paste.push(text) }
    }
    const event = (key: string, mods: Partial<typeof base> = {}) => ({ ...base, key, ...mods, preventDefault: () => { calls.prevented += 1 } })
    return { calls, deps, event }
  }

  it('Cmd+V cancela o paste nativo (preventDefault), lê o clipboard uma vez e envia como paste', async () => {
    const { calls, deps, event } = setup()
    expect(handleTerminalKey(event('v', { metaKey: true }), deps)).toBe(false)
    await Promise.resolve(); await Promise.resolve()
    expect(calls.prevented).toBe(1)
    expect(calls.paste).toEqual(['texto colado'])
  })

  it('Cmd+C copia só com seleção e sempre cancela o padrão do navegador', async () => {
    const withSelection = setup()
    expect(handleTerminalKey(withSelection.event('c', { metaKey: true }), withSelection.deps)).toBe(false)
    expect(withSelection.calls.write).toEqual(['texto selecionado'])
    const empty = setup('')
    expect(handleTerminalKey(empty.event('c', { metaKey: true }), empty.deps)).toBe(false)
    expect(empty.calls.write).toEqual([])
    expect(empty.calls.prevented).toBe(1)
  })

  it('keyup não repete a ação; Ctrl+C e teclas comuns seguem ao shell', async () => {
    const { calls, deps, event } = setup()
    expect(handleTerminalKey(event('v', { metaKey: true, type: 'keyup' }), deps)).toBe(true)
    await Promise.resolve()
    expect(calls.paste).toEqual([])
    expect(handleTerminalKey(event('c', { ctrlKey: true }), deps)).toBe(true)
    expect(handleTerminalKey(event('a'), deps)).toBe(true)
    expect(calls.prevented).toBe(0)
  })
  it('aceita um KeyboardEvent real, cujos campos vivem no protótipo (getters), sem lançar', async () => {
    class FakeKeyboardEvent {
      constructor(private readonly init: { key: string; type: string; ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean; altKey?: boolean }) {}
      get key() { return this.init.key }
      get type() { return this.init.type }
      get ctrlKey() { return !!this.init.ctrlKey }
      get shiftKey() { return !!this.init.shiftKey }
      get metaKey() { return !!this.init.metaKey }
      get altKey() { return !!this.init.altKey }
      preventDefault() {}
    }
    const { calls, deps } = setup()
    const ev = (key: string, mods: { metaKey?: boolean } = {}) => new FakeKeyboardEvent({ key, type: 'keydown', ...mods })
    expect(handleTerminalKey(ev('a'), deps)).toBe(true)
    expect(handleTerminalKey(ev('c', { metaKey: true }), deps)).toBe(false)
    expect(calls.write).toEqual(['texto selecionado'])
    expect(handleTerminalKey(ev('v', { metaKey: true }), deps)).toBe(false)
    await Promise.resolve(); await Promise.resolve()
    expect(calls.paste).toEqual(['texto colado'])
  })
})
