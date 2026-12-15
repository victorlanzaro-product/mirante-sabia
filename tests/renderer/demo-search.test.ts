import { describe, expect, it } from 'vitest'
import { isDemoSearch } from '../../src/renderer/src/events'

// Sem isto, no Electron o Event Log local (vazio) sobrescreve a demo de 12 agentes.
describe('modo demo não é sobrescrito pelo Event Log', () => {
  it('reconhece só ?demo=6, ?demo=12 e ?demo=ipe', () => {
    expect(isDemoSearch('?demo=12')).toBe(true)
    expect(isDemoSearch('?demo=6')).toBe(true)
    expect(isDemoSearch('?demo=ipe')).toBe(true)
    expect(isDemoSearch('')).toBe(false)
    expect(isDemoSearch('?demo=3')).toBe(false)
  })
})
