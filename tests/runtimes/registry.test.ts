import { describe, expect, it } from 'vitest'
import { RuntimeRegistry, checkProviderAvailability } from '../../src/runtimes/registry'
import type { ProviderId, RuntimeAdapterFactory, RuntimeAdapterOptions, RuntimeAvailability, RuntimeRun, RunSpec } from '../../src/runtimes/domain'

class FakeAdapter {
  readonly starts: RunSpec[] = []
  shutdowns = 0
  constructor(readonly provider: ProviderId, readonly options: RuntimeAdapterOptions, private readonly availability: RuntimeAvailability = { available: true, version: '1.0.0' }) {}
  async checkAvailability(): Promise<RuntimeAvailability> { return this.availability }
  async start(spec: RunSpec): Promise<RuntimeRun> {
    this.starts.push(spec)
    return { id: spec.runId, taskId: spec.taskId, provider: this.provider, status: 'running' }
  }
  async cancel(): Promise<void> {}
  async shutdown(): Promise<void> { this.shutdowns += 1 }
}

function factoryFor(provider: ProviderId, availability?: RuntimeAvailability): RuntimeAdapterFactory<FakeAdapter> & { instances: FakeAdapter[] } {
  const instances: FakeAdapter[] = []
  return {
    provider,
    instances,
    create: (options) => {
      const adapter = new FakeAdapter(provider, options, availability)
      instances.push(adapter)
      return adapter
    }
  }
}

const options: RuntimeAdapterOptions = { cwd: '/workspace' }

describe('RuntimeRegistry', () => {
  it('resolves an adapter by provider id and forwards the caller wiring', () => {
    const codex = factoryFor('codex-cli')
    const registry = new RuntimeRegistry<FakeAdapter>().register(codex)

    const adapter = registry.create('codex-cli', options)

    expect(adapter.provider).toBe('codex-cli')
    expect(adapter.options.cwd).toBe('/workspace')
    expect(codex.instances).toHaveLength(1)
  })

  it('builds one adapter per call so each service keeps its own callbacks', () => {
    const codex = factoryFor('codex-cli')
    const registry = new RuntimeRegistry<FakeAdapter>().register(codex)

    const first = registry.create('codex-cli', { cwd: '/a' })
    const second = registry.create('codex-cli', { cwd: '/b' })

    expect(first).not.toBe(second)
    expect(codex.instances.map((instance) => instance.options.cwd)).toEqual(['/a', '/b'])
  })

  it('keeps providers isolated from each other', () => {
    const registry = new RuntimeRegistry<FakeAdapter>()
      .register(factoryFor('codex-cli'))
      .register(factoryFor('claude-code'))
      .register(factoryFor('cursor-agent'))

    expect(registry.providers()).toEqual(['codex-cli', 'claude-code', 'cursor-agent'])
    expect(registry.create('claude-code', options).provider).toBe('claude-code')
    expect(registry.create('cursor-agent', options).provider).toBe('cursor-agent')
    expect(registry.has('openai-compatible')).toBe(false)
  })

  it('names the unknown provider and the registered ones when resolution fails', () => {
    const registry = new RuntimeRegistry<FakeAdapter>().register(factoryFor('codex-cli'))

    expect(() => registry.create('claude-code', options)).toThrowError(/claude-code/)
    expect(() => registry.create('claude-code', options)).toThrowError(/codex-cli/)
  })

  it('refuses a second adapter for the same provider instead of silently replacing it', () => {
    const registry = new RuntimeRegistry<FakeAdapter>().register(factoryFor('codex-cli'))

    expect(() => registry.register(factoryFor('codex-cli'))).toThrowError(/codex-cli/)
  })
})

describe('checkProviderAvailability', () => {
  it('reports an unregistered provider as unavailable rather than throwing', async () => {
    const registry = new RuntimeRegistry<FakeAdapter>()

    const availability = await checkProviderAvailability(registry, 'claude-code', options)

    expect(availability.available).toBe(false)
    expect(availability.error).toMatch(/claude-code/)
  })

  it('shuts the probe adapter down so availability checks leak no processes', async () => {
    const codex = factoryFor('codex-cli', { available: true, version: '0.9.1' })
    const registry = new RuntimeRegistry<FakeAdapter>().register(codex)

    const availability = await checkProviderAvailability(registry, 'codex-cli', options)

    expect(availability).toEqual({ available: true, version: '0.9.1' })
    expect(codex.instances[0]?.shutdowns).toBe(1)
  })
})
