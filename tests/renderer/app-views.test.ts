import { describe, expect, it } from 'vitest'
import { parseViewHash } from '../../src/renderer/src/app-views'

describe('rotas da casca (A1a)', () => {
  it('abre a ADE sem hash, como tela inicial', () => {
    expect(parseViewHash('')).toBe('ade')
    expect(parseViewHash('#/')).toBe('ade')
  })
  it('leva o hash antigo #/canvas para a ADE, sem erro', () => {
    expect(parseViewHash('#/canvas')).toBe('ade')
  })
  it('mantém #/office no escritório e as demais visões', () => {
    expect(parseViewHash('#/office')).toBe('office')
    expect(parseViewHash('#/ade')).toBe('ade')
    expect(parseViewHash('#/activity')).toBe('activity')
    expect(parseViewHash('#/settings')).toBe('settings')
    expect(parseViewHash('#/qualquer-coisa')).toBe('ade')
  })
})
