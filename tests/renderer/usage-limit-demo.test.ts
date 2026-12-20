import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createUsageLimitDemoEvents, IPE_NOW } from '../../src/renderer/src/demo-ipe'

describe('demo da pausa de limite', () => {
  it('mostra uma pausa ativa e deixa a tentativa fictícia na fila', () => {
    const projection = projectEvents(createUsageLimitDemoEvents())
    const task = projection.tasks['ipe-usage-limit-task']
    const execution = projection.executions['ipe-usage-limit-run']

    expect(projection.usageLimits['codex-cli']).toMatchObject({ pausedAt: IPE_NOW, message: 'O Codex atingiu um limite de uso.' })
    expect(Date.parse(projection.usageLimits['codex-cli']?.resetsAt ?? '')).toBeGreaterThan(Date.parse(IPE_NOW))
    expect(task).toMatchObject({ status: 'queued', executionIds: ['ipe-usage-limit-run'] })
    expect(execution).toMatchObject({ status: 'cancelled', error: 'Pausada: limite de uso' })
  })
})
