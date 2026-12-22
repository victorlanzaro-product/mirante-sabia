import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paletteCssVariables, semanticColors, tokenCssVariables, usedPairs, type SemanticColorToken } from '../../src/renderer/src/palette'

// 5b · Tudo escuro. Contratos semânticos sobre as folhas, sem depender do texto exato de seletores nem de !important:
// o que importa é que nenhuma cor fuja dos tokens, que todo token usado exista e que cada cor de texto seja um par medido.
const dir = 'src/renderer/src'
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const chromeSheets = ['styles.css', 'controls.css', 'office.css', 'natural-theme.css', 'ade.css', 'ui/ui.css']
const sheets = Object.fromEntries(chromeSheets.map((name) => [name, stripComments(readFileSync(`${dir}/${name}`, 'utf8'))]))
// 5c: os primitivos moram em ui/; entram na varredura de tokens junto com as folhas da raiz.
const sources = ['', 'ui/'].flatMap((sub) => readdirSync(`${dir}/${sub}`).filter((name) => /\.(css|tsx?)$/.test(name)).map((name) => `${sub}${name}`))
  .map((name) => [name, readFileSync(`${dir}/${name}`, 'utf8')] as const)

interface Declaration { sheet: string, selector: string, property: string, value: string }
const declarations: Declaration[] = Object.entries(sheets).flatMap(([sheet, css]) =>
  [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
    body.split(';').map((line) => line.match(/^\s*([-a-z]+)\s*:\s*([\s\S]+?)\s*$/)).filter((match) => match !== null)
      .map((match) => ({ sheet, selector: selector.trim(), property: match[1], value: match[2].replace(/\s*!important$/, '') }))))

const rootAliases = (sheet: string) => Object.fromEntries(declarations
  .filter((d) => d.sheet === sheet && d.selector === ':root' && d.property.startsWith('--'))
  .map((d) => [d.property, d.value]))
const aliases: Record<string, string> = { ...rootAliases('natural-theme.css'), ...rootAliases('office.css') }

const kebab = (token: string) => token.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())
const semanticByVariable = Object.fromEntries(Object.keys(semanticColors).map((key) => [`--color-${kebab(key)}`, key as SemanticColorToken]))
// --ade-* guardam valores, não nomes: #f5f7fc é tanto texto quanto foco. Preferimos o estado/texto ao foco.
const semanticByValue = (value: string) => (Object.keys(semanticColors) as SemanticColorToken[])
  .filter((key) => semanticColors[key] === value).sort((a, b) => Number(a === 'focus') - Number(b === 'focus'))[0]

/** Segue var(--natural-*), var(--work-teal), var(--ade-*) até o token semântico Cerrado. */
function resolveColor(value: string): SemanticColorToken | 'keyword' | undefined {
  if (/^(inherit|transparent|currentcolor|none)$/i.test(value)) return 'keyword'
  const name = value.match(/^var\((--[a-z0-9-]+)\)$/)?.[1]
  if (!name) return undefined
  if (name in semanticByVariable) return semanticByVariable[name]
  if (name in aliases) return resolveColor(aliases[name])
  if (name in paletteCssVariables) return semanticByValue(paletteCssVariables[name])
  return undefined
}

describe('5b · nenhuma folha do chrome pinta superfície clara', () => {
  it('as folhas não têm cor literal: só tokens (sombras em preto translúcido são a única exceção)', () => {
    const literals = declarations.flatMap((d) => [...d.value.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(white|black)\b/gi)]
      .map(([literal]) => literal).filter((literal) => !/^rgba\(0, 0, 0, [0-9.]+\)$/.test(literal))
      .map((literal) => `${d.sheet} ${d.selector} { ${d.property}: ${literal} }`))
    expect(literals).toEqual([])
  })

  it('os aliases --natural-* e os de office.css apontam para tokens Cerrado, e as superfícies para fundos escuros', () => {
    for (const [name, value] of Object.entries(aliases).filter(([name]) => !name.startsWith('--ui-elev') && name !== '--natural-shadow'))
      expect(value, name).toMatch(/^var\(--(color|font)-[a-z-]+\)$/)
    const darkGrounds = ['bg', 'surface', 'surfaceRaised']
    for (const name of ['--natural-paper', '--natural-paper-deep', '--natural-surface', '--natural-surface-muted', '--ui-glass', '--paper'])
      expect(darkGrounds, name).toContain(resolveColor(aliases[name]))
  })

  it('todo fundo declarado cai num fundo escuro, num estado ou na ação primária', () => {
    const allowed = new Set<string>(['bg', 'surface', 'surfaceRaised', 'border', 'textMuted', 'actionPrimary', 'actionText',
      'stateRunning', 'stateNeedsYou', 'stateBlocked', 'stateRunningBg', 'stateNeedsYouBg', 'stateBlockedBg', 'keyword', 'codeBg'])
    const offenders = declarations.filter((d) => /^background(-color)?$/.test(d.property) && /^var\(/.test(d.value))
      .filter((d) => !allowed.has(resolveColor(d.value) ?? 'desconhecido'))
      .map((d) => `${d.sheet} ${d.selector} { ${d.property}: ${d.value} }`)
    expect(offenders).toEqual([])
  })
})

describe('5b · todo token usado existe', () => {
  it('cada var(--color-*) usado em CSS ou TSX está declarado em tokens.css', () => {
    const missing = sources.flatMap(([name, text]) => [...text.matchAll(/var\((--color-[a-z0-9-]+)/g)]
      .map(([, variable]) => variable).filter((variable) => !(variable in tokenCssVariables)).map((variable) => `${name}: ${variable}`))
    expect(missing).toEqual([])
  })

  it('cada var(--natural-*) e var(--ade-*) usado tem declaração (alias ou palette.ts)', () => {
    const missing = sources.flatMap(([name, text]) => [...text.matchAll(/var\((--(?:natural|ade)-[a-z0-9-]+)/g)]
      .map(([, variable]) => variable).filter((variable) => !(variable in aliases) && !(variable in paletteCssVariables))
      .map((variable) => `${name}: ${variable}`))
    expect(missing).toEqual([])
  })
})

describe('5b · contraste por pares usados', () => {
  it('toda cor de texto das folhas resolve para um token cujo par de texto está em usedPairs nos três fundos', () => {
    const measured = new Set(usedPairs.filter((pair) => pair.kind === 'text').map((pair) => pair.fg))
    const offenders = declarations.filter((d) => d.property === 'color')
      .map((d) => ({ d, token: resolveColor(d.value) }))
      .filter(({ token }) => token !== 'keyword' && (token === undefined || !measured.has(token) && token !== 'onActionPrimary'))
      .map(({ d }) => `${d.sheet} ${d.selector} { color: ${d.value} }`)
    expect(offenders).toEqual([])
  })

  it('texto branco do botão só aparece sobre a ação primária', () => {
    const offenders = declarations.filter((d) => d.property === 'color' && resolveColor(d.value) === 'onActionPrimary')
      .filter((d) => !declarations.some((other) => other.sheet === d.sheet && other.selector === d.selector
        && /^background/.test(other.property) && resolveColor(other.value) === 'actionPrimary'))
      .map((d) => `${d.sheet} ${d.selector}`)
    expect(offenders).toEqual([])
  })
})

describe('5b · foco acessível consistente', () => {
  it('todo contorno de :focus/:focus-visible usa o anel de foco (--color-focus ou --ade-focus)', () => {
    const outlines = declarations.filter((d) => /:focus/.test(d.selector) && /^outline(-color)?$/.test(d.property))
    expect(outlines.length).toBeGreaterThan(5)
    const offenders = outlines.filter((d) => !/var\(--(color|ade)-focus\)/.test(d.value)).map((d) => `${d.sheet} ${d.selector} { ${d.property}: ${d.value} }`)
    expect(offenders).toEqual([])
  })
})

describe('5b · tipografia do chrome', () => {
  it('nenhum texto do chrome fica abaixo de 12px', () => {
    const offenders = declarations.filter((d) => d.property === 'font-size' || d.property === 'font')
      .filter((d) => [...d.value.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)px/g)].some(([, size], index) => index === 0 && Number(size) < 12))
      .map((d) => `${d.sheet} ${d.selector} { ${d.property}: ${d.value} }`)
    expect(offenders).toEqual([])
  })

  it('a fonte pixel fica só na cena: o chrome não usa Press Start 2P nem --font-pixel', () => {
    for (const [name, css] of Object.entries(sheets)) expect(css, name).not.toMatch(/Press Start 2P|--font-pixel/)
  })
})

describe('5c · forma do chrome', () => {
  it('todo canto do chrome vem da escala 6/8/10 (--radius-sm/md/lg); fora dela, só círculo ou detalhe de até 4px', () => {
    const offenders = declarations.filter((d) => d.property === 'border-radius')
      .filter((d) => !d.value.split(/\s+/).every((part) => /^var\(--radius-(sm|md|lg)\)$|^50%$|^0$/.test(part) || (/^\d+px$/.test(part) && parseInt(part) <= 4)))
      .map((d) => `${d.sheet} ${d.selector} { border-radius: ${d.value} }`)
    expect(offenders).toEqual([])
  })

  it('o cabeçalho deixou de ser cartão: sem cantos e no fundo da página', () => {
    const header = declarations.filter((d) => d.sheet === 'natural-theme.css' && d.selector === '.app-shell-header')
    expect(header.find((d) => d.property === 'border-radius')?.value).toBe('0')
    expect(resolveColor(header.find((d) => d.property === 'background')?.value ?? '')).toBe('bg')
  })
})
