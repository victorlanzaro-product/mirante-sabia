import { describe, expect, it } from 'vitest'
import { createSessionActivity, type ActivitySignal } from '../../src/main/terminal/session-activity'

const sessionId = 'sessao-ficticia'
const signal = (state: ActivitySignal['state'], at: string, kind?: ActivitySignal['kind']): ActivitySignal => ({ sessionId, state, at, source: 'hook', ...(kind ? { kind } : {}) })

describe('atividade da sessão de terminal', () => {
  it('grava mudanças de estado uma vez e expõe o horário da mudança', () => {
    const events: unknown[] = []
    const activity = createSessionActivity({ publish: (event) => events.push(event), now: () => '2026-12-20T12:00:00.000Z' })
    activity.opened(sessionId, 'projeto-ficticio', 'wt-ficticio')

    activity.report(signal('working', '2026-12-20T12:00:01.000Z'))
    activity.report(signal('waiting', '2026-12-20T12:01:00.000Z', 'permission'))
    activity.report(signal('working', '2026-12-20T12:02:00.000Z'))
    activity.report(signal('turn_done', '2026-12-20T12:03:00.000Z'))

    expect(events).toHaveLength(4)
    expect(activity.current(sessionId)).toEqual({ state: 'turn_done', since: '2026-12-20T12:03:00.000Z' })
  })

  it('ignora sinal repetido e sinal mais antigo', () => {
    const events: unknown[] = []
    const activity = createSessionActivity({ publish: (event) => events.push(event), now: () => '2026-12-20T12:00:00.000Z' })
    activity.opened(sessionId, 'projeto-ficticio', 'wt-ficticio')
    activity.report(signal('working', '2026-12-20T12:00:01.000Z'))
    activity.report(signal('working', '2026-12-20T12:00:02.000Z'))
    activity.report(signal('waiting', '2026-12-20T12:00:00.000Z', 'question'))
    expect(events).toHaveLength(1)
    expect(activity.current(sessionId)).toEqual({ state: 'working', since: '2026-12-20T12:00:01.000Z' })
  })

  it('fecha mesmo sem sinal final e não deixa sinal tardio reabrir a sessão', () => {
    const events: Array<{ type: string; payload: Record<string, unknown> }> = []
    const activity = createSessionActivity({ publish: (event) => events.push(event as typeof events[number]), now: () => '2026-12-20T12:05:00.000Z' })
    activity.opened(sessionId, 'projeto-ficticio', 'wt-ficticio')
    activity.report(signal('waiting', '2026-12-20T12:01:00.000Z', 'question'))
    activity.closed(sessionId)
    activity.report(signal('working', '2026-12-20T12:06:00.000Z'))
    expect(events.map((event) => event.payload.state)).toEqual(['waiting', 'closed'])
    expect(activity.current(sessionId)).toEqual({ state: 'closed', since: '2026-12-20T12:05:00.000Z' })
  })

  it('ignora sessão desconhecida e mantém working sem inventar estado depois do prazo', () => {
    let now = '2026-12-20T12:00:00.000Z'
    const events: unknown[] = []
    const activity = createSessionActivity({ publish: (event) => events.push(event), now: () => now, staleMs: 60_000 })
    activity.report(signal('waiting', now, 'auth'))
    activity.opened(sessionId, 'projeto-ficticio', 'wt-ficticio')
    activity.report(signal('working', now))
    now = '2026-12-20T12:31:00.000Z'
    expect(activity.current(sessionId)).toEqual({ state: 'working', since: '2026-12-20T12:00:00.000Z' })
    expect(activity.current('desconhecida')).toBeUndefined()
    expect(events).toHaveLength(1)
  })

  it('o evento guarda somente estado, motivo, hora e ids', () => {
    const events: Array<{ payload: Record<string, unknown> }> = []
    const activity = createSessionActivity({ publish: (event) => events.push(event as typeof events[number]), now: () => '2026-12-20T12:00:00.000Z' })
    activity.opened(sessionId, 'projeto-ficticio', 'wt-ficticio')
    activity.report({ ...signal('waiting', '2026-12-20T12:00:01.000Z', 'permission'), text: 'segredo fictício' } as ActivitySignal)
    expect(Object.keys(events[0].payload).sort()).toEqual(['at', 'kind', 'sessionId', 'state', 'worktreeId'])
    expect(JSON.stringify(events)).not.toContain('segredo fictício')
  })
})
