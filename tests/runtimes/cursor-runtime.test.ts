import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { CursorAgentAdapter, CURSOR_REQUIRED_FLAGS } from '../../src/runtimes/cursor/runtime'
import type { RunSpec } from '../../src/runtimes/domain'

const spec = (overrides: Partial<RunSpec> = {}): RunSpec => ({ runId: '', taskId: 'task-cursor', provider: 'cursor-agent', prompt: 'inspecione o fixture fictício', cwd: '/workspace-ficticio', mode: 'read-only', timeoutMs: 30_000, ...overrides })
class FakeChild extends EventEmitter { stdout = new EventEmitter(); stderr = new EventEmitter(); pid = 99_997; kill = vi.fn((_signal?: NodeJS.Signals) => true) }

describe('CursorAgentAdapter', () => {
  it('usa o modo Ask para leitura, o sandbox e preserva modelo/sessão como argumentos', async () => {
    const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
    const adapter = new CursorAgentAdapter({ cwd: '/workspace-ficticio', spawnImpl })
    await adapter.start(spec({ model: 'modelo-ficticio', resumeSessionId: 'sessao-ficticia' }))
    const args = (spawnImpl.mock.calls[0] as unknown as [string, string[]])[1]
    expect(args).toEqual(['-p', '--output-format', 'stream-json', '--sandbox', 'enabled', '--trust', '--mode', 'ask', '--model', 'modelo-ficticio', '--resume', 'sessao-ficticia', 'inspecione o fixture fictício'])
    expect(args).not.toContain('--force')
    expect(CURSOR_REQUIRED_FLAGS).toEqual(expect.arrayContaining(['--print', '--output-format', '--mode', '--model', '--resume', '--sandbox', '--force', '--trust']))
    child.emit('close', 0, null)
    await adapter.shutdown()
  })

  it('usa agent em modo de escrita e normaliza eventos fictícios de resposta, chamada de ferramenta e usage', async () => {
    const child = new FakeChild(); const exits: any[] = []; const texts: any[] = []; const activity: any[] = []
    const spawnImpl = vi.fn(() => child as never)
    const adapter = new CursorAgentAdapter({ cwd: '/workspace-ficticio', idFactory: () => 'cursor-run', spawnImpl, onExit: (event) => exits.push(event), onText: (event) => texts.push(event), onActivity: (event) => activity.push(event) })
    await adapter.start(spec({ mode: 'workspace-write', model: 'modelo-ficticio', streamText: true }))
    const args = (spawnImpl.mock.calls[0] as unknown as [string, string[]])[1]
    expect(args).toEqual(['-p', '--output-format', 'stream-json', '--sandbox', 'enabled', '--trust', '--force', '--model', 'modelo-ficticio', 'inspecione o fixture fictício'])

    const lines = [
      { type: 'system', session_id: 'sessao-cursor-ficticia' },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Resposta fictícia.' }] } },
      { type: 'tool_call', subtype: 'started', call_id: 'tool-ficticio', tool_call: { shellToolCall: { args: { command: 'npm test' } } } },
      { type: 'tool_call', subtype: 'completed', call_id: 'tool-ficticio', tool_call: { shellToolCall: { args: { command: 'npm test' }, result: 'testes fictícios passaram', is_error: false } } },
      { type: 'result', subtype: 'success', is_error: false, result: 'Resposta final fictícia.', usage: { inputTokens: 4, outputTokens: 2, cacheReadTokens: 1, cacheWriteTokens: 3 } }
    ]
    child.stdout.emit('data', Buffer.from(lines.map((line) => JSON.stringify(line)).join('\n') + '\n'))
    child.emit('close', 0, null)
    expect(exits[0]).toMatchObject({ status: 'succeeded', providerThreadId: 'sessao-cursor-ficticia', finalMessage: 'Resposta final fictícia.', usage: { inputTokens: 8, cachedInputTokens: 1, outputTokens: 2 } })
    expect(texts).toMatchObject([{ text: 'Resposta fictícia.', replace: true }])
    expect(activity).toMatchObject([{ kind: 'tool_started', tool: 'shell', target: 'npm', command: 'npm test' }, { kind: 'tool_finished', tool: 'shell', target: 'npm', command: 'npm test', status: 'ok' }])
  })

  it('trata resultado de erro como falha mesmo que o processo saia com código zero', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new CursorAgentAdapter({ cwd: '/workspace-ficticio', spawnImpl: vi.fn(() => child as never), onExit: (event) => exits.push(event) })
    await adapter.start(spec())
    child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error', is_error: true, result: 'falha fictícia' }) + '\n'))
    child.emit('close', 0, null)
    expect(exits[0]).toMatchObject({ status: 'failed', error: 'falha fictícia' })
  })
})
