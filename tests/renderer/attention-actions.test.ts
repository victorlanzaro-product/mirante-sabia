import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const office = readFileSync('src/renderer/src/Office.tsx', 'utf8')
const bridge = readFileSync('src/shared/bridge.ts', 'utf8')

describe('attention queue actions', () => {
  it('queue action only calls the existing navigation callback and does not decide', () => {
    expect(office).toContain('onClick={() => onAttentionAction?.(agent)}')
    expect(office).not.toMatch(/onClick=\{[^}]*decideApproval|onClick=\{[^}]*decidePlan/)
    expect(office).not.toContain('events.publish')
  })

  it('renderer bridge exposes event list and subscription without event publishing', () => {
    expect(bridge).toContain('list(projectId?: string)')
    expect(bridge).toContain('subscribe(listener: (event: DomainEvent) => void)')
    expect(bridge).not.toMatch(/events:\s*\{[^}]*publish\s*\(/s)
  })
})
