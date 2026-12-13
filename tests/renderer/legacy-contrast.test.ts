import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, palette } from '../../src/renderer/src/palette'

// C13 (#16): textos herdados do tema claro dentro da ADE escura e da navegação.
const natural = readFileSync('src/renderer/src/natural-theme.css', 'utf8')
const ade = readFileSync('src/renderer/src/ade.css', 'utf8')
const token = (name: string) => natural.match(new RegExp(`--natural-${name}:\\s*(#[0-9a-f]{6})`, 'i'))![1]
const colorIn = (css: string, selector: string) => {
  const rule = css.split('\n').find((line) => line.split('{')[0].split(',').map((s) => s.trim()).includes(selector))
  const value = rule?.match(/color:\s*var\(--ade-([a-z-]+)\)/)?.[1]
  return value ? (palette as Record<string, string>)[value.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] : undefined
}

describe('contraste AA dos textos herdados (C13)', () => {
  it('labels da navegação e números verdes passam 4,5:1 nos fundos claros', () => {
    expect(contrastRatio(token('muted'), '#e4e9f1')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(token('sage-deep'), token('surface-muted'))).toBeGreaterThanOrEqual(4.5)
  })

  it('demo 12 populado: status do plano e contador de alerta passam 4,5:1 nos fundos claros', () => {
    expect(natural).toMatch(/\.plan-summary > span \{ color: var\(--natural-sage-deep\) !important/)
    expect(contrastRatio(token('sage-deep'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(token('brick'), token('surface-muted'))).toBeGreaterThanOrEqual(4.5)
  })

  it('rótulo dentro do cartão claro "Próxima ação" segue escuro (sem regressão)', () => {
    expect(ade).toMatch(/\.ade \.maestro-command-next \.maestro-command-label \{ color: var\(--natural-muted\)/)
    expect(contrastRatio(token('muted'), token('surface-muted'))).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ['.ade .maestro-chat-heading h3', 'surface'],
    ['.ade .maestro-command-header h2', 'bg'],
    ['.ade .maestro-command-label', 'surface'],
    ['.ade .maestro-command-kicker', 'bg'],
    ['.ade .maestro-command-header p', 'bg'],
    ['.ade .maestro-command-hint', 'bg'],
    ['.ade .maestro-chat label', 'surface'],
    ['.ade summary', 'surface'],
    ['.ade .message-composer-heading label', 'surface'],
    ['.ade .focused-task h3', 'bg'],
    ['.ade .focused-task > div:first-child strong', 'bg'],
    ['.ade .focused-task > div:first-child', 'bg'],
    ['.ade .focused-task > p', 'bg']
  ] as const)('%s usa cor da ADE com 4,5:1 sobre %s', (selector, bg) => {
    const color = colorIn(ade, selector)
    expect(color, selector).toBeDefined()
    expect(contrastRatio(color!, palette[bg])).toBeGreaterThanOrEqual(4.5)
  })
})
