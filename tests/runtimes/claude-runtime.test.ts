import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { ClaudeCodeAdapter } from '../../src/runtimes/claude/runtime'
import type { RunSpec } from '../../src/runtimes/domain'

const spec = (overrides: Partial<RunSpec> = {}): RunSpec => ({ runId: '', taskId: 'task-a', provider: 'claude-code', prompt: 'inspect', cwd: '/workspace', mode: 'read-only', timeoutMs: 30_000, ...overrides })
class FakeChild extends EventEmitter { stdout = new EventEmitter(); stderr = new EventEmitter(); pid = 99_998; kill = vi.fn((_signal?: NodeJS.Signals) => true) }

describe('ClaudeCodeAdapter', () => {
  it('translates a fictional successful stream, session id, final response and provider usage', async () => {
    const child = new FakeChild(); const exits: any[] = []; const spawnImpl = vi.fn(() => child as never)
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', idFactory: () => 'claude-run', spawnImpl, onExit: (e) => exits.push(e) })
    await adapter.start(spec())
    child.stdout.emit('data', Buffer.from('{"type":"system","session_id":"fixture-session-7"}\n{"type":"result","result":"fixture result","usage":{"input_tokens":8,"output_tokens":3}}\n'))
    child.emit('close', 0, null)
    expect(exits[0]).toMatchObject({ status: 'succeeded', providerThreadId: 'fixture-session-7', finalMessage: 'fixture result', usage: { inputTokens: 8, outputTokens: 3 } })
    expect(exits[0].usage?.estimatedCostUsd).toBeUndefined()
  })

  it('normalizes fictional Claude tool_use and tool_result stream blocks', async () => {
    const child = new FakeChild(); const activity: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onActivity: (item) => activity.push(item) })
    await adapter.start(spec())
    child.stdout.emit('data', Buffer.from('{"type":"assistant","message":{"content":[{"type":"tool_use","id":"fixture-1","name":"Read","input":{"file_path":"src/demo.ts"}}]}}\n{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"fixture-1","content":"fixture only"}]}}\n'))
    child.emit('close', 0, null)
    expect(activity).toMatchObject([{ kind: 'tool_started', tool: 'read', target: 'src/demo.ts' }, { kind: 'tool_finished', tool: 'read', target: 'src/demo.ts', status: 'ok' }])
  })

  it('records the full Bash command and its result in the same shape as Codex', async () => {
    const child = new FakeChild(); const activity: any[] = []; const outputs: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onActivity: (item) => activity.push(item), onOutput: (item) => outputs.push(item) })
    await adapter.start(spec({ mode: 'workspace-write' }))
    const lines = [
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'fx-1', name: 'Bash', input: { command: 'npm run build' } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'fx-1', content: [{ type: 'text', text: 'build ok' }] }] } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'fx-2', name: 'Bash', input: { command: 'npm test' } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'fx-2', is_error: true, content: 'falhou' }] } }
    ]
    child.stdout.emit('data', Buffer.from(lines.map((line) => JSON.stringify(line)).join('\n') + '\n'))
    child.emit('close', 0, null)
    expect(activity).toMatchObject([
      { kind: 'tool_started', tool: 'shell', target: 'npm', command: 'npm run build' },
      { kind: 'tool_finished', tool: 'shell', target: 'npm', command: 'npm run build', status: 'ok' },
      { kind: 'tool_started', tool: 'shell', target: 'npm', command: 'npm test' },
      { kind: 'tool_finished', tool: 'shell', command: 'npm test', status: 'error' }
    ])
    const annotated = outputs.map((item) => item.parsed?.mirante_command).filter(Boolean)
    expect(annotated).toEqual([{ command: 'npm run build', output: 'build ok', isError: false }, { command: 'npm test', output: 'falhou', isError: true }])
  })

  it('uses distinct read-only and workspace-write argv, preserves resume/model as argv values', async () => {
    const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl })
    await adapter.start(spec({ model: 'claude-fixture', resumeSessionId: 'session-fixture' }))
    const argv = spawnImpl.mock.calls[0]?.[1] as string[]
    expect(argv).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--model', 'claude-fixture', '--tools', 'Read,Grep,Glob', '--permission-mode', 'plan', '--resume', 'session-fixture', '--', 'inspect'])
    child.emit('close', 0, null)
    const child2 = new FakeChild(); const spawn2 = vi.fn(() => child2 as never)
    const writable = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: spawn2 })
    await writable.start(spec({ mode: 'workspace-write' }))
    expect(spawn2.mock.calls[0]?.[1]).toContain('acceptEdits')
    child2.emit('close', 0, null)
  })

  it('restricts read-only to exactly Read, Grep and Glob, with no write or exec tool', async () => {
    const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
    await new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl }).start(spec())
    const argv = spawnImpl.mock.calls[0]?.[1] as string[]
    const tools = argv[argv.indexOf('--tools') + 1]?.split(',')
    expect(tools).toEqual(['Read', 'Grep', 'Glob'])
    for (const forbidden of ['Edit', 'MultiEdit', 'Write', 'Bash', 'NotebookEdit', 'WebFetch', 'Task']) expect(argv.join(' ')).not.toContain(forbidden)
    expect(argv.filter((arg) => arg === '--tools')).toHaveLength(1)
    expect(argv.slice(-2)).toEqual(['--', 'inspect'])
    child.emit('close', 0, null)
  })

  it('keeps a dash-leading prompt after -- so it cannot become a flag or tool name', async () => {
    const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
    await new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl }).start(spec({ prompt: '--dangerously-skip-permissions' }))
    const argv = spawnImpl.mock.calls[0]?.[1] as string[]
    expect(argv.slice(-2)).toEqual(['--', '--dangerously-skip-permissions'])
    child.emit('close', 0, null)
  })

  it('reports fictional provider errors and omits usage when absent', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec())
    child.stdout.emit('data', Buffer.from('{"type":"result","is_error":true,"result":"fixture failure"}\n'))
    child.emit('close', 1, null)
    expect(exits[0]).toMatchObject({ status: 'failed', finalMessage: 'fixture failure' })
    expect(exits[0]).not.toHaveProperty('usage')
  })

  it('cancels and times out without duplicate terminal callbacks', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', killGraceMs: 0, spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec({ runId: 'cancel' })); child.kill.mockImplementation(() => { child.emit('close', null, 'SIGTERM'); return true })
    await adapter.cancel('cancel'); expect(exits).toHaveLength(1); expect(exits[0].status).toBe('cancelled')
    const child2 = new FakeChild(); const adapter2 = new ClaudeCodeAdapter({ cwd: '/workspace', timeoutMs: 5, killGraceMs: 0, spawnImpl: vi.fn(() => child2 as never), onExit: (e) => exits.push(e) })
    await adapter2.start(spec({ runId: 'timeout', timeoutMs: 5 }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(exits.some((e) => e.runId === 'timeout' && e.status === 'timed_out')).toBe(true)
  })
})
