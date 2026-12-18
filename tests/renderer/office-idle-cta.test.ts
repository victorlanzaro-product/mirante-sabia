import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { miranteSprite, spriteForPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { OfficeScene, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { findMiranteSeat, isOfficeIdle, OFFICE_IDLE_CTA_TEXT } from '../../src/renderer/src/cerrado/office-idle-cta'
import { uiStates, type UiState } from '../../src/renderer/src/ui/state-meta'

const makeSeat = (opts: { agentId: string; mirante: boolean; seat: number; state: UiState; name?: string }): SceneSeat => {
  const animal = opts.mirante ? 'mirante' : 'capivara'
  const member: CastMember = {
    agentId: opts.agentId,
    animal,
    sprite: opts.mirante ? miranteSprite : spriteForPose(animal, 'trabalhando'),
    mirante: opts.mirante,
    seat: opts.seat
  }
  return { member, name: opts.name ?? (opts.mirante ? 'Mirante' : 'Capivara'), state: opts.state }
}

describe('office-idle-cta', () => {
  it('retorna false para lista vazia ou sem Mirante', () => {
    expect(isOfficeIdle([])).toBe(false)
    expect(isOfficeIdle([makeSeat({ agentId: 'a1', mirante: false, seat: 1, state: 'idle' })])).toBe(false)
    expect(findMiranteSeat([makeSeat({ agentId: 'a1', mirante: false, seat: 1, state: 'idle' })])).toBeUndefined()
  })

  it('cobre todos os UiState em isOfficeIdle', () => {
    const expectedIdle = new Set<UiState>(['idle', 'unknown'])
    for (const state of uiStates) {
      const onlyMirante = [makeSeat({ agentId: 'm1', mirante: true, seat: 0, state })]
      expect(isOfficeIdle(onlyMirante)).toBe(expectedIdle.has(state))

      const withWorker = [
        makeSeat({ agentId: 'm1', mirante: true, seat: 0, state: 'idle' }),
        makeSeat({ agentId: 'a1', mirante: false, seat: 1, state })
      ]
      expect(isOfficeIdle(withWorker)).toBe(expectedIdle.has(state))
    }
  })

  it('findMiranteSeat encontra o assento do Mirante', () => {
    const seats = [
      makeSeat({ agentId: 'a1', mirante: false, seat: 1, state: 'idle' }),
      makeSeat({ agentId: 'm1', mirante: true, seat: 0, state: 'idle' })
    ]
    expect(findMiranteSeat(seats)?.member.agentId).toBe('m1')
  })

  it('OfficeScene renderiza CTA do Mirante quando ocioso e não compacto', () => {
    const seats = [
      makeSeat({ agentId: 'm1', mirante: true, seat: 0, state: 'idle' }),
      makeSeat({ agentId: 'a1', mirante: false, seat: 1, state: 'idle' }),
      makeSeat({ agentId: 'a2', mirante: false, seat: 2, state: 'unknown' })
    ]
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(html).toContain('class="cz-mirante-cta"')
    expect(html).toContain(OFFICE_IDLE_CTA_TEXT)
    expect(html).toContain('aria-label="Me diga o que você precisa — iniciar conversa com o Mirante"')
    // Com o balão aberto o Mirante fica parado: a patrulha o levaria para cima do próprio balão.
    expect(html).not.toContain('is-patrolling')
    expect(html).toContain('cz-mirante-zone')
  })

  it('OfficeScene não renderiza CTA quando compact=true', () => {
    const seats = [makeSeat({ agentId: 'm1', mirante: true, seat: 0, state: 'idle' })]
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, compact: true, onSelect: () => {} }))
    expect(html).not.toContain('cz-mirante-cta')
    expect(html).not.toContain(OFFICE_IDLE_CTA_TEXT)
  })

  it('OfficeScene não renderiza CTA quando algum agente está ativo, revisando, aguardando, bloqueado ou sem sinal', () => {
    const activeStates: UiState[] = ['running', 'reviewing', 'needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed', 'no_signal']
    for (const state of activeStates) {
      const seats = [
        makeSeat({ agentId: 'm1', mirante: true, seat: 0, state: 'idle' }),
        makeSeat({ agentId: 'a1', mirante: false, seat: 1, state })
      ]
      const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
      expect(html).not.toContain('cz-mirante-cta')
      expect(html).not.toContain(OFFICE_IDLE_CTA_TEXT)
    }
  })

  it('office-cta.css não usa cores hexadecimais hardcoded', () => {
    const css = readFileSync('src/renderer/src/cerrado/office-cta.css', 'utf8')
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})
