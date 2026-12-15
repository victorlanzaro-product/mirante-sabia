import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const bridge = readFileSync('src/shared/bridge.ts', 'utf8')

describe('attention queue actions', () => {
  it('renderer bridge exposes event list and subscription without event publishing', () => {
    expect(bridge).toContain('list(projectId?: string)')
    expect(bridge).toContain('subscribe(listener: (event: DomainEvent) => void)')
    expect(bridge).not.toMatch(/events:\s*\{[^}]*publish\s*\(/s)
  })
})
