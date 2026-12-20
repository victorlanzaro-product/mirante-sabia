import { describe, expect, it, vi } from 'vitest'
import { agentsWorking, createKeepAwake, nextSessionExpiry, registerKeepAwakeShutdown, workingCounts } from '../../src/main/keep-awake'
import type { DomainEvent } from '../../src/shared/domain'

const projectId = 'proj-ficticio'
const now = Date.parse('2026-12-20T16:00:00.000Z')

function event(type: DomainEvent['type'], payload: Record<string, unknown>, index: number): DomainEvent {
  return {
    id: `event-${index}`,
    type,
    projectId,
    actorId: 'system',
    correlationId: 'exec-ficticia',
    occurredAt: new Date(now + index).toISOString(),
    payload
  }
}

function execution(status: 'queued' | 'running' | 'succeeded' = 'running') {
  return {
    id: 'exec-ficticia', projectId, taskId: 'task-ficticia', kind: 'implementation', agentId: 'dev',
    provider: 'codex-cli', status, attempt: 1
  }
}

function baseEvents(status: 'queued' | 'running' | 'succeeded' = 'running'): DomainEvent[] {
  return [event('execution.created', { execution: execution(status) }, 0)]
}

function fakeBlocker(options: { startThrows?: boolean; reportsStarted?: boolean; stopThrows?: boolean; isStartedThrows?: boolean } = {}) {
  let nextId = 1
  const active = new Set<number>()
  const start = vi.fn(() => {
    if (options.startThrows) throw new Error('fictitious start failure')
    const id = nextId++
    if (options.reportsStarted !== false) active.add(id)
    return id
  })
  const stop = vi.fn((id: number) => {
    if (options.stopThrows) throw new Error('fictitious stop failure')
    active.delete(id)
  })
  return { blocker: { start, stop, isStarted: (id: number) => {
    if (options.isStartedThrows) throw new Error('fictitious status failure')
    return active.has(id)
  } }, active }
}

describe('proteção contra suspensão durante trabalho de agentes', () => {
  it('conta execuções queued e running, mas não execuções terminadas', () => {
    expect(workingCounts(baseEvents('queued'), now)).toEqual({ liveExecutions: 1, workingSessions: 0 })
    expect(workingCounts(baseEvents('running'), now)).toEqual({ liveExecutions: 1, workingSessions: 0 })
    const finished = [...baseEvents(), event('execution.succeeded', { executionId: 'exec-ficticia', taskId: 'task-ficticia' }, 1)]
    expect(workingCounts(finished, now).liveExecutions).toBe(0)
  })

  it('não conta uma execução enquanto há pedido de permissão aberto e volta a contar depois da resposta', () => {
    const permission = {
      id: 'permission-ficticia', projectId, executionId: 'exec-ficticia', taskId: 'task-ficticia', agentId: 'dev',
      command: 'npm test', status: 'pending', createdAt: new Date(now).toISOString()
    }
    const waiting = [...baseEvents(), event('permission.requested', { request: permission }, 1)]
    expect(workingCounts(waiting, now).liveExecutions).toBe(0)
    const answered = [...waiting, event('permission.decided', { requestId: 'permission-ficticia', decision: 'allow_once' }, 2)]
    expect(workingCounts(answered, now).liveExecutions).toBe(1)
  })

  it('não conta execução enfileirada enquanto o provider está pausado por limite', () => {
    const events = [
      ...baseEvents('running'),
      event('execution.cancelled', { executionId: 'exec-ficticia', taskId: 'task-ficticia', reason: 'Pausada: limite de uso' }, 1),
      event('provider.usage_limit.paused', { provider: 'codex-cli', pausedAt: new Date(now).toISOString(), message: 'limite fictício' }, 2)
    ]
    expect(workingCounts(events, now).liveExecutions).toBe(0)
  })

  it('conta sessões working recentes; encerra contagem após 30 minutos sem sinal', () => {
    const recent = event('terminal.activity.changed', {
      sessionId: 'sessao-ficticia', worktreeId: 'worktree-ficticio', state: 'working', at: new Date(now - 5 * 60_000).toISOString()
    }, 0)
    const stale = event('terminal.activity.changed', {
      sessionId: 'sessao-ficticia', worktreeId: 'worktree-ficticio', state: 'working', at: new Date(now - 31 * 60_000).toISOString()
    }, 0)
    expect(workingCounts([recent], now).workingSessions).toBe(1)
    expect(workingCounts([stale], now).workingSessions).toBe(0)
    expect(workingCounts([recent, event('terminal.activity.changed', {
      sessionId: 'sessao-ficticia', worktreeId: 'worktree-ficticio', state: 'waiting', at: new Date(now).toISOString()
    }, 1)], now).workingSessions).toBe(0)
    expect(nextSessionExpiry([[recent]], now)).toBe(now - 5 * 60_000 + 30 * 60_000 + 1)
    expect(nextSessionExpiry([[stale]], now)).toBeUndefined()
  })

  it('conta duas sessões working, mas não sessão waiting nem aprovação humana pendente', () => {
    const sessions = ['sessao-a', 'sessao-b'].map((sessionId, index) => event('terminal.activity.changed', {
      sessionId, worktreeId: 'worktree-ficticio', state: 'working', at: new Date(now).toISOString()
    }, index))
    expect(workingCounts(sessions, now).workingSessions).toBe(2)
    const waitingSession = event('terminal.activity.changed', {
      sessionId: 'sessao-c', worktreeId: 'worktree-ficticio', state: 'waiting', at: new Date(now).toISOString()
    }, 0)
    expect(workingCounts([waitingSession], now).workingSessions).toBe(0)

    const approval = {
      id: 'approval-ficticia', projectId, taskId: 'task-ficticia', executionId: 'exec-ficticia', status: 'pending',
      requestedBy: 'dev', requestedAt: new Date(now).toISOString()
    }
    const humanWait = [...baseEvents(), event('approval.requested', { approval, summary: 'Aguardando resposta fictícia' }, 1)]
    expect(workingCounts(humanWait, now).liveExecutions).toBe(0)
  })

  it('mantém o Mac acordado enquanto uma de duas sessões trabalha e solta após a última parar', () => {
    const first = event('terminal.activity.changed', {
      sessionId: 'sessao-a', worktreeId: 'worktree-ficticio', state: 'working', at: new Date(now).toISOString()
    }, 0)
    const second = event('terminal.activity.changed', {
      sessionId: 'sessao-b', worktreeId: 'worktree-ficticio', state: 'working', at: new Date(now).toISOString()
    }, 1)
    const oneWaiting = event('terminal.activity.changed', {
      sessionId: 'sessao-a', worktreeId: 'worktree-ficticio', state: 'waiting', at: new Date(now + 1).toISOString()
    }, 2)
    const lastClosed = event('terminal.closed', {
      sessionId: 'sessao-b', worktreeId: 'worktree-ficticio', closedAt: new Date(now + 2).toISOString(), exitCode: 0, reason: 'closed_by_user'
    }, 3)
    const { blocker } = fakeBlocker()
    const manager = createKeepAwake({ blocker, enabled: () => true, warn: vi.fn() })
    manager.update(agentsWorking(workingCounts([first, second], now)))
    expect(manager.held()).toBe(true)
    manager.update(agentsWorking(workingCounts([first, second, oneWaiting], now + 1)))
    expect(manager.held()).toBe(true)
    manager.update(agentsWorking(workingCounts([first, second, oneWaiting, lastClosed], now + 2)))
    expect(manager.held()).toBe(false)
    expect(blocker.stop).toHaveBeenCalledTimes(1)
  })

  it('combina execução e sessão como trabalho ativo', () => {
    expect(agentsWorking({ liveExecutions: 1, workingSessions: 1 })).toBe(true)
    expect(agentsWorking({ liveExecutions: 0, workingSessions: 0 })).toBe(false)
  })

  it('mantém um único bloqueio e o solta ao parar ou desligar a preferência', () => {
    const { blocker, active } = fakeBlocker()
    let enabled = true
    const manager = createKeepAwake({ blocker, enabled: () => enabled, warn: vi.fn() })
    manager.update(true)
    manager.update(true)
    expect(blocker.start).toHaveBeenCalledTimes(1)
    expect(manager.held()).toBe(true)
    enabled = false
    manager.update(true)
    expect(blocker.stop).toHaveBeenCalledTimes(1)
    expect(manager.held()).toBe(false)
    expect(active.size).toBe(0)
  })

  it('não mantém bloqueio com start com erro ou isStarted falso, e não tenta em laço', () => {
    const warn = vi.fn()
    const failed = fakeBlocker({ startThrows: true })
    const manager = createKeepAwake({ blocker: failed.blocker, enabled: () => true, warn })
    manager.update(true)
    expect(failed.blocker.start).toHaveBeenCalledTimes(1)
    expect(manager.held()).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)

    const unstarted = fakeBlocker({ reportsStarted: false })
    const second = createKeepAwake({ blocker: unstarted.blocker, enabled: () => true, warn })
    second.update(true)
    expect(unstarted.blocker.start).toHaveBeenCalledTimes(1)
    expect(second.held()).toBe(false)
  })

  it('tenta liberar o id se a confirmação do start falhar', () => {
    const warn = vi.fn()
    const { blocker } = fakeBlocker({ isStartedThrows: true })
    const manager = createKeepAwake({ blocker, enabled: () => true, warn })
    manager.update(true)
    expect(blocker.start).toHaveBeenCalledTimes(1)
    expect(blocker.stop).toHaveBeenCalledTimes(1)
    expect(manager.held()).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('marca como solto mesmo quando stop lança erro', () => {
    const warn = vi.fn()
    const { blocker } = fakeBlocker({ stopThrows: true })
    const manager = createKeepAwake({ blocker, enabled: () => true, warn })
    manager.update(true)
    manager.stop()
    expect(manager.held()).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('solta o bloqueio nos eventos before-quit e will-quit', () => {
    const { blocker } = fakeBlocker()
    const manager = createKeepAwake({ blocker, enabled: () => true, warn: vi.fn() })
    const listeners = new Map<string, () => void>()
    registerKeepAwakeShutdown((name, listener) => { listeners.set(name, listener); return undefined }, manager)
    manager.update(true)
    listeners.get('before-quit')?.()
    expect(manager.held()).toBe(false)
    manager.update(true)
    listeners.get('will-quit')?.()
    expect(manager.held()).toBe(false)
  })
})
