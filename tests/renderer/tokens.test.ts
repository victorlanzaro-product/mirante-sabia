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

  it('os tokens --ade-* apontam para os semânticos Cerrado, sem copiar o valor de um tema', () => {
    expect(paletteCssVariables).toEqual({
      '--ade-bg': 'var(--color-bg)', '--ade-surface': 'var(--color-surface)', '--ade-surface-raised': 'var(--color-surface-raised)', '--ade-line': 'var(--color-border)',
      '--ade-text': 'var(--color-text)', '--ade-text-muted': 'var(--color-text-muted)', '--ade-focus': 'var(--color-focus-ring)', '--ade-primary': 'var(--color-action-primary)',
      '--ade-on-primary': 'var(--color-on-action-primary)', '--ade-demo': 'var(--color-text-muted)', '--ade-state-working': 'var(--color-state-running)',
      '--ade-state-needs-you': 'var(--color-state-needs-you)', '--ade-state-blocked': 'var(--color-state-blocked)', '--ade-state-idle': 'var(--color-state-idle)'
    })
    for (const value of Object.values(paletteCssVariables)) expect(tokenCssVariables).toHaveProperty([value.slice(4, -1)])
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
