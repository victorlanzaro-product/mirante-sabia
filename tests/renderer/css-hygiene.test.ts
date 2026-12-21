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
      'controls.css': 10,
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
})
