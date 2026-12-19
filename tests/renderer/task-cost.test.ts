import { describe, expect, it } from 'vitest'
import type { Execution } from '../../src/shared/domain'
import { taskCost, taskCostLabel } from '../../src/renderer/src/task-cost'

// Fixtures fictícias.
const run = (id: string, status: Execution['status'], cost?: number, extra: Partial<Execution> = {}): Execution => ({
  id, projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', attempt: 1, status,
  ...(cost === undefined ? {} : { usage: { outputBytes: 0, outputLines: 0, estimatedCostUsd: cost } }), ...extra
})

describe('custo por tarefa', () => {
  it('soma todas as execuções da tarefa, inclusive falhas, nova tentativa e revisões', () => {
    const cost = taskCost('t', [
      run('a', 'failed', 0.01),
      run('b', 'succeeded', 0.0054, { verificationRetryOf: 'a', attempt: 2 }),
      run('c', 'succeeded', 0.002, { kind: 'review' }),
      run('outra', 'succeeded', 5, { taskId: 'x' })
    ])
    expect(cost.usd).toBeCloseTo(0.0174, 10)
    expect(cost).toMatchObject({ partial: false, runs: 3 })
  })

  it('execução encerrada sem custo deixa o total parcial', () => {
    expect(taskCost('t', [run('a', 'failed', 0.01), run('b', 'succeeded')])).toMatchObject({ usd: 0.01, partial: true, runs: 2 })
  })

  it('nenhuma com custo: valor ausente', () => {
    const cost = taskCost('t', [run('a', 'failed'), run('b', 'timed_out')])
    expect(cost.usd).toBeUndefined()
    expect(cost).toMatchObject({ partial: true, runs: 2 })
  })

  it('execução em andamento não torna o custo parcial', () => {
    expect(taskCost('t', [run('a', 'succeeded', 0.01), run('b', 'running')])).toMatchObject({ usd: 0.01, partial: false, runs: 2 })
    expect(taskCost('t', [run('a', 'queued'), run('b', 'starting')])).toMatchObject({ partial: false, runs: 2 })
  })

  it('custo zero informado é custo informado', () => {
    expect(taskCost('t', [run('a', 'succeeded', 0)])).toMatchObject({ usd: 0, partial: false })
    expect(taskCostLabel(taskCost('t', [run('a', 'succeeded', 0)]))).toBe('US$ 0,00')
  })

  it('textos', () => {
    expect(taskCostLabel({ usd: 0.0154, partial: false, runs: 2 })).toBe('US$ 0,02')
    expect(taskCostLabel({ usd: 1234.5, partial: false, runs: 2 })).toBe('US$ 1.234,50')
    expect(taskCostLabel({ usd: 0.004, partial: false, runs: 1 })).toBe('menos de US$ 0,01')
    expect(taskCostLabel({ usd: 0.0154, partial: true, runs: 2 })).toBe('US$ 0,02 + parte sem dado')
    expect(taskCostLabel({ usd: 0.004, partial: true, runs: 2 })).toBe('menos de US$ 0,01 + parte sem dado')
    expect(taskCostLabel({ partial: true, runs: 2 })).toBe('custo não informado')
    expect(taskCostLabel({ partial: false, runs: 1 })).toBeUndefined()
    expect(taskCostLabel(taskCost('t', []))).toBeUndefined()
  })
})

it.each([0.005,0.00999])('não arredonda %s para um centavo',usd=>{
  expect(taskCostLabel({usd,partial:false,runs:1})).toBe('menos de US$ 0,01')
})
