import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { createAttentionNotifier, type AttentionNotice } from '../../src/main/attention-notifier'

// Projetos e pedidos fictícios.
function setup(initial: Record<string, Array<{ id: string; label: string }>>, watching = '') {
  const requests = { ...initial }
  const listeners = new Set<(event: DomainEvent) => void>()
  const notices: AttentionNotice[] = []
  const badges: number[] = []
  let open = Object.keys(initial)
  let watched = watching
  const notifier = createAttentionNotifier({
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    projectIds: () => open,
    projectName: async (id) => `Projeto ${id}`,
    requests: async (id) => requests[id] ?? [],
    isWatching: (id) => id === watched,
    notify: (notice) => notices.push(notice),
    setBadge: (count) => badges.push(count),
    delayMs: 50
  })
  const emit = (projectId: string) => listeners.forEach((listener) => listener({ id: Math.random().toString(), type: 'task.created', projectId, actorId: 'x', correlationId: 'x', occurredAt: '2026-12-16T10:00:00Z', payload: {} }))
  return { notifier, requests, notices, badges, emit, setOpen: (ids: string[]) => { open = ids }, watch: (id: string) => { watched = id } }
}

afterEach(() => { vi.useRealTimers() })

describe('Aviso fora do app quando um projeto precisa de você', () => {
  it('pedidos que já existiam ao abrir não avisam; o Dock mostra o total', async () => {
    const t = setup({ a: [{ id: 'gate:1', label: 'aprovação de entrega pendente' }], b: [{ id: 'plan:1', label: 'plano' }] })
    await t.notifier.ready
    expect(t.notices).toEqual([])
    expect(t.badges.at(-1)).toBe(2)
    t.notifier.stop()
  })

  it('pedido novo em projeto fora de foco avisa uma vez, com nome do projeto e motivo', async () => {
    vi.useFakeTimers()
    const t = setup({ a: [], b: [] }, 'a')
    await t.notifier.ready
    t.requests.b = [{ id: 'plan:9', label: 'plano proposto aguardando decisão' }]
    t.emit('b'); t.emit('b'); t.emit('b')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices).toEqual([{ projectId: 'b', title: 'Projeto b está esperando você', body: 'plano proposto aguardando decisão' }])
    t.emit('b')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices).toHaveLength(1)
    t.notifier.stop()
  })

  it('sessão que espera você usa o mesmo aviso do pedido operacional', async () => {
    vi.useFakeTimers()
    const t = setup({ a: [] })
    await t.notifier.ready
    t.requests.a = [{ id: 'session:sessao-ficticia:since', label: 'Claude Code fez uma pergunta' }]
    t.emit('a')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices).toEqual([{ projectId: 'a', title: 'Projeto a está esperando você', body: 'Claude Code fez uma pergunta' }])
    t.notifier.stop()
  })

  it('não avisa no projeto que você está olhando, mas atualiza o Dock', async () => {
    vi.useFakeTimers()
    const t = setup({ a: [] }, 'a')
    await t.notifier.ready
    t.requests.a = [{ id: 'gate:1', label: 'aprovação' }]
    t.emit('a')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices).toEqual([])
    expect(t.badges.at(-1)).toBe(1)
    t.notifier.stop()
  })

  it('um pedido resolvido e outro novo ao mesmo tempo ainda avisam (compara por id, não por contagem)', async () => {
    vi.useFakeTimers()
    const t = setup({ a: [{ id: 'gate:1', label: 'aprovação' }] })
    await t.notifier.ready
    t.requests.a = [{ id: 'failed:2', label: 'execução falhou' }]
    t.emit('a')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices.map((notice) => notice.body)).toEqual(['execução falhou'])
    t.notifier.stop()
  })

  it('vários pedidos novos viram um aviso só; projeto fora da faixa é ignorado', async () => {
    vi.useFakeTimers()
    const t = setup({ a: [] })
    await t.notifier.ready
    t.requests.a = [{ id: '1', label: 'aprovação' }, { id: '2', label: 'plano' }, { id: '3', label: 'falha' }]
    t.requests.fechado = [{ id: '9', label: 'x' }]
    t.emit('a'); t.emit('fechado')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices.map((notice) => notice.body)).toEqual(['aprovação e mais 2'])
    t.notifier.stop()
  })

  it('projeto aberto no meio da sessão não avisa sobre o que já tinha', async () => {
    vi.useFakeTimers()
    const t = setup({ a: [] })
    await t.notifier.ready
    t.requests.novo = [{ id: 'gate:velho', label: 'antigo' }]
    t.setOpen(['a', 'novo'])
    t.emit('novo')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices).toEqual([])
    t.requests.novo = [...t.requests.novo, { id: 'gate:novo', label: 'novo pedido' }]
    t.emit('novo')
    await vi.advanceTimersByTimeAsync(60)
    expect(t.notices.map((notice) => notice.body)).toEqual(['novo pedido'])
    t.notifier.stop()
  })
})
