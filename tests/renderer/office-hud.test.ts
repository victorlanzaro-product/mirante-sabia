import { describe, expect, it } from 'vitest'
import { projectOfficeHud } from '../../src/renderer/src/office-hud'
import type { OfficeSceneModel } from '../../src/renderer/src/office-scene-model'

const scene = (agents: OfficeSceneModel['agents'], summary: OfficeSceneModel['summary']): Pick<OfficeSceneModel, 'agents' | 'summary'> => ({ agents, summary })

const agent = (visualState: OfficeSceneModel['agents'][number]['visualState']): OfficeSceneModel['agents'][number] => ({
  id: visualState,
  name: visualState,
  role: 'developer',
  visualState,
  zone: 'hot-desk',
  destinationId: 'station-1',
  appearance: { skin: '#000', hair: '#000', shirt: '#000', trousers: '#000', accessory: 'none', badge: 'developer' },
  secondaryConsultations: 0,
  commands: []
})

describe('office HUD', () => {
  it('counts only agents carrying the shared attention projection', () => {
    const hud = projectOfficeHud(scene([agent('working'), agent('blocked')], { working: 1, blocked: 1, activeTasks: 2 }))
    expect(hud.needsYou).toBe(0)
    expect(hud.blocked).toBe(1)
    expect(hud.tasks).toBe(2)
  })

  it('uses exact needsYou cardinality and keeps blocked separate', () => {
    const hud = projectOfficeHud(scene(
      [{ ...agent('awaiting_human'), needsYou: { reason: 'gate', since: '2026-01-01T00:00:00Z', action: 'decide' } }, agent('blocked'), agent('failed'), agent('working')],
      { working: 1, blocked: 3, activeTasks: 4 }
    ))
    expect(hud.needsYou).toBe(1)
    expect(hud.blocked).toBe(2)
    expect(hud.tasks).toBe(4)
  })

  it('does not count a human gate as blocked', () => {
    const gateAgent = { ...agent('awaiting_human'), needsYou: { reason: 'gate' as const, since: '2026-01-01T00:00:00Z', action: 'decide' as const } }
    const hud = projectOfficeHud(scene([gateAgent], { working: 0, blocked: 0, activeTasks: 1 }))
    expect(hud).toEqual({ needsYou: 1, blocked: 0, tasks: 1 })
  })
})
