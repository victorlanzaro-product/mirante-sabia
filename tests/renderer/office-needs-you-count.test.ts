import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { agentGroups, waitsForYou } from '../../src/renderer/src/agent-groups-model'
import { miranteSprite, spriteForPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { OfficeScene, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { uiStates, type UiState } from '../../src/renderer/src/ui/state-meta'

// Fixture fictícia: agentes de demonstração, sem dados reais.
const seat = (agentId: string, index: number, state: UiState, mirante = false): SceneSeat => {
  const animal = mirante ? 'mirante' : 'capivara'
  const member: CastMember = { agentId, animal, sprite: mirante ? miranteSprite : spriteForPose(animal, 'trabalhando'), mirante, seat: index }
  return { member, name: agentId, state }
}

describe('"Esperando você" igual no Escritório e na tela Trabalho', () => {
  it('waitsForYou segue o grupo "Esperando você" da tela Trabalho para todo UiState', () => {
    for (const state of uiStates) {
      const inGroup = agentGroups([{ id: 'x', state, requests: [] }])[0].id === 'needs_you'
      expect(waitsForYou(state)).toBe(inGroup)
    }
  })

  it('o contador do Escritório não soma agentes bloqueados nem com falha', () => {
    const seats = [
      seat('mirante-ficticio', 0, 'running', true),
      seat('revisor-ficticio', 1, 'delivery_ready'),
      seat('bloqueado-ficticio', 2, 'blocked'),
      seat('falhou-ficticio', 3, 'failed')
    ]
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(html).toMatch(/<strong>1<\/strong> esperando você/)
  })
})
