import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../../src/renderer/src/palette'

// No tema claro a barra do Escritório clareia e a sala continua noturna. Todo texto precisa de 4,5:1 sobre o próprio fundo.
const read = (name: string) => readFileSync(`src/renderer/src/${name}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rulesOf = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
  selectors: selector.split(',').map((part) => part.trim().replace(/\s+/g, ' ')),
  body: Object.fromEntries([...body.matchAll(/([-\w]+)\s*:\s*([^;]+)/g)].map(([, name, value]) => [name, value.trim()]))
}))
const LIGHT = ":root[data-theme='cerrado-morning']"
const settings = rulesOf(read('settings.css'))
const themeTokens = (selector: string) => Object.assign({}, ...settings.filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body)) as Record<string, string>
const tokens = { ...rulesOf(read('tokens.css'))[0].body, ...themeTokens(LIGHT) }
const office = rulesOf(read('cerrado/office-floor.css'))

/** Valor final no tema claro: seletores do menos ao mais específico, e a regra do tema vence a regra comum. */
function light(property: string, ...selectors: string[]): string | undefined {
  const declared = (selector: string) => office.filter((rule) => rule.selectors.includes(selector) && property in rule.body).at(-1)?.body[property]
  return [...selectors, ...selectors.map((selector) => `${LIGHT} ${selector}`)].map(declared).filter((value) => value !== undefined).at(-1)
}
function resolve(value: string | undefined): string {
  const name = value?.match(/^var\((--[\w-]+)\)$/)?.[1]
  if (name) return resolve(tokens[name])
  if (!/^#[0-9a-f]{6}$/i.test(value ?? '')) throw new Error(`cor não medida: ${value}`)
  return value!
}

const bar = () => light('background', '.cz-office-hud')
const filter = '.cz.cz button.cz-office-filter'
const texts: Array<[string, () => string | undefined, () => string | undefined]> = [
  ['contador', () => light('color', '.cz-office-stat'), bar],
  ['número do contador', () => light('color', '.cz-office-stat strong'), bar],
  ['esperando você', () => light('color', '.cz-office-stat', '.cz-office-stat.is-attention'), bar],
  ['número de esperando você', () => light('color', '.cz-office-stat strong', '.cz-office-stat.is-attention strong'), bar],
  ['filtro', () => light('color', filter), bar],
  ['filtro com o mouse', () => light('color', filter, `${filter}:hover`), bar],
  ['filtro ativo', () => light('color', filter, `${filter}.is-active`), () => light('background', filter, `${filter}.is-active`)],
  ['Vista', () => light('color', '.cz-office-city'), bar],
  ['cidade', () => light('color', '.cz.cz .cz-office-city select'), () => light('background', '.cz.cz .cz-office-city select')],
  ...['running', 'review', 'needs-you', 'blocked', 'idle'].map((state): [string, () => string | undefined, () => string] =>
    [`balão ${state}`, () => light('color', '.cz-pod-bubble'), () => `var(--color-state-${state})`]),
  ['Lugar livre', () => light('color', '.cz-pod-empty small'), () => light('background', '.cz-pod-empty small')],
  ['+ Criar agente', () => light('color', '.cz-pod-empty .cz-pod-empty-create'), () => light('background', '.cz-pod-empty small')]
]

describe('Escritório no tema claro', () => {
  it.each(texts)('%s tem pelo menos 4,5:1', (_name, color, ground) => {
    expect(contrastRatio(resolve(color()), resolve(ground()))).toBeGreaterThanOrEqual(4.5)
  })

  it('nada na barra pinta um fundo próprio atrás dos contadores, dos filtros ou da Vista', () => {
    for (const selector of ['.cz-office-stat', '.cz-office-stat.is-attention', '.cz-office-filters', '.cz-office-city'])
      expect(light('background', selector), selector).toBeUndefined()
  })

  it('o balão pinta o fundo com o tom do estado', () => {
    expect(light('background', '.cz-pod-bubble')).toBe('var(--cz-tone)')
  })

  it('no lugar livre só o desenho fica apagado, nunca o texto', () => {
    expect(light('opacity', '.cz-pod-empty')).toBe('1')
    expect(light('opacity', '.cz-pod-empty small') ?? '1').toBe('1')
    expect(Number(light('opacity', '.cz-workstation', '.cz-pod-empty .cz-workstation'))).toBeLessThan(1)
  })
})
