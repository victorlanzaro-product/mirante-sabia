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
  it('leads with working count when nobody waits on the human gate', () => {
    const hud = projectOfficeHud(scene([agent('working'), agent('blocked')], { working: 1, blocked: 1, activeTasks: 2 }))
    expect(hud.first).toEqual({ label: 'Trabalhando', value: 1, kind: 'flow' })
    expect(hud.blocked).toBe(1)
    expect(hud.tasks).toBe(2)
  })

  it('leads with Sua vez and keeps blocked separate from the gate', () => {
    const hud = projectOfficeHud(scene(
      [agent('awaiting_human'), agent('blocked'), agent('failed'), agent('working')],
      { working: 1, blocked: 3, activeTasks: 4 }
    ))
    expect(hud.first).toEqual({ label: 'Sua vez', value: 1, kind: 'turn' })
    expect(hud.blocked).toBe(2)
    expect(hud.tasks).toBe(4)
  })
})
