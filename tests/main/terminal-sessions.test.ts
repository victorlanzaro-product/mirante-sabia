import { createRequire } from 'node:module'
import { mkdtempSync, realpathSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerTerminalIpc, TERMINAL_CHANNELS } from '../../src/main/terminal/terminal-ipc'
import { sessionMembers } from '../../src/main/terminal/terminal-service'
import { reportClaudeStatus } from '../../src/main/terminal/terminal-service'
import { closedMessage, ENV_ALLOWLIST, minimalEnv, terminalHistory, TerminalSessions, type ShellFactory, type ShellProcess, type ShellSpawnOptions, type TerminalEvent } from '../../src/main/terminal/terminal-sessions'
import { PROGRAM_STATUS_QUERY_REPLY } from '../../src/main/terminal/program-status'

/** node-pty é compilado para o Electron; sob Node comum o módulo nativo não carrega. Rode `npm run test:pty`. */
const ptyLoads = (() => { try { createRequire(import.meta.url)('node-pty'); return true } catch { return false } })()
const ptyShellFactory: ShellFactory = ptyLoads ? (await import('../../src/main/terminal/pty-shell')).ptyShellFactory : () => { throw new Error('node-pty indisponível') }

/** Processo falso: guarda o que recebeu e deixa o teste emitir saída e saída do processo. */
function fakeFactory() {
  const spawned: Array<{ options: ShellSpawnOptions; written: string[]; emit: (data: string) => void; exit: (code: number) => void; pid: number }> = []
  let nextPid = 1000
  const factory: ShellFactory = (options) => {
    let onData: (data: string) => void = () => {}
    let onExit: (code: number) => void = () => {}
    const record = { options, written: [] as string[], emit: (data: string) => onData(data), exit: (code: number) => onExit(code), pid: nextPid++ }
    spawned.push(record)
    const shell: ShellProcess = { pid: record.pid, write: (data) => record.written.push(data), resize: () => {}, onData: (listener) => { onData = listener }, onExit: (listener) => { onExit = listener } }
    return shell
  }
  return { factory, spawned }
}

// No Windows `/projetos/...` é absoluto, mas `normalize` troca as barras; o Main exige o caminho já normalizado.
const fixturePath = (path: string) => normalize(resolve(path))
const worktrees = [{ id: 'wt-a', path: fixturePath('/projetos/ficticio/wt-a') }, { id: 'wt-b', path: fixturePath('/projetos/ficticio/wt-b') }]
function setup(overrides: Partial<ConstructorParameters<typeof TerminalSessions>[0]> = {}) {
  const fake = fakeFactory()
  const events: TerminalEvent[] = []
  const kills: Array<[number, NodeJS.Signals]> = []
  const sessions = new TerminalSessions({
    projectId: 'project-ficticio', spawn: fake.factory, publish: (event) => { events.push(event) }, knownWorktrees: () => worktrees,
    exists: () => true, sourceEnv: { PATH: '/usr/bin:/bin', HOME: '/home/ficticio', SHELL: '/bin/sh', MIRANTE_TESTE_SEGREDO: 'nao-pode-vazar', ELECTRON_RUN_AS_NODE: '1' },
    kill: (pid, signal) => { kills.push([pid, signal]) }, killGraceMs: 50, now: () => '2026-12-13T12:00:00.000Z', ...overrides
  })
  return { sessions, fake, events, kills }
}

describe('A1b-1 · uma sessão por worktree (item 1)', () => {
  it('abre no diretório do worktree e reabrir no mesmo worktree reusa a sessão', () => {
    const { sessions, fake } = setup()
    const first = sessions.open({ worktreeId: 'wt-a' })
    const again = sessions.open({ worktreeId: 'wt-a' })
    expect(first.reused).toBe(false)
    expect(again).toEqual({ sessionId: first.sessionId, reused: true })
    expect(fake.spawned).toHaveLength(1)
    expect(fake.spawned[0].options.cwd).toBe(fixturePath('/projetos/ficticio/wt-a'))
  })
})

describe('A1b-1 · só por ação do usuário; o app nunca escreve (item 2)', () => {
  it('criar o gerenciador não abre shell nenhum', () => {
    const { fake } = setup()
    expect(fake.spawned).toHaveLength(0)
  })
  it('só tecla ou colar chegam ao processo; qualquer outra origem é recusada', () => {
    const { sessions, fake } = setup()
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    sessions.input({ sessionId, data: 'ls\r', kind: 'key' })
    sessions.input({ sessionId, data: 'echo colado', kind: 'paste' })
    for (const bad of [{ sessionId, data: 'rm -rf /\r' }, { sessionId, data: 'x', kind: 'app' }, { sessionId, data: 'x', kind: 'key', extra: 1 }, 'ls']) {
      expect(() => sessions.input(bad)).toThrow()
    }
    expect(fake.spawned[0].written).toEqual(['ls\r', 'echo colado'])
  })
  it('o módulo não tem caminho para o app escrever sem tecla ou colar', () => {
    const { sessions, fake } = setup()
    sessions.open({ worktreeId: 'wt-a' })
    expect(fake.spawned[0].written).toEqual([])
  })
})

describe('A1b-1 · isolamento (item 3)', () => {
  it('o IPC recusa caminho, ../ e comando escolhidos pelo renderer', () => {
    const { sessions, fake } = setup()
    for (const bad of [{ worktreeId: '../wt-a' }, { worktreeId: '/etc' }, { worktreeId: 'wt-a', command: '/bin/bash' }, { worktreeId: 'wt-a', cwd: '/' }, { path: fixturePath('/projetos/ficticio/wt-a') }, { worktreeId: 'desconhecido' }, null, 'wt-a']) {
      expect(() => sessions.open(bad)).toThrow()
    }
    expect(fake.spawned).toHaveLength(0)
  })
  it('ambiente mínimo por lista permitida; MIRANTE_TESTE_SEGREDO não passa', () => {
    const { sessions, fake } = setup()
    sessions.open({ worktreeId: 'wt-a' })
    const env = fake.spawned[0].options.env
    expect(Object.keys(env).every((key) => (ENV_ALLOWLIST as readonly string[]).includes(key))).toBe(true)
    expect(env).not.toHaveProperty('MIRANTE_TESTE_SEGREDO')
    expect(env).not.toHaveProperty('ELECTRON_RUN_AS_NODE')
    expect(fake.spawned[0].options.command).toBe('/bin/sh')
    expect(fake.spawned[0].options.args).toEqual([])
  })
  it('SHELL relativo não vira comando', () => {
    expect(minimalEnv({ SHELL: 'sh' }).SHELL).toBe('sh')
    const { sessions, fake } = setup({ sourceEnv: { SHELL: './malicioso' } })
    sessions.open({ worktreeId: 'wt-a' })
    expect(fake.spawned[0].options.command).toBe('/bin/sh')
  })
})

describe('A1b-1 · fechar e reabrir (item 4)', () => {
  it('fechar manda SIGTERM ao grupo e SIGKILL após o prazo; mostra o código', async () => {
    const { sessions, fake, kills } = setup()
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    sessions.close(sessionId)
    expect(kills).toEqual([[-fake.spawned[0].pid, 'SIGTERM']])
    await new Promise((r) => setTimeout(r, 80))
    expect(kills).toEqual([[-fake.spawned[0].pid, 'SIGTERM'], [-fake.spawned[0].pid, 'SIGKILL']])
    fake.spawned[0].exit(137)
    expect(sessions.status(sessionId)).toEqual({ state: 'closed', exitCode: 137, message: 'sessão encerrada (código 137)' })
  })
  it('se o processo sai antes do prazo, não manda SIGKILL', async () => {
    const { sessions, fake, kills } = setup()
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    sessions.close(sessionId); fake.spawned[0].exit(143)
    await new Promise((r) => setTimeout(r, 80))
    expect(kills.map(([, signal]) => signal)).toEqual(['SIGTERM'])
  })
  it('reabrir depois de fechar cria um shell novo', () => {
    const { sessions, fake } = setup()
    const first = sessions.open({ worktreeId: 'wt-a' })
    fake.spawned[0].exit(0)
    const second = sessions.open({ worktreeId: 'wt-a' })
    expect(second.reused).toBe(false); expect(second.sessionId).not.toBe(first.sessionId); expect(fake.spawned).toHaveLength(2)
    expect(() => sessions.input({ sessionId: first.sessionId, data: 'x', kind: 'key' })).toThrow(closedMessage(0))
  })
  it('fechar o app encerra todas as sessões', () => {
    const { sessions, fake, kills } = setup()
    sessions.open({ worktreeId: 'wt-a' }); sessions.open({ worktreeId: 'wt-b' })
    sessions.closeAll()
    expect(kills).toEqual([[-fake.spawned[0].pid, 'SIGTERM'], [-fake.spawned[1].pid, 'SIGTERM']])
  })
})

describe('A1b-1 · Event Log sem conteúdo (item 5)', () => {
  it('registra só opened e closed, sem nada do que passou no terminal', () => {
    const { sessions, fake, events } = setup()
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    fake.spawned[0].emit('SEGREDO_NA_TELA=123\n')
    sessions.input({ sessionId, data: 'export TOKEN=abc\r', kind: 'key' })
    fake.spawned[0].exit(0)
    expect(events.map((event) => event.type)).toEqual(['terminal.opened', 'terminal.closed'])
    expect(JSON.stringify(events)).not.toMatch(/SEGREDO_NA_TELA|TOKEN=abc/)
    expect(events[1].payload).toMatchObject({ worktreeId: 'wt-a', exitCode: 0, closedAt: '2026-12-13T12:00:00.000Z', reason: 'exited' })
  })
  it('a tela fica só na memória da sessão e é entregue a quem assina', () => {
    const { sessions, fake } = setup()
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    fake.spawned[0].emit('olá ')
    const got: string[] = []
    sessions.subscribe(sessionId, (data) => got.push(data))
    fake.spawned[0].emit('mundo')
    expect(got).toEqual(['olá ', 'mundo'])
  })
  it('sessão de shell não recebe estado de agente nem grava o sinal no Event Log', () => {
    const { sessions, events } = setup()
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    sessions.reportActivity({ sessionId, state: 'waiting', kind: 'question', source: 'osc', at: '2026-12-13T12:00:00.000Z' })
    expect(sessions.activityFor(sessionId)).toBeUndefined()
    expect(events.map((event) => event.type)).toEqual(['terminal.opened'])
  })
})

describe('atividade de agentes por CLI simulada', () => {
  const conversationId = '4a2b73f2-cd31-47da-9c0c-f5e33029e196'

  it('responde à sonda uma vez, registra só estado do Codex e entrega o fluxo bruto sem alteração', () => {
    const { sessions, fake, events } = setup()
    const opened = sessions.openAgent({ worktreeId: 'wt-a', agent: 'codex-cli', conversationId, command: '/bin/codex', args: [] })
    const received: string[] = []
    sessions.subscribe(opened.sessionId, (data) => received.push(data))
    const raw = `texto antes\u001b]7501;?\u001b\\\u001b]7501;state=working:msg=mensagem privada\u0007texto depois`
    fake.spawned[0].emit(raw)
    expect(fake.spawned[0].written).toEqual([PROGRAM_STATUS_QUERY_REPLY])
    expect(received).toEqual([raw])
    expect(sessions.activityFor(opened.sessionId)).toMatchObject({ state: 'working' })
    expect(JSON.stringify(events)).not.toMatch(/mensagem privada|texto antes|texto depois/)
  })

  it('ignora OSC no Claude quando hooks estão ativos e aceita só sessão/conversa correspondente', () => {
    const { sessions, fake, events } = setup()
    const opened = sessions.openAgent({ worktreeId: 'wt-a', agent: 'claude-code', conversationId, command: '/bin/claude', args: [], statusToken: 'mirante_hook_' + 'a'.repeat(64) })
    fake.spawned[0].emit('\u001b]7501;state=blocked:kind=question\u0007')
    expect(sessions.activityFor(opened.sessionId)).toBeUndefined()
    expect(reportClaudeStatus(sessions, 'project-ficticio', opened.sessionId, { hook_event_name: 'PermissionRequest', session_id: 'wrong' })).toBe(false)
    expect(reportClaudeStatus(sessions, 'project-ficticio', opened.sessionId, { hook_event_name: 'PermissionRequest', session_id: conversationId, tool_input: { prompt: 'segredo fictício' } }, () => '2026-12-21T12:00:00.000Z')).toBe(true)
    expect(sessions.activityFor(opened.sessionId)).toMatchObject({ state: 'waiting', kind: 'permission' })
    expect(JSON.stringify(events)).not.toContain('segredo fictício')
  })

  it('fecha o endpoint de status e para de responder à sonda ao encerrar o agente', () => {
    const closed: string[] = []
    const { sessions, fake } = setup({ closeStatus: (sessionId) => closed.push(sessionId) })
    const opened = sessions.openAgent({ worktreeId: 'wt-a', agent: 'codex-cli', conversationId, command: '/bin/codex', args: [] })
    sessions.close(opened.sessionId)
    fake.spawned[0].emit('\u001b]7501;?\u001b\\')
    expect(closed).toEqual([opened.sessionId])
    expect(fake.spawned[0].written).toEqual([])
    fake.spawned[0].exit(143)
  })

  it('associa hook de continuação ao id da conversa do provedor, sem confundir UUID do app', () => {
    const { sessions, fake } = setup()
    const providerConversationId = '4a2b73f2-cd31-47da-9c0c-f5e33029e196'
    const appConversationId = '5b3c84a3-de42-48eb-8d1d-06f4413af2a7'
    const opened = sessions.openAgent({ worktreeId: 'wt-a', agent: 'claude-code', conversationId: appConversationId,
      providerConversationId, command: '/bin/claude', args: [], statusToken: 'mirante_hook_' + 'c'.repeat(64) })
    expect(reportClaudeStatus(sessions, 'project-ficticio', opened.sessionId,
      { hook_event_name: 'UserPromptSubmit', session_id: appConversationId })).toBe(false)
    expect(reportClaudeStatus(sessions, 'project-ficticio', opened.sessionId,
      { hook_event_name: 'UserPromptSubmit', session_id: providerConversationId })).toBe(true)
    expect(sessions.projectForSession(opened.sessionId)).toBe('project-ficticio')
    expect(fake.spawned).toHaveLength(1)
  })
})

describe('A1b-1 · casos de borda', () => {
  it('trocar de A para B: a saída de A não chega em B e A continua viva', () => {
    const { sessions, fake } = setup()
    const a = sessions.open({ worktreeId: 'wt-a' }); const b = sessions.open({ worktreeId: 'wt-b' })
    const seenB: string[] = []
    sessions.subscribe(b.sessionId, (data) => seenB.push(data))
    fake.spawned[0].emit('saida-de-A')
    expect(seenB).toEqual([])
    expect(sessions.status(a.sessionId)).toEqual({ state: 'running' })
    expect(sessions.sessionFor('wt-b')).toBe(b.sessionId)
  })
  it('worktree apagado ou movido recusa com "worktree não encontrado"', () => {
    const { sessions, fake } = setup({ exists: () => false })
    expect(() => sessions.open({ worktreeId: 'wt-a' })).toThrow('worktree não encontrado')
    expect(fake.spawned).toHaveLength(0)
  })
  it('opened sem closed no log (app caiu) é lido como encerrado, sem recriar processo', () => {
    const { fake } = setup()
    const history = terminalHistory([
      { type: 'terminal.opened', payload: { sessionId: 's1', worktreeId: 'wt-a' } },
      { type: 'terminal.opened', payload: { sessionId: 's2', worktreeId: 'wt-b' } },
      { type: 'terminal.closed', payload: { sessionId: 's2', worktreeId: 'wt-b', exitCode: 0, reason: 'exited' } }
    ])
    expect(history.get('s1')).toEqual({ worktreeId: 'wt-a', state: 'closed', exitCode: null, reason: 'app_crashed' })
    expect(history.get('s2')).toMatchObject({ state: 'closed', exitCode: 0 })
    expect(fake.spawned).toHaveLength(0)
  })
  it('o IPC devolve erro legível e não deixa o renderer abrir por caminho', async () => {
    const { sessions, fake } = setup()
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
    registerTerminalIpc({ handle: (channel, handler) => { handlers.set(channel, handler as never) } }, sessions)
    const sender = { id: 1, send: vi.fn() }
    expect(await handlers.get(TERMINAL_CHANNELS.open)!({ sender }, { worktreeId: '../../etc' })).toEqual({ error: 'worktree inválido' })
    expect(await handlers.get(TERMINAL_CHANNELS.open)!({ sender }, { worktreeId: 'wt-a', command: 'bash' })).toEqual({ error: 'o renderer só pode pedir o terminal de um worktree' })
    expect(fake.spawned).toHaveLength(0)
    const opened = await handlers.get(TERMINAL_CHANNELS.open)!({ sender }, { worktreeId: 'wt-a' }) as { sessionId: string }
    await handlers.get(TERMINAL_CHANNELS.subscribe)!({ sender }, opened.sessionId)
    fake.spawned[0].emit('oi')
    expect(sender.send).toHaveBeenCalledWith(TERMINAL_CHANNELS.data, opened.sessionId, 'oi')
  })
})

// Integração com shell real (child_process em grupo próprio; sem PTY até o node-pty compilar aqui).
// O terminal embutido ainda não tem suporte no Windows: estes casos usam `/bin/sh`, `pwd` e `stty`.
describe.runIf(ptyLoads && process.platform !== 'win32')('A1b-1 · shell real (node-pty)', () => {
  const dirs: string[] = []
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
  const tempWorktree = (name: string) => { const dir = realpathSync(mkdtempSync(join(tmpdir(), `a1b-${name}-`))); dirs.push(dir); return { id: name, path: dir } }
  const until = async (check: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 20)) } }
  const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

  it('dois worktrees, dois processos, cada um no seu pwd; env sem segredo; fechar um não afeta o outro', async () => {
    const a = tempWorktree('wt-a'), b = tempWorktree('wt-b')
    const sessions = new TerminalSessions({
      projectId: 'project-ficticio', spawn: ptyShellFactory, publish: () => {}, knownWorktrees: () => [a, b], exists: existsSync,
      sourceEnv: { ...process.env, SHELL: '/bin/sh', MIRANTE_TESTE_SEGREDO: 'nao-pode-vazar' }, kill: (pid, signal) => process.kill(pid, signal), sessionMembers, killGraceMs: 300
    })
    const sa = sessions.open({ worktreeId: 'wt-a' }).sessionId, sb = sessions.open({ worktreeId: 'wt-b' }).sessionId
    let outA = '', outB = ''
    sessions.subscribe(sa, (data) => { outA += data }); sessions.subscribe(sb, (data) => { outB += data })
    sessions.input({ sessionId: sa, data: 'echo "PWD=$(pwd)"; env; sleep 30 & echo FILHO=$!\n', kind: 'key' })
    sessions.input({ sessionId: sb, data: 'echo "PWD=$(pwd)"\n', kind: 'key' })
    await until(() => /FILHO=\d+/.test(outA) && outB.includes(`PWD=${b.path}`))
    expect(outA).toContain(`PWD=${a.path}`)
    expect(outB).toContain(`PWD=${b.path}`)
    expect(outB).not.toContain(a.path)
    expect(outA).not.toContain('MIRANTE_TESTE_SEGREDO')
    const child = Number(/FILHO=(\d+)/.exec(outA)![1])
    expect(alive(child)).toBe(true)

    sessions.close(sa)
    await until(() => sessions.status(sa)?.state === 'closed' && !alive(child))
    expect(sessions.status(sb)).toEqual({ state: 'running' })
    sessions.input({ sessionId: sb, data: 'echo ainda-viva\n', kind: 'key' })
    await until(() => outB.includes('ainda-viva\r\n'))
    sessions.closeAll()
    await until(() => sessions.status(sb)?.state === 'closed')
  })

  const realSessions = (wt: { id: string; path: string }) => new TerminalSessions({
    projectId: 'project-ficticio', spawn: ptyShellFactory, publish: () => {}, knownWorktrees: () => [wt], exists: existsSync,
    sourceEnv: { ...process.env, SHELL: '/bin/sh' }, kill: (pid, signal) => process.kill(pid, signal), sessionMembers, killGraceMs: 300
  })

  it('PTY real: redimensionar chega ao processo (stty size)', async () => {
    const wt = tempWorktree('wt-r'); const sessions = realSessions(wt)
    const { sessionId } = sessions.open({ worktreeId: wt.id }); let out = ''
    sessions.subscribe(sessionId, (data) => { out += data })
    sessions.resize(sessionId, 100, 40)
    sessions.input({ sessionId, data: 'echo "TAM=$(stty size)"\n', kind: 'key' })
    await until(() => out.includes('TAM=40 100'))
    sessions.closeAll(); await until(() => sessions.status(sessionId)?.state === 'closed')
  })

  it('shell que sai sozinho (exit) não deixa job em segundo plano órfão', async () => {
    const wt = tempWorktree('wt-x'); const sessions = realSessions(wt)
    const { sessionId } = sessions.open({ worktreeId: wt.id }); let out = ''
    sessions.subscribe(sessionId, (data) => { out += data })
    sessions.input({ sessionId, data: 'sleep 30 & echo FILHO=$!\n', kind: 'key' })
    await until(() => /FILHO=\d+/.test(out))
    const child = Number(/FILHO=(\d+)/.exec(out)![1])
    sessions.input({ sessionId, data: 'exit\n', kind: 'key' })
    await until(() => sessions.status(sessionId)?.state === 'closed' && !alive(child))
  })
})

describe('A1b-2 · assinar de novo a mesma sessão (trocar de agente e voltar)', () => {
  it('a saída chega uma vez só, sem listener duplicado no Main', async () => {
    const { sessions, fake } = setup()
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
    const sent: unknown[][] = []
    const sender = { id: 7, send: (...args: unknown[]) => sent.push(args) }
    registerTerminalIpc({ handle: (channel, handler) => handlers.set(channel, handler as never) }, sessions)
    const { sessionId } = sessions.open({ worktreeId: 'wt-a' })
    handlers.get(TERMINAL_CHANNELS.subscribe)!({ sender }, sessionId)
    handlers.get(TERMINAL_CHANNELS.subscribe)!({ sender }, sessionId)
    handlers.get(TERMINAL_CHANNELS.subscribe)!({ sender }, sessionId)
    fake.spawned[0].emit('UMA_VEZ')
    expect(sent.filter((m) => m[2] === 'UMA_VEZ')).toHaveLength(1)
  })
})

describe('GP-a-UI · terminal no escopo do projeto ativo', () => {
  it('abre no projeto ativo e fecha no mesmo projeto mesmo depois da troca', () => {
    let active = 'project-a'
    const { sessions, fake, events } = setup({ projectId: () => active })
    sessions.open({ worktreeId: 'wt-a' })
    active = 'project-b'
    fake.spawned[0].exit(0)
    sessions.open({ worktreeId: 'wt-b' })
    expect(events.map((event) => [event.type, event.projectId])).toEqual([['terminal.opened', 'project-a'], ['terminal.closed', 'project-a'], ['terminal.opened', 'project-b']])
    expect(sessions.hasRunning()).toBe(true)
  })
})
