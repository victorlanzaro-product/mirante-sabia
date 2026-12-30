import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { TERMINAL_CHANNELS } from '../../src/main/terminal/terminal-ipc'
import { closeInterrupted, listWorktrees, registerTerminalService, sessionMembers, worktreeId } from '../../src/main/terminal/terminal-service'
import { TerminalSessions, type ShellFactory } from '../../src/main/terminal/terminal-sessions'

/** node-pty é compilado para o Electron; sob Node comum o módulo nativo não carrega. Rode `npm run test:pty`. */
const ptyLoads = (() => { try { createRequire(import.meta.url)('node-pty'); return true } catch { return false } })()
const ptyShellFactory: ShellFactory = ptyLoads ? (await import('../../src/main/terminal/pty-shell')).ptyShellFactory : () => { throw new Error('node-pty indisponível') }

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const tempDir = () => { const dir = realpathSync(mkdtempSync(join(tmpdir(), 'a1b1-svc-'))); dirs.push(dir); return dir }

function fakeIpc() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const sent: unknown[][] = []
  const sender = { id: 1, send: (...args: unknown[]) => sent.push(args) }
  return { ipc: { handle: (channel: string, handler: (event: never, ...args: unknown[]) => unknown) => handlers.set(channel, handler as never) },
    invoke: (channel: string, ...args: unknown[]) => Promise.resolve(handlers.get(channel)!({ sender }, ...args)), sent, handlers }
}
const until = async (check: () => boolean) => { for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20)); expect(check()).toBe(true) }

describe('A1b-1 · worktrees conhecidos vêm do Main', () => {
  it('lista a pasta do projeto e os worktrees do Git, com id estável e sem caminho relativo', async () => {
    const porcelain = 'worktree /p/main\nHEAD abc\n\nworktree /p/wt-1\nHEAD def\n\nworktree rel/x\n'
    const list = await listWorktrees('/p/main', () => porcelain)
    expect(list.map((w) => w.path)).toEqual([normalize('/p/main'), normalize('/p/wt-1')])
    expect(list[1].id).toBe(worktreeId(normalize('/p/wt-1')))
    expect(list[1].id).toMatch(/^wt-[0-9a-f]{16}$/)
  })
  it('pasta sem Git: só a própria pasta', async () => {
    expect(await listWorktrees('/p/x', () => { throw new Error('not a git repo') })).toEqual([{ id: worktreeId(normalize('/p/x')), path: normalize('/p/x') }])
  })
})

// O terminal embutido ainda não tem suporte no Windows: o shell real depende de `/bin/sh`.
describe.runIf(ptyLoads && process.platform !== 'win32')('A1b-1 · serviço ligado ao Event Log e ao IPC (shell real, node-pty)', () => {
  it('abre só worktree listado, roda no pwd certo, publica só opened/closed e mata tudo na saída', async () => {
    const repo = tempDir()
    execFileSync('git', ['init', '-q', repo])
    const bus = new EventBus(new MemoryEventRepository())
    const { ipc, invoke, sent, handlers } = fakeIpc()
    process.env.MIRANTE_TESTE_SEGREDO = 'nao-pode-vazar'
    const { sessions, ready } = registerTerminalService({ bus, projectId: 'p1', workspace: async () => repo, spawn: ptyShellFactory, ipc })
    expect(await ready).toBe(0)
    expect(handlers.has(TERMINAL_CHANNELS.worktrees)).toBe(true)

    expect(await invoke(TERMINAL_CHANNELS.open, { worktreeId: worktreeId(repo) })).toEqual({ error: 'worktree não encontrado' })
    const listed = await invoke(TERMINAL_CHANNELS.worktrees) as Array<{ id: string; path: string }>
    expect(listed).toEqual([{ id: worktreeId(repo), path: repo, sessionId: null }])
    expect(await invoke(TERMINAL_CHANNELS.open, { worktreeId: worktreeId('/etc') })).toEqual({ error: 'worktree não encontrado' })

    const { sessionId } = await invoke(TERMINAL_CHANNELS.open, { worktreeId: listed[0].id }) as { sessionId: string }
    await invoke(TERMINAL_CHANNELS.subscribe, sessionId)
    await invoke(TERMINAL_CHANNELS.input, { sessionId, data: 'echo "PWD=$(pwd)"; echo "SEG=$(env | grep -c MIRANTE_TESTE_SEGREDO)"; echo CONTEUDO_"SECRETO"\n', kind: 'key' })
    const output = () => sent.filter((m) => m[1] === sessionId).map((m) => m[2]).join('')
    await until(() => output().includes('CONTEUDO_SECRETO'))
    expect(output()).toContain(`PWD=${repo}`)
    expect(output()).toContain('SEG=0')

    sessions.killAll()
    await until(() => (sessions.status(sessionId)?.state ?? '') === 'closed')
    const events = await bus.list('p1')
    expect(events.map((e) => e.type)).toEqual(['terminal.opened', 'terminal.closed'])
    expect(JSON.stringify(events)).not.toContain('CONTEUDO_SECRETO')
    expect(JSON.stringify(events)).not.toContain('nao-pode-vazar')
    delete process.env.MIRANTE_TESTE_SEGREDO
  })
})

describe('A1b-1 · correções do FAIL de 6bed09a', () => {
  // No Windows o node-pty carrega, mas o shell de teste não é um executável Win32 (erro 193).
  it.runIf(ptyLoads && process.platform !== 'win32')('shell ausente ou sem permissão vira erro legível no IPC, sem derrubar o processo', async () => {
    const repo = tempDir()
    const noExec = join(repo, 'sem-permissao.sh'); writeFileSync(noExec, '#!/bin/sh\n', { mode: 0o644 })
    const unhandled: unknown[] = []; const onError = (error: unknown) => unhandled.push(error)
    process.on('uncaughtException', onError)
    try {
      for (const shell of ['/nao/existe/shell', noExec]) {
        const bus = new EventBus(new MemoryEventRepository())
        const { ipc, invoke } = fakeIpc()
        const saved = process.env.SHELL; process.env.SHELL = shell
        registerTerminalService({ bus, projectId: 'p1', workspace: async () => repo, spawn: ptyShellFactory, ipc })
        const [wt] = await invoke(TERMINAL_CHANNELS.worktrees) as Array<{ id: string }>
        const result = await invoke(TERMINAL_CHANNELS.open, { worktreeId: wt.id }) as { error?: string }
        process.env.SHELL = saved
        expect(result.error).toMatch(/^shell não iniciou: .*(ENOENT|EACCES)/)
        expect(await bus.list('p1')).toEqual([])
      }
      await new Promise((r) => setTimeout(r, 100))
      expect(unhandled).toEqual([])
    } finally { process.off('uncaughtException', onError) }
  })

  it('ao fechar, a tela e os assinantes somem da memória; só o status fica', async () => {
    let exit: (code: number) => void = () => {}; let emit: (d: string) => void = () => {}
    const sessions = new TerminalSessions({ projectId: 'p', publish: () => {}, knownWorktrees: () => [{ id: 'w', path: normalize('/') }], exists: () => true, sourceEnv: {}, kill: () => {},
      spawn: () => ({ pid: 1, write: () => {}, resize: () => {}, onData: (l) => { emit = l }, onExit: (l) => { exit = l } }) })
    const { sessionId } = sessions.open({ worktreeId: 'w' })
    emit('SEGREDO_NA_TELA'); exit(0)
    expect(sessions.status(sessionId)).toEqual({ state: 'closed', exitCode: 0, message: 'sessão encerrada (código 0)' })
    expect(() => sessions.subscribe(sessionId, () => {})).toThrow('sessão encerrada')
    expect(JSON.stringify(sessions)).not.toContain('SEGREDO_NA_TELA')
  })

  it('guarda no máximo 50 status de sessões encerradas', () => {
    const exits: Array<(code: number) => void> = []
    const sessions = new TerminalSessions({ projectId: 'p', publish: () => {}, knownWorktrees: () => [{ id: 'w', path: normalize('/') }], exists: () => true, sourceEnv: {}, kill: () => {},
      spawn: () => ({ pid: 1, write: () => {}, resize: () => {}, onData: () => {}, onExit: (l) => { exits.push(l) } }) })
    const ids = Array.from({ length: 60 }, () => { const { sessionId } = sessions.open({ worktreeId: 'w' }); exits.at(-1)!(0); return sessionId })
    expect(sessions.status(ids[0])).toBeUndefined()
    expect(sessions.status(ids[59])?.state).toBe('closed')
  })

  it('na abertura do app, opened sem closed ganha closed app_crashed, sem processo novo, e rodar de novo não duplica', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    const base = { projectId: 'p1', actorId: 'user', occurredAt: '2026-12-13T00:00:00Z' }
    await bus.publish({ ...base, id: 'e1', type: 'terminal.opened', correlationId: 's1', payload: { sessionId: 's1', worktreeId: 'w1', openedAt: 'x' } })
    await bus.publish({ ...base, id: 'e2', type: 'terminal.opened', correlationId: 's2', payload: { sessionId: 's2', worktreeId: 'w2', openedAt: 'x' } })
    await bus.publish({ ...base, id: 'e3', type: 'terminal.closed', correlationId: 's2', payload: { sessionId: 's2', worktreeId: 'w2', closedAt: 'x', exitCode: 0, reason: 'exited' } })
    let spawned = 0
    const { ipc } = fakeIpc()
    const { ready } = registerTerminalService({ bus, projectId: 'p1', workspace: async () => '/', spawn: () => { spawned++; throw new Error('não deveria') }, ipc })
    expect(await ready).toBe(1)
    expect(await closeInterrupted(bus, 'p1')).toBe(0)
    const closed = (await bus.list('p1')).filter((e) => e.type === 'terminal.closed').map((e) => e.payload)
    expect(closed).toContainEqual(expect.objectContaining({ sessionId: 's1', reason: 'app_crashed', exitCode: null }))
    expect(closed).toHaveLength(2)
    expect(spawned).toBe(0)
  })
})

it('descarta pastas conhecidas do terminal ao trocar o projeto ativo', async () => {
  const repo = tempDir()
  const { ipc, invoke } = fakeIpc()
  let active = 'origem'
  const { ready } = registerTerminalService({
    bus: new EventBus(new MemoryEventRepository()), projectId: () => active, workspace: async () => repo,
    spawn: () => { throw new Error('não deve abrir terminal') }, ipc
  })
  await ready
  await invoke(TERMINAL_CHANNELS.worktrees)
  active = 'destino'
  expect(await invoke(TERMINAL_CHANNELS.open, { worktreeId: worktreeId(repo) })).toEqual({ error: 'worktree não encontrado' })
})

describe('sessionMembers', () => {
  it('rejeita sid inválido sem disparar comando externo', () => {
    expect(sessionMembers(0)).toEqual([])
    expect(sessionMembers(-1)).toEqual([])
    expect(sessionMembers(Number.NaN)).toEqual([])
  })
})
