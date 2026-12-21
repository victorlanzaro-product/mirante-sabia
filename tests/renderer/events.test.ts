import { describe, expect, it } from 'vitest'
import { isDemoSearch } from '../../src/renderer/src/events'

describe('modos de demonstração', () => {
  it('reconhece a prévia de primeiro uso sem confundir outras rotas', () => {
    expect(isDemoSearch('?demo=primeiro-uso')).toBe(true)
    expect(isDemoSearch('?demo=ipe')).toBe(true)
    expect(isDemoSearch('?demo=outro')).toBe(false)
  })
})
