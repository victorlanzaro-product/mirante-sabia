import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paletteCssVariables, tokenCssVariables } from '../../src/renderer/src/palette'

// 5a · Tokens: tokens.css é o espelho de palette.ts. Ler o CSS como texto aqui é o próprio contrato do arquivo.
const tokensCss = readFileSync('src/renderer/src/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const mainTsx = readFileSync('src/renderer/src/main.tsx', 'utf8')

const declarations = (css: string) =>
  Object.fromEntries([...css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))

describe('tokens.css espelha palette.ts', () => {
  it('declara só :root, sem regra visual', () => {
    const selectors = [...tokensCss.matchAll(/([^{}]+)\{/g)].map(([, selector]) => selector.trim())
    expect(selectors).toEqual([':root'])
  })

  it('tem exatamente os mesmos nomes e valores', () => {
    expect(declarations(tokensCss)).toEqual(tokenCssVariables)
  })

  it('cobre os semânticos pedidos pelo plano', () => {
    const names = Object.keys(tokenCssVariables)
    for (const name of ['bg', 'surface', 'surface-raised', 'border', 'border-strong', 'text', 'text-muted', 'focus', 'focus-ring', 'positive', 'code-bg', 'action-primary', 'on-action-primary', 'action-text'])
      expect(names).toContain(`--color-${name}`)
    for (const state of ['running', 'review', 'needs-you', 'blocked', 'idle'])
      for (const suffix of ['', '-bg', '-border']) expect(names).toContain(`--color-state-${state}${suffix}`)
    for (const name of ['--font-ui', '--font-mono', '--font-pixel', '--text-xs', '--text-sm', '--text-md', '--text-lg', '--radius-sm', '--radius-md', '--radius-lg'])
      expect(names).toContain(name)
  })

  it('os tokens --ade-* derivam dos semânticos Cerrado (elevado único #24304a)', () => {
    expect(paletteCssVariables['--ade-surface-raised']).toBe(tokenCssVariables['--color-surface-raised'])
    expect(paletteCssVariables).toEqual({
      '--ade-bg': '#10182b', '--ade-surface': '#141d31', '--ade-surface-raised': '#24304a', '--ade-line': '#2d3a55',
      '--ade-text': '#f5f7fc', '--ade-text-muted': '#b4c2d9', '--ade-focus': '#f5f7fc', '--ade-primary': '#1f7a4d',
      '--ade-on-primary': '#ffffff', '--ade-demo': '#b4c2d9', '--ade-state-working': '#8ec5ff',
      '--ade-state-needs-you': '#ffc65c', '--ade-state-blocked': '#ff9db4', '--ade-state-idle': '#b4c2d9'
    })
  })
})

describe('main.tsx carrega tokens e fontes locais', () => {
  const cssImports = [...mainTsx.matchAll(/^import '([^']+\.css)'/gm)].map(([, path]) => path)

  it('importa tokens.css antes de qualquer outra folha', () => {
    expect(cssImports[0]).toBe('./tokens.css')
  })

  it('importa IBM Plex Sans e Mono (400, 500, 600) e Press Start 2P do pacote, uma vez cada', () => {
    const fonts = cssImports.filter((path) => path.startsWith('@fontsource/'))
    expect(fonts).toEqual([
      '@fontsource/ibm-plex-sans/400.css', '@fontsource/ibm-plex-sans/500.css', '@fontsource/ibm-plex-sans/600.css',
      '@fontsource/ibm-plex-mono/400.css', '@fontsource/ibm-plex-mono/500.css', '@fontsource/ibm-plex-mono/600.css',
      '@fontsource/press-start-2p/400.css'
    ])
    expect(mainTsx).not.toMatch(/https?:\/\//)
  })
})
