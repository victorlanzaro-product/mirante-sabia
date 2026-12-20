import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { CLAUDE_REQUIRED_FLAGS, ClaudeCodeAdapter, allowedBashPatterns } from '../../src/runtimes/claude/runtime'
import { commandEvidencesFrom } from '../../src/main/evidence-service'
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

  it('reads cost from the top of the result and counts cache in input tokens (shape of a real result)', async () => {
    const child = new FakeChild(); const exits: any[] = []; const spawnImpl = vi.fn(() => child as never)
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', idFactory: () => 'claude-run', spawnImpl, onExit: (e) => exits.push(e) })
    await adapter.start(spec())
    child.stdout.emit('data', Buffer.from('{"type":"result","subtype":"success","is_error":false,"result":"fixture result","total_cost_usd":0.25,"usage":{"input_tokens":2,"cache_creation_input_tokens":40,"cache_read_input_tokens":10,"output_tokens":15}}\n'))
    child.emit('close', 0, null)
    expect(exits[0].usage).toMatchObject({ inputTokens: 52, cachedInputTokens: 10, outputTokens: 15, estimatedCostUsd: 0.25 })
  })

  it('streams fictional partial text and starts over on each new message', async () => {
    const child = new FakeChild(); const texts: Array<{ text: string; replace?: boolean }> = []; const spawnImpl = vi.fn(() => child as never)
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl, onText: (item) => texts.push({ text: item.text, ...(item.replace ? { replace: true } : {}) }) })
    await adapter.start(spec({ streamText: true }))
    expect((spawnImpl.mock.calls[0] as unknown as [string, string[]])[1]).toContain('--include-partial-messages')
    const lines = [
      { type: 'stream_event', event: { type: 'message_start' } },
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Vou ' } } },
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'olhar.' } } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Vou olhar.' }] } },
      { type: 'stream_event', event: { type: 'message_start' } },
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Pronto (fictício).' } } }
    ]
    child.stdout.emit('data', Buffer.from(lines.map((line) => JSON.stringify(line)).join('\n') + '\n'))
    child.emit('close', 0, null)
    expect(texts).toEqual([{ text: '', replace: true }, { text: 'Vou ' }, { text: 'olhar.' }, { text: '', replace: true }, { text: 'Pronto (fictício).' }])
  })

  it('falls back to whole assistant messages when the stream has no partial chunks', async () => {
    const child = new FakeChild(); const texts: Array<{ text: string; replace?: boolean }> = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onText: (item) => texts.push({ text: item.text, replace: item.replace }) })
    await adapter.start(spec())
    child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Resposta fictícia' }] } }) + '\n'))
    child.emit('close', 0, null)
    expect(texts).toEqual([{ text: 'Resposta fictícia', replace: true }])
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
    const annotated = outputs.flatMap((item) => item.parsed?.mirante_commands ?? [])
    expect(annotated).toEqual([{ command: 'npm run build', output: 'build ok', isError: false }, { command: 'npm test', output: 'falhou', isError: true }])
  })

  it('keeps every result when one message answers parallel commands', async () => {
    const child = new FakeChild(); const outputs: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', idFactory: () => 'parallel', spawnImpl: vi.fn(() => child as never), onOutput: (item) => outputs.push(item) })
    await adapter.start(spec({ mode: 'workspace-write' }))
    const use = (id: string, command: string) => ({ type: 'tool_use', id, name: 'Bash', input: { command } })
    const result = (id: string, content: string) => ({ type: 'tool_result', tool_use_id: id, content })
    const lines = [{ type: 'assistant', message: { content: [use('p-1', 'npm test'), use('p-2', 'git status')] } }, { type: 'user', message: { content: [result('p-1', 'testes ok'), result('p-2', 'limpo')] } }]
    child.stdout.emit('data', Buffer.from(lines.map((line) => JSON.stringify(line)).join('\n') + '\n'))
    child.emit('close', 0, null)
    const evidence = outputs.flatMap((item) => commandEvidencesFrom(item, { projectId: 'p', taskId: 't' }))
    expect(evidence.map(({ command, content }) => [command, content])).toEqual([['npm test', 'testes ok'], ['git status', 'limpo']])
    expect(new Set(evidence.map((item) => item.id)).size).toBe(2)
  })

  it('uses distinct read-only and workspace-write argv, preserves resume/model as argv values', async () => {
    const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl })
    await adapter.start(spec({ model: 'claude-fixture', resumeSessionId: 'session-fixture' }))
    const argv = spawnImpl.mock.calls[0]?.[1] as string[]
    expect(argv).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--model', 'claude-fixture', '--setting-sources', 'project,local', '--strict-mcp-config', '--tools', 'Read,Grep,Glob', '--permission-mode', 'plan', '--resume', 'session-fixture', '--', 'inspect'])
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

  it('never inherits the personal Claude configuration of the machine', async () => {
    for (const mode of ['read-only', 'workspace-write'] as const) {
      const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
      await new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl }).start(spec({ mode }))
      const argv = spawnImpl.mock.calls[0]?.[1] as string[]
      expect(argv[argv.indexOf('--setting-sources') + 1]).toBe('project,local')
      expect(argv).toContain('--strict-mcp-config')
      child.emit('close', 0, null)
    }
  })

  it('allows only the declared verification command, and only for writers', async () => {
    const argvFor = async (overrides: Partial<RunSpec>) => {
      const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
      await new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl }).start(spec(overrides))
      child.emit('close', 0, null)
      return spawnImpl.mock.calls[0]?.[1] as string[]
    }
    const writer = await argvFor({ mode: 'workspace-write', verificationCommand: 'npm test' })
    expect(writer[writer.indexOf('--allowedTools') + 1]).toBe('Bash(npm test)')
    expect(writer[writer.indexOf('--allowedTools') + 2]).toBe('Bash(npm test:*)')
    expect(writer.slice(-2)).toEqual(['--', 'inspect'])
    const multiWriter = await argvFor({ mode: 'workspace-write', verificationCommand: 'npm test\nnpm run typecheck' })
    const allowedIndex = multiWriter.indexOf('--allowedTools')
    expect(multiWriter.slice(allowedIndex + 1, allowedIndex + 5)).toEqual([
      'Bash(npm test)',
      'Bash(npm test:*)',
      'Bash(npm run typecheck)',
      'Bash(npm run typecheck:*)'
    ])
    expect(multiWriter.slice(-2)).toEqual(['--', 'inspect'])
    // Interpretadores só liberam o comando exato, nunca `:*`.
    const interpreter = await argvFor({ mode: 'workspace-write', verificationCommand: 'node --test\nnpm test' })
    const interpreterIndex = interpreter.indexOf('--allowedTools')
    expect(interpreter.slice(interpreterIndex + 1, interpreterIndex + 4)).toEqual(['Bash(node --test)', 'Bash(npm test)', 'Bash(npm test:*)'])
    expect(await argvFor({ mode: 'workspace-write' })).not.toContain('--allowedTools')
    expect(await argvFor({ mode: 'read-only', verificationCommand: 'npm test' })).not.toContain('--allowedTools')
    expect(await argvFor({ mode: 'read-only', verificationCommand: 'npm test\nnpm run typecheck' })).not.toContain('--allowedTools')
    expect(await argvFor({ mode: 'workspace-write', verificationCommand: 'npm test) Bash(*' })).not.toContain('--allowedTools')
    expect(await argvFor({ mode: 'workspace-write', verificationCommand: 'npm test\nnpm run typecheck; ls' })).not.toContain('--allowedTools')
  })

  it('declares every long flag it passes, so detection can tell an outdated CLI', async () => {
    const child = new FakeChild(); const spawnImpl = vi.fn(() => child as never)
    await new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl }).start(spec({ mode: 'workspace-write', verificationCommand: 'npm test', model: 'm', resumeSessionId: 's' }))
    const argv = spawnImpl.mock.calls[0]?.[1] as string[]
    child.emit('close', 0, null)
    for (const flag of argv.filter((arg) => /^--\w/.test(arg))) expect(CLAUDE_REQUIRED_FLAGS).toContain(flag)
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

  it('uses only the latest rejected structured usage-limit event on a failed run', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', now: () => new Date('2029-12-31T23:00:00.000Z'), spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec({ runId: 'usage-limit-structured' }))
    child.stdout.emit('data', Buffer.from([
      JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1893456000 } }),
      JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1893456000, rateLimitType: 'five_hour' } }),
      JSON.stringify({ type: 'result', is_error: true, result: 'fixture failure' })
    ].join('\n') + '\n'))
    child.emit('close', 1, null)
    expect(exits[0]).toMatchObject({ status: 'failed', error: 'fixture failure', code: 1, usageLimit: { provider: 'claude-code', resetsAt: '2030-01-01T00:00:00.000Z', message: 'O Claude Code atingiu um limite de uso.' } })
  })

  it('does not attach a usage limit to successful runs or to an allowed warning', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec({ runId: 'usage-limit-warning' }))
    child.stdout.emit('data', Buffer.from('{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","resetsAt":1893456000}}\n'))
    child.emit('close', 1, null)
    expect(exits[0]).not.toHaveProperty('usageLimit')

    const child2 = new FakeChild()
    const adapter2 = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child2 as never), onExit: (e) => exits.push(e) })
    await adapter2.start(spec({ runId: 'usage-limit-success' }))
    child2.stdout.emit('data', Buffer.from('{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","resetsAt":1893456000}}\n'))
    child2.emit('close', 0, null)
    expect(exits[1]).not.toHaveProperty('usageLimit')
  })

  it('marks is_error with exit 0 as failed, extracts nested error.message, and falls back to stderr', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec({ runId: 'err-exit0' }))
    child.stdout.emit('data', Buffer.from('{"type":"result","is_error":true,"error":{"message":"fixture credit exhausted"}}\n'))
    child.emit('close', 0, null)
    expect(exits[0]).toMatchObject({ status: 'failed', error: 'fixture credit exhausted' })

    const child2 = new FakeChild()
    const adapter2 = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child2 as never), onExit: (e) => exits.push(e) })
    await adapter2.start(spec({ runId: 'err-stderr' }))
    child2.stderr.emit('data', Buffer.from('Error: invalid model fixture-99\n'))
    child2.emit('close', 1, null)
    expect(exits[1]).toMatchObject({ status: 'failed', error: 'Error: invalid model fixture-99' })
  })

  it('fails an exit-0 run when is_error carries no extractable message', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec({ runId: 'err-empty' }))
    child.stdout.emit('data', Buffer.from('{"type":"result","is_error":true}\n'))
    child.emit('close', 0, null)
    expect(exits[0]).toMatchObject({ status: 'failed', error: 'Claude Code reportou erro sem mensagem.' })
  })

  it('cancels and times out without duplicate terminal callbacks', async () => {
    const child = new FakeChild(); const exits: any[] = []
    const adapter = new ClaudeCodeAdapter({ cwd: '/workspace', killGraceMs: 0, spawnImpl: vi.fn(() => child as never), onExit: (e) => exits.push(e) })
    await adapter.start(spec({ runId: 'cancel' })); child.kill.mockImplementation(() => { child.emit('close', null, 'SIGTERM'); return true })
    await adapter.cancel('cancel'); expect(exits).toHaveLength(1); expect(exits[0].status).toBe('cancelled')
    const child2 = new FakeChild(); const adapter2 = new ClaudeCodeAdapter({ cwd: '/workspace', timeoutMs: 5, killGraceMs: 0, spawnImpl: vi.fn(() => child2 as never), onExit: (e) => exits.push(e) })
    await adapter2.start(spec({ runId: 'timeout', timeoutMs: 5 }))
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(exits.some((e) => e.runId === 'timeout' && e.status === 'timed_out')).toBe(true)
  })
})

describe('allowedBashPatterns', () => {
  it.each(['node --test', 'Node --test', 'python3.12 -m pytest', '/usr/bin/python3 -m pytest', 'PYTHON -m pytest', 'pnpx vitest', 'bunx vitest', 'uv run pytest', 'bash'])(
    'liberates only the exact command for "%s"', (cmd) => {
      expect(allowedBashPatterns(cmd)).toEqual([`Bash(${cmd})`])
    })
  it('keeps free arguments for regular test runners', () => {
    expect(allowedBashPatterns('npm test')).toEqual(['Bash(npm test)', 'Bash(npm test:*)'])
    expect(allowedBashPatterns('pytest')).toEqual(['Bash(pytest)', 'Bash(pytest:*)'])
  })
})

it('gancho fictício só em escrita e espera descontada do tempo restante',async()=>{
  vi.useFakeTimers()
  try {
    const child=new FakeChild()
    const spawnImpl=vi.fn(()=>child as never)
    child.pid = 0
    const permissionHook=vi.fn(()=>({url:'http://127.0.0.1:1234/a',token:'ficticio'}))
    const adapter=new ClaudeCodeAdapter({cwd:'/workspace',spawnImpl,permissionHook})
    await adapter.start(spec({runId:'r'}))
    expect(permissionHook).not.toHaveBeenCalled()
    child.emit('close',0,null)
    await adapter.start(spec({runId:'w',mode:'workspace-write',timeoutMs:500}))
    const [,args,options]=spawnImpl.mock.calls[1] as unknown as [string,string[],any]
    expect(options.env.MIRANTE_HOOK_TOKEN).toBe('ficticio')
    expect(args.join(' ')).not.toContain('ficticio')
    expect(JSON.parse(args[args.indexOf('--settings')+1]).hooks.PermissionRequest).toEqual([{matcher:'*',hooks:[{type:'http',url:permissionHook().url,timeout:3700,headers:{Authorization:'Bearer $MIRANTE_HOOK_TOKEN'},allowedEnvVars:['MIRANTE_HOOK_TOKEN']}]}])
    vi.advanceTimersByTime(300)
    adapter.holdTimeout('w',true)
    vi.advanceTimersByTime(5000)
    adapter.holdTimeout('w',false)
    vi.advanceTimersByTime(199)
    expect(child.kill).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(child.kill).toHaveBeenCalled()
    child.emit('close',null,'SIGTERM')
  } finally {vi.useRealTimers()}
})
