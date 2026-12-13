import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../src/shared/domain'

const fixture = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/legacy-project-events.json'), 'utf8')) as DomainEvent[]

describe('legacy project event compatibility', () => {
  it('replays old and new events for the same agent in the legacy project', async () => {
    const state = projectEvents(fixture)
    expect(state.projects[LEGACY_PROJECT_ID].name).toBe('Fixture legada')
    expect(state.agents['same-agent']).toMatchObject({ projectId: LEGACY_PROJECT_ID, status: 'working' })
    expect(state.events.map((event) => event.projectId)).toEqual(fixture.map(() => LEGACY_PROJECT_ID))
    const bus = new EventBus(new MemoryEventRepository())
    await bus.publish(fixture[0])
    await expect(bus.list(LEGACY_PROJECT_ID)).resolves.toMatchObject([{ projectId: LEGACY_PROJECT_ID, id: 'legacy-project-created' }])
  })
})
