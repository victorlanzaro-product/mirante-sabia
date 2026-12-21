import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const rendererRoot = join(process.cwd(), 'src/renderer/src')

function files(directory: string, extension: RegExp): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? files(path, extension) : extension.test(entry.name) ? [path] : []
  })
}

const nameOf = (path: string) => relative(rendererRoot, path).split(sep).join('/')
const normalized = (text: string) => text.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/\s*:\s*reduce/g, ': reduce').trim()

/** Toda declaração de todas as folhas, com o seletor e o @media em volta. */
const declarations = files(rendererRoot, /\.css$/).sort().flatMap((path) => {
  const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const stack: string[] = []
  const found: Array<{ sheet: string; media: string; selector: string; text: string }> = []
  let buffer = ''
  const flush = () => {
    const text = buffer.trim()
    if (text && stack.length) found.push({ sheet: nameOf(path), media: stack.slice(0, -1).join(' '), selector: stack.at(-1)!, text })
    buffer = ''
  }
  for (const char of css) {
    if (char === '{') { stack.push(normalized(buffer)); buffer = '' }
    else if (char === '}') { flush(); stack.pop() }
    else if (char === ';') { if (stack.length) flush(); else buffer = '' }
    else buffer += char
  }
  return found
})

const REDUCED = '@media (prefers-reduced-motion: reduce)'
/** Lista fechada: só movimento reduzido pode usar !important, porque precisa vencer a animação de qualquer componente. */
const importantAllowed = [
  `ade.css | ${REDUCED} | .app-shell *, .app-shell *::before, .app-shell *::after`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-pod .cz-workstation-actor, .cz-pod-bubble`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-clouds, .cz-sun-glow, .cz-petal, .cz-coffee-steam, .cz-waves, .cz-glint, .cz-bondinho, .cz-drizzle, .cz-city-light, .cz-farol-light`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-zone.is-sortie .cz-mirante-bird`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-zone.is-sortie .cz-mirante-pod .cz-mirante-perched`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-zone.is-sortie .cz-mirante-flier`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-zone.is-sortie .cz-mirante-shadow`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-bird.is-delegate-flight`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-bird.is-delegate-flight .cz-mirante-perched`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-bird.is-delegate-flight .cz-mirante-flier`,
  `cerrado/office-floor.css | ${REDUCED} | .cz-mirante-zone.is-delegating .cz-mirante-shadow`,
  `office.css | ${REDUCED} | *, *::before, *::after`,
  `settings.css |  | :root[data-reduced-motion='true'] *, :root[data-reduced-motion='true'] *::before, :root[data-reduced-motion='true'] *::after`
]

describe('higiene das folhas de estilo', () => {
  it('só movimento reduzido usa !important, e só nos seletores da lista', () => {
    const used = declarations.filter((d) => /!\s*important/i.test(d.text)).map((d) => `${d.sheet} | ${d.media} | ${d.selector}`)
    expect([...new Set(used)].sort()).toEqual([...importantAllowed].sort())
    for (const d of declarations.filter((d) => /!\s*important/i.test(d.text))) expect(d.text).toMatch(/^(animation|transition|scroll-behavior)/)
  })

  it('o botão neutro não tem classe: "secondary" saiu das folhas e das telas', () => {
    expect(declarations.filter((d) => /\.secondary(?![\w-])/.test(d.selector)).map((d) => `${d.sheet} ${d.selector}`)).toEqual([])
    const markup = files(rendererRoot, /\.tsx?$/).filter((path) => /className[=:]\s*\{?['"`]([^'"`]* )?secondary[ '"`]/.test(readFileSync(path, 'utf8'))).map(nameOf)
    expect(markup).toEqual([])
  })

  // Só rótulo em pixel art do Escritório poderia entrar aqui, por seletor. Hoje nenhum precisa.
  const uppercaseAllowed: string[] = []
  it('nenhum rótulo é forçado em caixa alta nem espaçado acima de .02em', () => {
    const forced = declarations.filter((d) => /^text-transform\s*:\s*uppercase/i.test(d.text)).map((d) => `${d.sheet} | ${d.selector}`)
    expect(forced).toEqual(uppercaseAllowed)
    const spaced = declarations.filter((d) => parseFloat(d.text.match(/^letter-spacing\s*:\s*([\d.]+)em/)?.[1] ?? '0') > 0.02).map((d) => `${d.sheet} | ${d.selector}`)
    expect(spaced).toEqual([])
  })

  it('mantém os estados comuns de botão com o peso do elemento', () => {
    // Dentro de :where() a regra vale zero e perde para o fundo base de `button`, e o botão deixa de reagir.
    const sources = files(rendererRoot, /\.css$/).map((path) => readFileSync(path, 'utf8')).join('\n')
    expect(sources).not.toMatch(/:where\([^)]*\bbutton\b[^)]*:(hover|active|disabled|focus-visible)/)
    for (const state of ['button:hover {', 'button:active:not(:disabled) {', 'button:disabled {']) {
      expect(sources.split('\n').filter((line) => line.startsWith(state)), state).not.toEqual([])
    }
  })
})
