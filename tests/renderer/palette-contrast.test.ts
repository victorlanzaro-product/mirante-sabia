import { describe, expect, it } from 'vitest'
import { contrastRatio, palette } from '../../src/renderer/src/palette'

const round = (value: number) => Math.round(value * 100) / 100
const backgrounds = { bg: palette.bg, surface: palette.surface, surfaceRaised: palette.surfaceRaised }

describe('contraste AA sobre os tokens da paleta (item 13/14)', () => {
  it('calcula a razão WCAG conhecida para preto e branco', () => {
    expect(round(contrastRatio('#000000', '#ffffff'))).toBe(21)
    expect(round(contrastRatio('#ffffff', '#ffffff'))).toBe(1)
  })

  // Texto normal: nome do agente no topo da sessão, títulos "Mudanças"/"Arquivos", rótulos e estados.
  const textTokens = ['text', 'textMuted', 'demo', 'stateWorking', 'stateNeedsYou', 'stateBlocked', 'stateIdle'] as const
  for (const token of textTokens) {
    for (const [surfaceName, surface] of Object.entries(backgrounds)) {
      it(`${token} sobre ${surfaceName} passa 4,5:1`, () => {
        expect(contrastRatio(palette[token], surface)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }

  it('texto do botão primário sobre #00846C passa 4,5:1 (4,65)', () => {
    expect(round(contrastRatio(palette.onPrimary, palette.primary))).toBe(4.65)
  })

  it('botão primário #00846C contra cada fundo passa 3:1 (elemento gráfico)', () => {
    expect(palette.primary).toBe('#00846c')
    expect(round(contrastRatio(palette.primary, palette.bg))).toBe(3.8)
    for (const surface of Object.values(backgrounds)) expect(contrastRatio(palette.primary, surface)).toBeGreaterThanOrEqual(3)
  })

  it('anel de foco passa 3:1 contra todos os fundos e contra o botão primário', () => {
    for (const surface of [...Object.values(backgrounds), palette.primary]) expect(contrastRatio(palette.focus, surface)).toBeGreaterThanOrEqual(3)
  })

  it('título grande (texto) passa 3:1', () => {
    for (const surface of Object.values(backgrounds)) expect(contrastRatio(palette.text, surface)).toBeGreaterThanOrEqual(3)
  })
})
