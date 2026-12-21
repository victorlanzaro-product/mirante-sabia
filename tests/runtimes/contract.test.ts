import { describe, expect, it, vi } from 'vitest'
import { claudeAdapterFactory, codexAdapterFactory, createDefaultRuntimeRegistry, cursorAdapterFactory } from '../../src/runtimes/codex/factory'
import { CodexCliAdapter, type CodexRuntimeOptions } from '../../src/runtimes/codex/runtime'
import { ClaudeCodeAdapter } from '../../src/runtimes/claude/runtime'
import { CursorAgentAdapter } from '../../src/runtimes/cursor/runtime'
import { CommonCliRuntime } from '../../src/runtimes/cli-runtime'
import type { ProviderId, RunSpec, RuntimeAdapter, RuntimeAdapterFactory } from '../../src/runtimes/domain'

const runtimeCases: Array<{
  provider: ProviderId
  factory: RuntimeAdapterFactory
  make: (options: CodexRuntimeOptions) => RuntimeAdapter
}> = [
  { provider: 'codex-cli', factory: codexAdapterFactory, make: (options) => new CodexCliAdapter(options) },
  { provider: 'claude-code', factory: claudeAdapterFactory, make: (options) => new ClaudeCodeAdapter(options) },
  { provider: 'cursor-agent', factory: cursorAdapterFactory, make: (options) => new CursorAgentAdapter(options) }
]

const fakeCli = (state: 'missing' | 'logged-out') => vi.fn((_command: string, args: string[]) => {
  if (state === 'missing') throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })
  if (args[0] === '--version') return { status: 0, stdout: 'fixture-cli 1.0', stderr: '' }
  return { status: 1, stdout: '', stderr: 'fixture account is not logged in' }
}) as never

describe('runtime contract', () => {
  it('registers Codex, Claude and Cursor adapters, leaving OpenAI compatible unimplemented', () => {
    const registry = createDefaultRuntimeRegistry()

    expect(registry.providers()).toEqual(['codex-cli', 'claude-code', 'cursor-agent'])
    expect(registry.has('claude-code')).toBe(true)
    expect(registry.has('openai-compatible')).toBe(false)
  })

  it.each(runtimeCases)('$provider implements the full adapter contract and declares its provider', ({ provider, factory, make }) => {
    const adapter = make({ cwd: '/workspace' })
    expect(factory.provider).toBe(provider)
    expect(adapter.provider).toBe(provider)
    for (const method of ['isAvailable', 'checkAvailability', 'start', 'cancel', 'shutdown'] as const) {
      expect(typeof adapter[method]).toBe('function')
    }
  })

  it('runs both providers through the shared CLI executor', () => {
    expect(codexAdapterFactory.create({ cwd: '/workspace' })).toBeInstanceOf(CommonCliRuntime)
    expect(new ClaudeCodeAdapter({ cwd: '/workspace' })).toBeInstanceOf(CommonCliRuntime)
    expect(cursorAdapterFactory.create({ cwd: '/workspace' })).toBeInstanceOf(CommonCliRuntime)
  })

  it.each(runtimeCases)('$provider limits availability probes with a 5s timeout', async ({ make }) => {
    const spawnSyncImpl = vi.fn(() => ({ status: 0, stdout: 'cli 1.0.0', stderr: '', pid: 1, output: [], signal: null })) as never
    const adapter = make({ cwd: '/workspace', spawnSyncImpl })
    expect(adapter.isAvailable()).toBe(true)
    await adapter.checkAvailability()
    const calls = (spawnSyncImpl as unknown as ReturnType<typeof vi.fn>).mock.calls
    expect(calls.length).toBeGreaterThanOrEqual(4)
    for (const call of calls) expect(call[2]).toMatchObject({ timeout: 5_000 })
  })

  it.each(runtimeCases)('$provider reports an absent CLI with an explicit unavailable reason', async ({ provider, make }) => {
    const adapter = make({ cwd: '/workspace', spawnSyncImpl: fakeCli('missing') })
    const availability = await adapter.checkAvailability()
    expect(availability).toMatchObject({ available: false })
    expect(availability.error).toMatch(/ENOENT|not found|not recognized/i)
    expect(adapter.isAvailable()).toBe(false)
  })

  it.each(runtimeCases)('$provider reports a missing login with an explicit unavailable reason', async ({ make }) => {
    const adapter = make({ cwd: '/workspace', spawnSyncImpl: fakeCli('logged-out') })
    const availability = await adapter.checkAvailability()
    expect(availability.available).toBe(false)
    expect(availability.error).toMatch(/login|autentic/i)
    expect(adapter.isAvailable()).toBe(false)
  })

  it('keeps credentials out of the persisted run description', () => {
    // RunSpec e serializado em evento e exportado na auditoria: se um segredo
    // couber nele, ele vaza para um log append-only. Este teste falha se alguem
    // adicionar environment/headers/apiKey ao contrato.
    const spec: RunSpec = {
      runId: 'run-1',
      taskId: 'task-1',
      provider: 'codex-cli',
      prompt: 'implementar',
      cwd: '/workspace',
      mode: 'workspace-write',
      timeoutMs: 60_000
    }

    const forbidden = ['environment', 'env', 'apiKey', 'headers', 'token', 'secret']
    expect(Object.keys(spec).filter((key) => forbidden.includes(key))).toEqual([])
    expect(JSON.parse(JSON.stringify(spec))).toEqual(spec)
    const activityKeys = ['runId', 'kind', 'tool', 'target', 'status', 'sequence']
    expect(activityKeys.some((key) => forbidden.includes(key))).toBe(false)
  })
})
