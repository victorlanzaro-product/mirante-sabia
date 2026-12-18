import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { maestroSprite, spriteForPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { OfficeScene, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { findMaestroSeat, isOfficeIdle, OFFICE_IDLE_CTA_TEXT } from '../../src/renderer/src/cerrado/office-idle-cta'
import { uiStates, type UiState } from '../../src/renderer/src/ui/state-meta'

const makeSeat = (opts: { agentId: string; maestro: boolean; seat: number; state: UiState; name?: string }): SceneSeat => {
  const animal = opts.maestro ? 'maestro' : 'capivara'
  const member: CastMember = {
    agentId: opts.agentId,
    animal,
    sprite: opts.maestro ? maestroSprite : spriteForPose(animal, 'trabalhando'),
    maestro: opts.maestro,
    seat: opts.seat
  }
  return { member, name: opts.name ?? (opts.maestro ? 'Maestro' : 'Capivara'), state: opts.state }
}

describe('office-idle-cta', () => {
  it('retorna false para lista vazia ou sem Maestro', () => {
    expect(isOfficeIdle([])).toBe(false)
    expect(isOfficeIdle([makeSeat({ agentId: 'a1', maestro: false, seat: 1, state: 'idle' })])).toBe(false)
    expect(findMaestroSeat([makeSeat({ agentId: 'a1', maestro: false, seat: 1, state: 'idle' })])).toBeUndefined()
  })

  it('cobre todos os UiState em isOfficeIdle', () => {
    const expectedIdle = new Set<UiState>(['idle', 'unknown'])
    for (const state of uiStates) {
      const onlyMaestro = [makeSeat({ agentId: 'm1', maestro: true, seat: 0, state })]
      expect(isOfficeIdle(onlyMaestro)).toBe(expectedIdle.has(state))

      const withWorker = [
        makeSeat({ agentId: 'm1', maestro: true, seat: 0, state: 'idle' }),
        makeSeat({ agentId: 'a1', maestro: false, seat: 1, state })
      ]
      expect(isOfficeIdle(withWorker)).toBe(expectedIdle.has(state))
    }
  })

  it('findMaestroSeat encontra o assento do Maestro', () => {
    const seats = [
      makeSeat({ agentId: 'a1', maestro: false, seat: 1, state: 'idle' }),
      makeSeat({ agentId: 'm1', maestro: true, seat: 0, state: 'idle' })
    ]
    expect(findMaestroSeat(seats)?.member.agentId).toBe('m1')
  })

  it('OfficeScene renderiza CTA do Maestro quando ocioso e não compacto', () => {
    const seats = [
      makeSeat({ agentId: 'm1', maestro: true, seat: 0, state: 'idle' }),
      makeSeat({ agentId: 'a1', maestro: false, seat: 1, state: 'idle' }),
      makeSeat({ agentId: 'a2', maestro: false, seat: 2, state: 'unknown' })
    ]
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(html).toContain('class="cz-maestro-cta"')
    expect(html).toContain(OFFICE_IDLE_CTA_TEXT)
    expect(html).toContain('aria-label="Me diga o que você precisa — iniciar conversa com o Maestro"')
    // Com o balão aberto o Maestro fica parado: a patrulha o levaria para cima do próprio balão.
    expect(html).not.toContain('is-patrolling')
    expect(html).toContain('cz-maestro-zone')
  })

  it('OfficeScene não renderiza CTA quando compact=true', () => {
    const seats = [makeSeat({ agentId: 'm1', maestro: true, seat: 0, state: 'idle' })]
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, compact: true, onSelect: () => {} }))
    expect(html).not.toContain('cz-maestro-cta')
    expect(html).not.toContain(OFFICE_IDLE_CTA_TEXT)
  })

  it('OfficeScene não renderiza CTA quando algum agente está ativo, revisando, aguardando, bloqueado ou sem sinal', () => {
    const activeStates: UiState[] = ['running', 'reviewing', 'needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed', 'no_signal']
    for (const state of activeStates) {
      const seats = [
        makeSeat({ agentId: 'm1', maestro: true, seat: 0, state: 'idle' }),
        makeSeat({ agentId: 'a1', maestro: false, seat: 1, state })
      ]
      const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
      expect(html).not.toContain('cz-maestro-cta')
      expect(html).not.toContain(OFFICE_IDLE_CTA_TEXT)
    }
  })

  it('office-cta.css não usa cores hexadecimais hardcoded', () => {
    const css = readFileSync('src/renderer/src/cerrado/office-cta.css', 'utf8')
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})
