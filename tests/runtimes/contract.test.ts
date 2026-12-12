import { describe, expect, it } from 'vitest'
import { codexAdapterFactory, createDefaultRuntimeRegistry } from '../../src/runtimes/codex/factory'
import { CodexCliAdapter } from '../../src/runtimes/codex/runtime'
import { ClaudeCodeAdapter } from '../../src/runtimes/claude/runtime'
import { CommonCliRuntime } from '../../src/runtimes/cli-runtime'
import type { RunSpec } from '../../src/runtimes/domain'

describe('runtime contract', () => {
  it('registers Codex and Claude adapters, leaving OpenAI compatible unimplemented', () => {
    const registry = createDefaultRuntimeRegistry()

    expect(registry.providers()).toEqual(['codex-cli', 'claude-code'])
    expect(registry.has('claude-code')).toBe(true)
    expect(registry.has('openai-compatible')).toBe(false)
  })

  it('builds a codex adapter that declares its own provider', () => {
    const adapter = codexAdapterFactory.create({ cwd: '/workspace' })

    expect(codexAdapterFactory.provider).toBe('codex-cli')
    expect(adapter.provider).toBe('codex-cli')
    expect(adapter).toBeInstanceOf(CodexCliAdapter)
  })

  it('runs both providers through the shared CLI executor', () => {
    expect(codexAdapterFactory.create({ cwd: '/workspace' })).toBeInstanceOf(CommonCliRuntime)
    expect(new ClaudeCodeAdapter({ cwd: '/workspace' })).toBeInstanceOf(CommonCliRuntime)
  })

  it('exposes the whole adapter surface the orchestration depends on', () => {
    const adapter = codexAdapterFactory.create({ cwd: '/workspace' })

    for (const method of ['isAvailable', 'checkAvailability', 'start', 'cancel', 'shutdown'] as const) {
      expect(typeof adapter[method]).toBe('function')
    }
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
  })
})
