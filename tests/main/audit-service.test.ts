import { describe, expect, it } from 'vitest'
import { buildAuditBundle } from '../../src/main/audit-service'
import type { DomainEvent } from '../../src/shared/domain'

describe('audit export', () => {
  it('exports replayable events and a snapshot without secrets', () => {
    const event: DomainEvent = {
      id: 'event-1', type: 'message.sent', projectId: 'project-b', actorId: 'dev', correlationId: 'run-1', occurredAt: '2026-08-27T10:00:00Z',
      payload: { from: 'dev', to: 'maestro', body: 'npm test token=super-secret sk-abcdefghijklmnop', taskId: 'task-1', apiKey: 'raw-secret' }
    }
    const bundle = buildAuditBundle([event], '2026-08-27T11:00:00Z')
    const serialized = JSON.stringify(bundle)
    expect(bundle).toMatchObject({ schemaVersion: 1, projectId: 'project-b', eventCount: 1, exportedAt: '2026-08-27T11:00:00Z' })
    expect(serialized).toContain('token=[REDACTED]')
    expect(serialized).toContain('[REDACTED_API_KEY]')
    expect(serialized).not.toContain('super-secret')
    expect(serialized).not.toContain('raw-secret')
  })
})
