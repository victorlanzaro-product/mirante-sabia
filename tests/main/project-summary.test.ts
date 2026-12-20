import { describe, expect, it } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { pendingRequests, summarizeProject } from '../../src/main/project-summary'

const projectId = 'projeto-ficticio'
const event = (id: string, type: DomainEvent['type'], occurredAt: string, payload: unknown): DomainEvent => ({
  id, type, projectId, actorId: 'user', correlationId: 'sessao-ficticia', occurredAt, payload: payload as Record<string, unknown>
})

describe('resumo do projeto com sessão do terminal esperando', () => {
  it('mantém o total do sino e o texto que a notificação usa', () => {
    const events = [
      event('open', 'terminal.opened', '2026-12-20T10:00:00.000Z', { sessionId: 'sessao-ficticia', worktreeId: 'wt-ficticio', openedAt: '2026-12-20T10:00:00.000Z', agent: 'codex-cli' }),
      event('wait', 'terminal.activity.changed', '2026-12-20T10:03:00.000Z', { sessionId: 'sessao-ficticia', worktreeId: 'wt-ficticio', state: 'waiting', kind: 'auth', at: '2026-12-20T10:03:00.000Z' })
    ]
    expect(pendingRequests(projectId, events, Date.parse('2026-12-20T10:03:01.000Z'))).toEqual([
      { id: 'session:sessao-ficticia:2026-12-20T10:03:00.000Z', label: 'Codex pediu login' }
    ])
    expect(summarizeProject(projectId, events, Date.parse('2026-12-20T10:03:01.000Z'))).toMatchObject({ needsYou: 1 })
  })
})
