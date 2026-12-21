import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const rendererRoot = join(process.cwd(), 'src/renderer/src')

function cssFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? cssFiles(path) : entry.name.endsWith('.css') ? [path] : []
  })
}

function importantBudget(): Record<string, number> {
  return Object.fromEntries(cssFiles(rendererRoot).sort().map((path) => {
    const source = readFileSync(path, 'utf8')
    const count = source.match(/!important\b/g)?.length ?? 0
    return [relative(rendererRoot, path).split(sep).join('/'), count]
  }))
}

describe('higiene das folhas de estilo', () => {
  it('não depende de !important em natural-theme.css', () => {
    expect(importantBudget()).toEqual({
      'ade.css': 23,
      'cerrado/cerrado.css': 11,
      'cerrado/office-cta.css': 0,
      'cerrado/office-floor.css': 10,
      'controls.css': 9,
      'kanban.css': 0,
      'natural-theme.css': 0,
      'office.css': 9,
      'settings.css': 3,
      'styles.css': 6,
      'task-review-comments.css': 0,
      'tokens.css': 0,
      'ui/ui.css': 1,
    })
  })

  it('mantém os estados comuns de botão com o peso do elemento', () => {
    // Dentro de :where() a regra vale zero e perde para o fundo base de `button`, e o botão deixa de reagir.
    const sources = cssFiles(rendererRoot).map((path) => readFileSync(path, 'utf8')).join('\n')
    expect(sources).not.toMatch(/:where\([^)]*\bbutton\b[^)]*:(hover|active|disabled|focus-visible)/)
    for (const state of ['button:hover {', 'button:active:not(:disabled) {', 'button:disabled {']) {
      expect(sources.split('\n').filter((line) => line.startsWith(state)), state).not.toEqual([])
    }
  })
})
