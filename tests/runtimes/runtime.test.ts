import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { CodexRuntime, type RuntimeExit, type RuntimeOutput } from '../../src/runtimes/codex/runtime'

class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  readonly pid = 99_999
  readonly kill = vi.fn((_signal?: NodeJS.Signals) => true)
}

const now = () => new Date('2026-08-23T12:00:00.000Z')

describe('CodexRuntime', () => {
  it('starts with argv and emits parsed stdout plus one terminal result', async () => {
    const child = new FakeChild()
    const output: RuntimeOutput[] = []
    const exits: RuntimeExit[] = []
    const spawnImpl = vi.fn(() => child as never)
    const runtime = new CodexRuntime({
      cwd: '/workspace', idFactory: () => 'run-a', now, spawnImpl,
      onOutput: (item) => output.push(item), onExit: (item) => exits.push(item),
    })

    await expect(runtime.start('task-a', 'build it')).resolves.toMatchObject({ id: 'run-a', taskId: 'task-a', status: 'running' })
    expect(spawnImpl).toHaveBeenCalledWith('codex', ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', 'build it'], expect.objectContaining({ cwd: '/workspace', shell: false }))

    child.stdout.emit('data', Buffer.from('{"type":"thread.started","thread_id":"thread-a"}\n'))
    child.stdout.emit('data', Buffer.from('{"type":"turn.completed","usage":{"input_tokens":120,"cached_input_tokens":20,"output_tokens":45,"estimated_cost_usd":0.0123}}\n'))
    child.stdout.emit('data', Buffer.from('{"type":"item.completed","item":{"type":"agent_message","text":"done"}}\n'))
    child.emit('close', 0, null)

    expect(output.map((item) => item.parsed)).toEqual([
      { type: 'thread.started', thread_id: 'thread-a' },
      { type: 'turn.completed', usage: { input_tokens: 120, cached_input_tokens: 20, output_tokens: 45, estimated_cost_usd: 0.0123 } },
      { type: 'item.completed', item: { type: 'agent_message', text: 'done' } },
    ])
    expect(exits).toHaveLength(1)
    expect(exits[0]).toMatchObject({ runId: 'run-a', taskId: 'task-a', status: 'succeeded', providerThreadId: 'thread-a', finalMessage: 'done', outputLines: 3, usage: { inputTokens: 120, cachedInputTokens: 20, outputTokens: 45, estimatedCostUsd: 0.0123 } })
    expect(exits[0].outputBytes).toBeGreaterThan(0)
  })

  it('turns spawn exceptions into a failed terminal result', async () => {
    const exits: RuntimeExit[] = []
    const runtime = new CodexRuntime({
      cwd: '/workspace', idFactory: () => 'run-fail', now,
      spawnImpl: vi.fn(() => { throw new Error('codex unavailable') }) as never,
      onExit: (item) => exits.push(item),
    })

    await expect(runtime.start('task-a', 'build it')).resolves.toMatchObject({ id: 'run-fail', status: 'failed', error: 'codex unavailable' })
    expect(exits).toHaveLength(1)
    expect(exits[0]).toMatchObject({ status: 'failed', error: 'codex unavailable' })
  })

  it('resumes a provider session with the explicit resume command', async () => {
    const child = new FakeChild()
    const spawnImpl = vi.fn(() => child as never)
    const runtime = new CodexRuntime({ cwd: '/workspace', idFactory: () => 'run-resume', now, spawnImpl })
    await runtime.start('task-a', 'continue it', { resumeThreadId: 'thread-a' })
    expect(spawnImpl).toHaveBeenCalledWith('codex', ['exec', 'resume', 'thread-a', '--json', '--skip-git-repo-check', 'continue it'], expect.objectContaining({ cwd: '/workspace', shell: false }))
    child.emit('close', 0, null)
  })

  it('passes an optional model override without using a shell', async () => {
    const child = new FakeChild()
    const spawnImpl = vi.fn(() => child as never)
    const runtime = new CodexRuntime({ cwd: '/workspace', idFactory: () => 'run-model', now, spawnImpl })
    await runtime.start('task-a', 'use the configured model', { model: 'modelo-de-exemplo' })
    expect(spawnImpl).toHaveBeenCalledWith('codex', ['exec', '--model', 'modelo-de-exemplo', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', 'use the configured model'], expect.objectContaining({ cwd: '/workspace', shell: false }))
    child.emit('close', 0, null)
  })

  it('cancels an active process and finalizes exactly once', async () => {
    const child = new FakeChild()
    const exits: RuntimeExit[] = []
    const runtime = new CodexRuntime({
      cwd: '/workspace', idFactory: () => 'run-cancel', now, killGraceMs: 0,
      spawnImpl: vi.fn(() => child as never), onExit: (item) => exits.push(item),
    })
    await runtime.start('task-a', 'build it')
    child.kill.mockImplementation(() => { child.emit('close', null, 'SIGTERM'); return true })

    await runtime.cancel('run-cancel')
    expect(child.kill).toHaveBeenCalled()
    expect(exits).toHaveLength(1)
    expect(exits[0]).toMatchObject({ runId: 'run-cancel', status: 'cancelled', signal: 'SIGTERM' })
  })
})
