import { describe, expect, it } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { profileFor } from '../../src/main/runtime-profile'
import { RuntimeRegistry } from '../../src/runtimes/registry'
import type { ProviderId, RunSpec, RuntimeAdapter, RuntimeAdapterFactory, RuntimeAdapterOptions } from '../../src/runtimes/domain'
import type { DomainEvent } from '../../src/shared/domain'

/**
 * Adapter falso que grava o que recebeu. Permite provar a abstracao multi-provider
 * antes de existir um adapter Claude real: se a orquestracao precisasse conhecer
 * providers concretos, este teste seria impossivel de escrever.
 */
class RecordingAdapter implements RuntimeAdapter {
  readonly starts: RunSpec[] = []
  shutdowns = 0
  constructor(readonly provider: ProviderId, readonly options: RuntimeAdapterOptions, private readonly present = true) {}
  isAvailable() { return this.present }
  async checkAvailability() { return { available: this.present, version: `${this.provider}-1.0` } }
  async start(spec: RunSpec) {
    this.starts.push(spec)
    return { id: spec.runId, taskId: spec.taskId, provider: this.provider, status: 'running' as const, startedAt: '2026-01-01T00:00:00.000Z' }
  }
  async cancel() {}
  async shutdown() { this.shutdowns += 1 }
}

function recordingFactory(provider: ProviderId, present = true) {
  const instances: RecordingAdapter[] = []
  const factory: RuntimeAdapterFactory = {
    provider,
    create: (options: RuntimeAdapterOptions) => {
      const adapter = new RecordingAdapter(provider, options, present)
      instances.push(adapter)
      return adapter
    }
  }
  return { factory, instances }
}

const legacyExecution = (provider?: string): DomainEvent => ({
  id: 'event-1', type: 'execution.created', projectId: 'project-calculator', actorId: 'dev',
  correlationId: 'run-legacy', occurredAt: '2026-01-01T00:00:00.000Z',
  payload: { execution: { id: 'run-legacy', projectId: 'project-calculator', taskId: 'task-1', kind: 'implementation', agentId: 'dev', status: 'queued', attempt: 1, ...(provider ? { provider } : {}) } }
})

describe('multi-provider domain', () => {
  it('selects the declared profile for the requested provider', () => {
    expect(profileFor('claude-code', { runtimeProfiles: { 'claude-code': 'claude-personal', 'codex-cli': 'codex-personal' } })).toBe('claude-personal')
    expect(profileFor('codex-cli', { runtimeProfile: 'codex-personal' })).toBe('codex-personal')
    expect(profileFor('cursor-agent', { runtimeProfiles: { 'cursor-agent': 'cursor-personal' } })).toBe('cursor-personal')
    expect(profileFor('openai-compatible', {})).toBe('openai-api-key')
    expect(() => profileFor('cursor-agent', { runtimeProfiles: { 'cursor-agent': 'codex-personal' } })).toThrow('cursor-agent')
    expect(() => profileFor('claude-code', { runtimeProfile: 'codex-personal' })).toThrow('claude-code')
  })
  it('resolves an adapter per provider from the registry', () => {
    const codex = recordingFactory('codex-cli')
    const claude = recordingFactory('claude-code')
    const registry = new RuntimeRegistry().register(codex.factory).register(claude.factory)

    expect(registry.providers()).toEqual(['codex-cli', 'claude-code'])
    expect(registry.create('claude-code', { cwd: '/w' }).provider).toBe('claude-code')
    expect(claude.instances).toHaveLength(1)
    expect(codex.instances).toHaveLength(0)
  })

  it('keeps each provider adapter isolated so one run never lands on another harness', async () => {
    const codex = recordingFactory('codex-cli')
    const claude = recordingFactory('claude-code')
    const registry = new RuntimeRegistry().register(codex.factory).register(claude.factory)

    await registry.create('codex-cli', { cwd: '/w' }).start({
      runId: 'run-dev', taskId: 'task-1', provider: 'codex-cli', prompt: 'implementar', cwd: '/w', mode: 'workspace-write', timeoutMs: 1_000
    })
    await registry.create('claude-code', { cwd: '/w' }).start({
      runId: 'run-review', taskId: 'task-1', provider: 'claude-code', prompt: 'revisar', cwd: '/w', mode: 'read-only', timeoutMs: 1_000
    })

    // Dev em um provider, Reviewer em outro, na mesma tarefa.
    expect(codex.instances[0].starts.map((spec) => spec.runId)).toEqual(['run-dev'])
    expect(claude.instances[0].starts.map((spec) => spec.runId)).toEqual(['run-review'])
    expect(codex.instances[0].starts[0].mode).toBe('workspace-write')
    expect(claude.instances[0].starts[0].mode).toBe('read-only')
  })

  it('reports availability per provider instead of a single global answer', async () => {
    const present = recordingFactory('codex-cli', true)
    const missing = recordingFactory('claude-code', false)
    const registry = new RuntimeRegistry().register(present.factory).register(missing.factory)

    const availability = await Promise.all(registry.providers().map(async (provider) => ({
      provider, ...(await registry.create(provider, { cwd: '/w' }).checkAvailability())
    })))

    expect(availability).toEqual([
      { provider: 'codex-cli', available: true, version: 'codex-cli-1.0' },
      { provider: 'claude-code', available: false, version: 'claude-code-1.0' }
    ])
  })
})

describe('replay compatibility', () => {
  it('keeps an unknown agent runtime unsupported instead of routing it to Codex', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bus.publish({ id: 'agent-unknown', type: 'agent.created', projectId: 'project-calculator', actorId: 'human', correlationId: 'agent-unknown', occurredAt: '2026-01-01T00:00:00.000Z', payload: { agent: { id: 'agent-x', name: 'Unknown', role: 'developer', runtime: 'future-runtime', status: 'idle' } } })
    expect(projectEvents(await bus.list('project-calculator')).agents['agent-x'].runtime).toBe('unsupported')
  })

  it('reads a legacy execution with no provider field as codex-cli', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bus.publish(legacyExecution())

    const state = projectEvents(await bus.list('project-calculator'))

    // Restricao 11: eventos gravados antes do harness multi-provider continuam
    // reproduziveis, e sao por definicao execucoes Codex.
    expect(state.executions['run-legacy'].provider).toBe('codex-cli')
  })

  it('preserves the provider recorded on newer events', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bus.publish(legacyExecution('claude-code'))

    const state = projectEvents(await bus.list('project-calculator'))

    expect(state.executions['run-legacy'].provider).toBe('claude-code')
  })

  it('falls back instead of breaking replay when an event carries an unknown provider', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bus.publish(legacyExecution('provider-que-nao-existe-mais'))

    const state = projectEvents(await bus.list('project-calculator'))

    expect(state.executions['run-legacy'].provider).toBe('codex-cli')
  })
})
