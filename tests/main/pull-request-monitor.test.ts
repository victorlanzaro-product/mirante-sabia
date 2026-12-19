import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPullRequestMonitor } from '../../src/main/pull-request-monitor'

const item = { projectId: 'projeto-ficticio', executionId: 'execucao-ficticia' }

describe('acompanhamento periódico dos PRs', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('consulta um PR pendente em 60 segundos e um concluído em 5 minutos', async () => {
    const check = vi.fn().mockResolvedValueOnce('pending').mockResolvedValue('settled')
    const monitor = createPullRequestMonitor({ list: async () => [item], check })
    monitor.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(59_999)
    expect(check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(4 * 60_000 + 59_999)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(check).toHaveBeenCalledTimes(3)
    monitor.stop()
  })

  it('nudge consulta logo, mas nunca antes de 30 segundos da última consulta', async () => {
    const check = vi.fn().mockResolvedValue('settled')
    const monitor = createPullRequestMonitor({ list: async () => [item], check })
    monitor.start()
    await vi.advanceTimersByTimeAsync(0)
    monitor.nudge()
    await vi.advanceTimersByTimeAsync(29_999)
    expect(check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(check).toHaveBeenCalledTimes(2)
    monitor.stop()
  })

  it('dobra o intervalo após erro, respeita 15 minutos como teto e tenta de novo', async () => {
    const check = vi.fn().mockResolvedValueOnce('pending').mockRejectedValueOnce(new Error('falha fictícia')).mockResolvedValue('pending')
    const monitor = createPullRequestMonitor({ list: async () => [item], check })
    monitor.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(119_999)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(check).toHaveBeenCalledTimes(3)
    monitor.stop()
  })

  it('não consulta em paralelo, nudge durante consulta fica na fila e stop cancela o timer', async () => {
    let release: ((value: 'settled') => void) | undefined
    let running = 0
    let maximum = 0
    const check = vi.fn(async () => {
      running += 1; maximum = Math.max(maximum, running)
      const result = await new Promise<'settled'>((resolve) => { release = resolve })
      running -= 1
      return result
    })
    const monitor = createPullRequestMonitor({ list: async () => [item, { ...item, executionId: 'outra-execucao' }], check })
    monitor.start()
    await vi.advanceTimersByTimeAsync(0)
    monitor.nudge()
    expect(check).toHaveBeenCalledTimes(1)
    release?.('settled')
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledTimes(2)
    expect(maximum).toBe(1)
    monitor.stop()
    release?.('settled')
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000)
    expect(check).toHaveBeenCalledTimes(2)
    expect(maximum).toBe(1)
  })

  it('para quando o PR fecha ou é mergeado e lista vazia não deixa timer ativo', async () => {
    const list = vi.fn(async () => [item])
    const check = vi.fn().mockResolvedValue('done')
    const monitor = createPullRequestMonitor({ list, check })
    monitor.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    list.mockResolvedValueOnce([])
    monitor.nudge()
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(list).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    monitor.stop()
  })
})
