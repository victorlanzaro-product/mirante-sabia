import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, palette, primitives, semanticColors, usedPairs } from '../../src/renderer/src/palette'

const ade = readFileSync('src/renderer/src/ade.css', 'utf8')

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

  it('texto do botão primário sobre #1F7A4D passa 4,5:1 (5,32)', () => {
    expect(round(contrastRatio(palette.onPrimary, palette.primary))).toBe(5.32)
  })

  // O verde fica em 2,47:1 sobre o elevado. Onde o botão primário aparece nele (cartão "Precisa de você"),
  // leva contorno de 1 px na cor do texto (ade.css), e é esse contorno que precisa de 3:1.
  it('botão primário #1F7A4D passa 3:1 sobre bg e surface; no elevado, o contorno na cor do texto passa 3:1', () => {
    expect(palette.primary).toBe('#1f7a4d')
    expect(round(contrastRatio(palette.primary, palette.bg))).toBe(3.33)
    for (const surface of [palette.bg, palette.surface]) expect(contrastRatio(palette.primary, surface)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(palette.primary, palette.surfaceRaised)).toBeLessThan(3)
    expect(contrastRatio(palette.text, palette.surfaceRaised)).toBeGreaterThanOrEqual(3)
    expect(ade).toMatch(/\.ade \.ade-needs-you \.ade-primary \{ border-color: var\(--ade-text\); \}/)
  })

  it('anel de foco passa 3:1 contra todos os fundos e contra o botão primário', () => {
    for (const surface of [...Object.values(backgrounds), palette.primary]) expect(contrastRatio(palette.focus, surface)).toBeGreaterThanOrEqual(3)
  })

  it('título grande (texto) passa 3:1', () => {
    for (const surface of Object.values(backgrounds)) expect(contrastRatio(palette.text, surface)).toBeGreaterThanOrEqual(3)
  })
})

describe('contraste AA dos tokens semânticos Cerrado (5a)', () => {
  const c = semanticColors
  const grounds = { bg: c.bg, surface: c.surface, surfaceRaised: c.surfaceRaised }
  const states = ['Running', 'Review', 'NeedsYou', 'Blocked', 'Idle'] as const

  for (const token of ['text', 'textMuted'] as const) {
    for (const [groundName, ground] of Object.entries(grounds)) {
      it(`${token} sobre ${groundName} passa 4,5:1`, () => {
        expect(contrastRatio(c[token], ground)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }

  const mix14 = (fg: string, bg: string) => '#' + [1, 3, 5].map((o) =>
    Math.round(parseInt(fg.slice(o, o + 2), 16) * 0.14 + parseInt(bg.slice(o, o + 2), 16) * 0.86).toString(16).padStart(2, '0')).join('')

  for (const state of states) {
    it(`estado ${state}: fundo tingido é a cor do estado a 14% sobre surface`, () => {
      expect(c[`state${state}Bg`]).toBe(mix14(c[`state${state}`], c.surface))
    })

    it(`estado ${state}: texto passa 4,5:1 sobre surface e sobre o próprio fundo tingido`, () => {
      expect(contrastRatio(c[`state${state}`], c.surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(c[`state${state}`], c[`state${state}Bg`])).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(c.text, c[`state${state}Bg`])).toBeGreaterThanOrEqual(4.5)
    })

    it(`estado ${state}: borda passa 3:1 sobre surface (elemento gráfico)`, () => {
      expect(contrastRatio(c[`state${state}Border`], c.surface)).toBeGreaterThanOrEqual(3)
    })
  }

  it('violeta de "em revisão" #B89CFF passa 4,5:1 como texto sobre #141D31 (7,39) e #10182B (7,78)', () => {
    expect(primitives.violet300).toBe('#b89cff')
    expect(round(contrastRatio(c.stateReview, primitives.night800))).toBe(7.39)
    expect(round(contrastRatio(c.stateReview, primitives.night900))).toBe(7.78)
  })

  it('foco passa 3:1 sobre bg, surface e o botão primário', () => {
    for (const ground of [c.bg, c.surface, c.surfaceRaised, c.actionPrimary]) expect(contrastRatio(c.focus, ground)).toBeGreaterThanOrEqual(3)
  })

  it('texto do botão primário passa 4,5:1 sobre a ação primária', () => {
    expect(contrastRatio(c.onActionPrimary, c.actionPrimary)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('contraste AA dos pares usados pelas folhas (5b · usedPairs)', () => {
  const minimum = { text: 4.5, ui: 3 } as const

  it.each(usedPairs.map((pair) => [`${pair.fg} sobre ${pair.bg} (${pair.kind})`, pair] as const))('%s', (_, pair) => {
    const ratio = contrastRatio(semanticColors[pair.fg], semanticColors[pair.bg])
    expect(ratio, pair.where).toBeGreaterThanOrEqual(minimum[pair.kind])
  })

  it('cobre texto, texto secundário, foco e borda de controle nos três fundos', () => {
    for (const [fg, kind] of [['text', 'text'], ['textMuted', 'text'], ['focus', 'ui'], ['borderStrong', 'ui']] as const)
      for (const bg of ['bg', 'surface', 'surfaceRaised'] as const)
        expect(usedPairs.some((pair) => pair.fg === fg && pair.bg === bg && pair.kind === kind), `${fg}/${bg}`).toBe(true)
  })

  it('cobre o anel de foco, o texto positivo e o bloco de código', () => {
    const has = (fg: string, bg: string, kind: string) => usedPairs.some((pair) => pair.fg === fg && pair.bg === bg && pair.kind === kind)
    for (const bg of ['bg', 'surface', 'surfaceRaised']) expect(has('focusRing', bg, 'ui'), bg).toBe(true)
    for (const bg of ['codeBg', 'surface']) expect(has('positive', bg, 'text'), bg).toBe(true)
    expect(has('textMuted', 'codeBg', 'text')).toBe(true)
  })

  it('a divisória decorativa não é borda de controle (fica fora dos pares de 3:1)', () => {
    expect(contrastRatio(semanticColors.border, semanticColors.surfaceRaised)).toBeLessThan(3)
    expect(usedPairs.some((pair) => pair.fg === 'border')).toBe(false)
  })
})

describe('cada cor tem um papel só', () => {
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
    const max = Math.max(r, g, b)
    const delta = max - Math.min(r, g, b)
    if (delta === 0) return 0
    const sector = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
    return (sector * 60 + 360) % 360
  }
  const hueDistance = (a: string, b: string) => Math.min(Math.abs(hue(a) - hue(b)), 360 - Math.abs(hue(a) - hue(b)))
  const isAmber = (hex: string) => hueDistance(hex, semanticColors.stateNeedsYou) < 25

  it('âmbar só em "esperando você"', () => {
    const amber = Object.entries(semanticColors).filter(([, value]) => isAmber(value)).map(([token]) => token)
    expect(amber.filter((token) => !token.startsWith('stateNeedsYou'))).toEqual([])
    expect(amber).toContain('stateNeedsYou')
  })

  it('anel de foco e aviso de demonstração não são âmbar', () => {
    for (const color of [semanticColors.focusRing, semanticColors.focus, palette.focus, palette.demo]) expect(isAmber(color), color).toBe(false)
    expect(semanticColors.focus).toBe(semanticColors.focusRing)
    expect(palette.focus).toBe(semanticColors.focusRing)
  })

  it('"trabalhando" fica a mais de 40° do verde da ação', () => {
    expect(hueDistance(semanticColors.stateRunning, semanticColors.actionPrimary)).toBeGreaterThan(40)
  })
})
