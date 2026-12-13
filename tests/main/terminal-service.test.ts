import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { childShellFactory } from '../../src/main/terminal/child-shell'
import { TERMINAL_CHANNELS } from '../../src/main/terminal/terminal-ipc'
import { listWorktrees, registerTerminalService, worktreeId } from '../../src/main/terminal/terminal-service'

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
  it('lista a pasta do projeto e os worktrees do Git, com id estável e sem caminho relativo', () => {
    const porcelain = 'worktree /p/main\nHEAD abc\n\nworktree /p/wt-1\nHEAD def\n\nworktree rel/x\n'
    const list = listWorktrees('/p/main', () => porcelain)
    expect(list.map((w) => w.path)).toEqual(['/p/main', '/p/wt-1'])
    expect(list[1].id).toBe(worktreeId('/p/wt-1'))
    expect(list[1].id).toMatch(/^wt-[0-9a-f]{16}$/)
  })
  it('pasta sem Git: só a própria pasta', () => {
    expect(listWorktrees('/p/x', () => { throw new Error('not a git repo') })).toEqual([{ id: worktreeId('/p/x'), path: '/p/x' }])
  })
})

describe('A1b-1 · serviço ligado ao Event Log e ao IPC (shell real, child_process)', () => {
  it('abre só worktree listado, roda no pwd certo, publica só opened/closed e mata tudo na saída', async () => {
    const repo = tempDir()
    execFileSync('git', ['init', '-q', repo])
    const bus = new EventBus(new MemoryEventRepository())
    const { ipc, invoke, sent, handlers } = fakeIpc()
    process.env.MIRANTE_TESTE_SEGREDO = 'nao-pode-vazar'
    const sessions = registerTerminalService({ bus, projectId: 'p1', workspace: async () => repo, spawn: childShellFactory, ipc })
    expect(handlers.has(TERMINAL_CHANNELS.worktrees)).toBe(true)

    expect(await invoke(TERMINAL_CHANNELS.open, { worktreeId: worktreeId(repo) })).toEqual({ error: 'worktree não encontrado' })
    const listed = await invoke(TERMINAL_CHANNELS.worktrees) as Array<{ id: string; path: string }>
    expect(listed).toEqual([{ id: worktreeId(repo), path: repo, sessionId: null }])
    expect(await invoke(TERMINAL_CHANNELS.open, { worktreeId: worktreeId('/etc') })).toEqual({ error: 'worktree não encontrado' })

    const { sessionId } = await invoke(TERMINAL_CHANNELS.open, { worktreeId: listed[0].id }) as { sessionId: string }
    await invoke(TERMINAL_CHANNELS.subscribe, sessionId)
    await invoke(TERMINAL_CHANNELS.input, { sessionId, data: 'pwd; env | grep -c MIRANTE_TESTE_SEGREDO; echo CONTEUDO_SECRETO\n', kind: 'key' })
    const output = () => sent.filter((m) => m[1] === sessionId).map((m) => m[2]).join('')
    await until(() => output().includes('CONTEUDO_SECRETO'))
    expect(output().split('\n')[0]).toBe(repo)
    expect(output().split('\n')[1]).toBe('0')

    sessions.killAll()
    await until(() => (sessions.status(sessionId)?.state ?? '') === 'closed')
    const events = await bus.list('p1')
    expect(events.map((e) => e.type)).toEqual(['terminal.opened', 'terminal.closed'])
    expect(JSON.stringify(events)).not.toContain('CONTEUDO_SECRETO')
    expect(JSON.stringify(events)).not.toContain('nao-pode-vazar')
    delete process.env.MIRANTE_TESTE_SEGREDO
  })
})
