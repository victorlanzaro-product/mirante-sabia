import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TaskReviewDialog } from '../../src/renderer/src/TaskReviewDialog'
import { contrastRatio } from '../../src/renderer/src/palette'
import type { TaskReview } from '../../src/renderer/src/task-review-model'

// A Revisão usa --ade-* (postas no style do diálogo) e --color-* (das folhas). As duas precisam seguir o mesmo tema.
const read = (name: string) => readFileSync(`src/renderer/src/${name}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const variables = (text: string) => Object.fromEntries([...text.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;"]+)/g)].map(([, name, value]) => [name, value.trim()]))
const rootBlocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((match) => match[1].trim() === selector).map((match) => match[2]).join('')

const review: TaskReview = {
  taskId: 't', taskTitle: 'Tarefa fictícia', taskStatus: 'in_review', workspaceMode: 'Pasta separada', newerAttempt: false, quick: false, noTest: false,
  verifications: [], verificationNotRun: false, state: { kind: 'running' }
} as unknown as TaskReview
const html = renderToStaticMarkup(createElement(TaskReviewDialog, { review, onClose: () => {} }))
const inline = variables(html.match(/class="task-review-backdrop" style="([^"]*)"/)![1])

const base = { ...variables(read('tokens.css')), ...variables(rootBlocks(read('natural-theme.css'), ':root')) }
const themes = Object.fromEntries(['cerrado-night', 'cerrado-morning', 'high-contrast'].map((theme) =>
  [theme, { ...base, ...variables(rootBlocks(read('settings.css'), `:root[data-theme='${theme}']`)), ...inline }])) as Record<string, Record<string, string>>

function resolve(theme: string, value: string): string {
  const name = value.match(/^var\((--[a-z0-9-]+)(?:,.*)?\)$/)?.[1]
  if (!name) return value
  if (!(name in themes[theme])) throw new Error(`${name} não existe em ${theme}`)
  return resolve(theme, themes[theme][name])
}

const rules = ['natural-theme.css', 'ade.css', 'cerrado/cerrado.css', 'task-review-comments.css'].flatMap((sheet) =>
  [...read(sheet).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    color: body.match(/(?:^|[;\s])color:\s*([^;]+)/)?.[1].trim(),
    background: body.match(/(?:^|[;\s])background(?:-color)?:\s*(var\([^;]+\))/)?.[1].trim()
  })))
const surface = rules.find((rule) => rule.selector === '.task-review')!.background!
const diff = rules.find((rule) => rule.selector === '.task-review-diff')!.background!

/** Regras de texto que valem dentro do diálogo: as da Revisão e as globais de título, parágrafo e botão. */
const texts = rules.filter((rule) => rule.color?.startsWith('var(')
  && (/\.task-review|\.cz-current-diff/.test(rule.selector) || ['h1, h2, h3, h4', 'p', 'button', 'button.is-primary', 'button.is-quiet'].includes(rule.selector)))
  .map((rule) => ({ ...rule, ground: rule.background ?? (/-diff\b/.test(rule.selector) ? diff : surface) }))

describe('a Revisão é legível em todos os temas', () => {
  it('confere título, parágrafo, botões, avisos e diff', () => {
    const selectors = texts.map((rule) => rule.selector)
    for (const selector of ['h1, h2, h3, h4', 'p', 'button', 'button.is-quiet', '.task-review', '.task-review h2', '.task-review-warning', '.task-review-diff', '.task-review-diff .diff-added', '.task-review-diff .diff-removed', '.task-review-diff .diff-meta'])
      expect(selectors).toContain(selector)
  })

  it.each(Object.keys(themes))('%s: todo texto tem pelo menos 4,5:1 sobre o fundo em que aparece', (theme) => {
    const weak = texts.map((rule) => ({ rule, ratio: contrastRatio(resolve(theme, rule.color!), resolve(theme, rule.ground)) }))
      .filter(({ ratio }) => ratio < 4.5).map(({ rule, ratio }) => `${rule.selector}: ${ratio.toFixed(2)}`)
    expect(weak).toEqual([])
  })

  it.each(Object.keys(themes))('%s: a linha do diff continua legível quando selecionada', (theme) => {
    const share = Number(read('task-review-comments.css').match(/\.is-selected\s*\{[^}]*color-mix\(in srgb, var\(--color-text\) (\d+)%/)![1]) / 100
    const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
    const [text, ground] = [channels(resolve(theme, 'var(--color-text)')), channels(resolve(theme, diff))]
    const selected = '#' + text.map((value, index) => Math.round(value * share + ground[index] * (1 - share)).toString(16).padStart(2, '0')).join('')
    for (const rule of texts.filter((item) => /\.task-review-diff/.test(item.selector)))
      expect(contrastRatio(resolve(theme, rule.color!), selected), rule.selector).toBeGreaterThanOrEqual(4.5)
  })

  it.each(Object.keys(themes))('%s: o anel de foco tem pelo menos 3:1 sobre o diálogo e o diff', (theme) => {
    for (const ground of [surface, diff]) for (const ring of ['var(--ade-focus)', 'var(--color-focus)'])
      expect(contrastRatio(resolve(theme, ring), resolve(theme, ground)), ring).toBeGreaterThanOrEqual(3)
  })
})
