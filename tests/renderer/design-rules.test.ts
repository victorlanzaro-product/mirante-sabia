import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/src/App'
import { TaskReviewDialog } from '../../src/renderer/src/TaskReviewDialog'
import { createIpeEvents } from '../../src/renderer/src/demo-ipe'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { useAppStore } from '../../src/renderer/src/store'
import { taskReview } from '../../src/renderer/src/task-review-model'
import { motionFor } from '../../src/renderer/src/agent-motion'
import type { UiState } from '../../src/renderer/src/ui'
import { forbiddenWordsIn, visibleText } from './support/visible-text'

// O App lê o store com useSyncExternalStore; no servidor isso devolve o estado inicial (vazio).
// Aqui o hook lê o estado atual, para a demo hidratada aparecer na marcação.
vi.mock('../../src/renderer/src/store', async (importActual) => {
  const actual = await importActual<typeof import('../../src/renderer/src/store')>()
  const store = actual.useAppStore
  return { ...actual, useAppStore: Object.assign((selector?: (state: unknown) => unknown) => selector ? selector(store.getState()) : store.getState(), store) }
})

const DEMOS = { ipe: createIpeEvents, '12': () => createDemoOfficeEvents(12) } as const
const VIEWS = ['ade', 'office', 'activity', 'settings'] as const

function render(demo: keyof typeof DEMOS, view: string) {
  useAppStore.getState().hydrate(DEMOS[demo]())
  vi.stubGlobal('window', { location: { search: `?demo=${demo}`, hash: `#/${view}` } })
  try { return renderToStaticMarkup(createElement(App)) } finally { vi.unstubAllGlobals() }
}

function reviewDialog(demo: keyof typeof DEMOS) {
  const state = useAppStore.getState()
  state.hydrate(DEMOS[demo]())
  const { project, tasks, executions, evidence, agents } = useAppStore.getState()
  const task = Object.values(tasks).find((item) => taskReview({ projectId: project?.id ?? '', task: item, executions: Object.values(executions), evidence: Object.values(evidence), agents: Object.values(agents) }))
  if (!task) return undefined
  const review = taskReview({ projectId: project?.id ?? '', task, executions: Object.values(executions), evidence: Object.values(evidence), agents: Object.values(agents) })!
  return renderToStaticMarkup(createElement(TaskReviewDialog, { review, onClose: () => {}, decision: { onDecide: () => {} } as never }))
}

const screens = (Object.keys(DEMOS) as Array<keyof typeof DEMOS>).flatMap((demo) => [
  ...VIEWS.map((view) => ({ id: `${demo}/${view}`, html: render(demo, view), dialog: false })),
  ...[reviewDialog(demo)].filter((html): html is string => Boolean(html)).map((html) => ({ id: `${demo}/revisão`, html, dialog: true }))
])

const rendererRoot = join(process.cwd(), 'src/renderer/src')
const sheetPaths = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  return entry.isDirectory() ? sheetPaths(path) : entry.name.endsWith('.css') ? [path] : []
})
const sheets = Object.fromEntries(sheetPaths(rendererRoot).sort().map((path) => [relative(rendererRoot, path).split(sep).join('/'), readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]))

/** Cada declaração com folha, seletor e o @ em volta. */
const declarations = Object.entries(sheets).flatMap(([sheet, text]) => {
  const found: Array<{ sheet: string; at: string; selector: string; text: string }> = []
  const stack: string[] = []
  let buffer = ''
  const flush = () => { const value = buffer.trim(); if (value && stack.length) found.push({ sheet, at: stack.slice(0, -1).join(' '), selector: stack.at(-1)!, text: value }); buffer = '' }
  for (const char of text) {
    if (char === '{') { stack.push(buffer.trim().replace(/\s+/g, ' ')); buffer = '' }
    else if (char === '}') { flush(); stack.pop() }
    else if (char === ';') { if (stack.length) flush(); else buffer = '' }
    else buffer += char
  }
  return found
})
const key = (d: { sheet: string; selector: string }) => `${d.sheet} | ${d.selector}`
const unique = (items: string[]) => [...new Set(items)].sort()

/*
 * Pendências conhecidas da conferência da Tarefa 14. Lista fechada nos dois sentidos: entrada nova quebra o teste,
 * e entrada corrigida também (tire-a daqui). Cada grupo depende de decisão de design, registrada no relatório da T14.
 */
/** Cores fixas da sala noturna do Escritório e de alguns detalhes; viram tokens quando a paleta do Escritório for definida. */
const literalColorPending = [
  "cerrado/cerrado.css | .cz .cz-composer .cz-quick[aria-pressed=\"true\"]",
  "cerrado/cerrado.css | .cz-prepare-error",
  "cerrado/cerrado.css | .cz-scene",
  "cerrado/cerrado.css | .cz-shadow",
  "cerrado/cerrado.css | .cz-welcome-tools .is-error .cz-welcome-mark",
  "cerrado/office-floor.css | .cz-mirante-shadow",
  "cerrado/office-floor.css | .cz-office-canvas",
  "cerrado/office-floor.css | .cz-office-city",
  "cerrado/office-floor.css | .cz-office-hud",
  "cerrado/office-floor.css | .cz-office-stat",
  "cerrado/office-floor.css | .cz-office-stat + .cz-office-stat::before",
  "cerrado/office-floor.css | .cz-office-stat strong",
  "cerrado/office-floor.css | .cz-office-stat.is-attention, .cz-office-stat.is-attention strong",
  "cerrado/office-floor.css | .cz.cz .cz-office-city select",
  "cerrado/office-floor.css | .cz.cz button.cz-mirante-pod.is-selected",
  "cerrado/office-floor.css | .cz.cz button.cz-mirante-pod:hover",
  "cerrado/office-floor.css | .cz.cz button.cz-office-filter",
  "cerrado/office-floor.css | .cz.cz button.cz-office-filter.is-active",
  "cerrado/office-floor.css | .cz.cz button.cz-office-filter:hover",
  "cerrado/office-floor.css | .cz.cz button.cz-pod.is-selected",
  "cerrado/office-floor.css | .cz.cz button.cz-pod:hover",
  "cerrado/office-floor.css | :root[data-theme='cerrado-morning'] .cz-office-stat, :root[data-theme='cerrado-morning'] .cz-office-filters, :root[data-theme='cerrado-morning'] .cz-office-city",
  "settings.css | .settings-swatch-dot",
  "settings.css | .settings-theme-swatches i",
  "settings.css | :root[data-theme='cerrado-morning'] .cz-project-badge"
]

/** Âmbar onde a regra é "esperando você": pedido, mesa, contagem, aba ou grupo que esperam a pessoa. */
const amberForNeedsYou = [
  "cerrado/cerrado.css | .cz-agent-group[data-group=\"needs_you\"] .cz-agent strong",
  "cerrado/cerrado.css | .cz-board [data-stage=\"needsYou\"] b",
  "cerrado/cerrado.css | .cz-current",
  "cerrado/cerrado.css | .cz-project-badge",
  "cerrado/cerrado.css | .cz.cz .cz-terminal-session-tabs [role=\"tab\"][data-session-waiting=\"true\"]",
  "cerrado/cerrado.css | .cz.cz button.cz-bell",
  "cerrado/office-floor.css | .cz-room-attention",
  "cerrado/office-floor.css | :root[data-theme='cerrado-morning'] .cz-office-stat.is-attention",
  "kanban.css | .kanban-column.tone-needs-you .kanban-column-dot",
  "kanban.css | .kanban-summary strong.is-attention",
  "natural-theme.css | .mirante-command-center.has-decision .mirante-command-next",
  "natural-theme.css | .office-hit-target.selected.is-mirante",
  "natural-theme.css | .office-hud .is-turn strong",
  "natural-theme.css | .office-legend i.gate",
  "natural-theme.css | .office-state-dot.awaiting_human",
  "natural-theme.css | .office-task-target.is-gate:hover, .office-task-target.is-gate:focus-visible, .office-task-target.is-gate.selected",
  "natural-theme.css | .operations-lane.gate > header",
  "natural-theme.css | .squad-now-state.awaiting_human",
  "office.css | .mirante-command-center.has-decision .mirante-command-next",
  "office.css | .office-legend i.gate",
  "office.css | .office-state-dot.awaiting_human",
  "office.css | .office-task-target:hover,.office-task-target:focus-visible,.office-task-target.selected",
  "styles.css | .operations-lane > header b",
  "styles.css | .operations-lane.gate > header",
  "ui/ui.css | .ui-state--needs-you"
]
/** Âmbar usado como "aviso", "erro" ou enfeite: pendente, precisa de outra cor (decisão de design). */
const amberPending = [
  "cerrado/cerrado.css | .clone-project-help, .clone-project-error, .clone-project-notice",
  "cerrado/cerrado.css | .cz-session-error",
  "cerrado/cerrado.css | .cz-session-warning",
  "cerrado/cerrado.css | .cz-turn h3 small",
  "cerrado/cerrado.css | .cz-welcome-tools .is-todo .cz-welcome-mark",
  "cerrado/office-cta.css | .cz.cz .cz-mirante-zone button.cz-mirante-cta:hover::before",
  "cerrado/office-cta.css | .cz.cz button.cz-mirante-cta:hover, .cz-stage .cz-mirante-cta:hover",
  "cerrado/office-cta.css | .cz.cz button.cz-mirante-cta:hover::before, .cz-stage .cz-mirante-cta:hover::before",
  "controls.css | .context-card.operator_instruction",
  "controls.css | .message-composer select",
  "controls.css | .message-list article.outgoing",
  "controls.css | .progress",
  "controls.css | .route-arrow",
  "kanban.css | .kanban-card-warning",
  "natural-theme.css | .context-card.operator_instruction",
  "natural-theme.css | .instruction-impact-notice",
  "natural-theme.css | .plan-impact-warning",
  "natural-theme.css | .progress",
  "natural-theme.css | .recovery-center",
  "natural-theme.css | .recovery-signal",
  "office.css | .focused-task > div:first-child strong",
  "office.css | .focused-task > p.task-runtime-warning",
  "office.css | .office-selected-agent > span",
  "styles.css | .agent-runtime strong",
  "styles.css | .dependency-picker input",
  "styles.css | .dependency-picker label.selected",
  "styles.css | .dependency-picker legend",
  "styles.css | .mirante-action",
  "styles.css | .operations-lane button > small",
  "styles.css | .policy-grid span",
  "styles.css | .recovery-center",
  "styles.css | .recovery-signal",
  "styles.css | .task-chip",
  "styles.css | .task-preview-roles li.is-unready",
  "styles.css | .task-preview-unready",
  "styles.css | .tool-state-pill.tone-attention",
  "ui/ui.css | .ui-notice--warning",
  "ui/ui.css | .ui-notice--warning .ui-notice-icon"
]

describe('regras de design nas telas em demo', () => {
  it('renderiza Trabalho (com o Quadro), Escritório, Atividade, Configurações e Revisão nas duas demos, com dados', () => {
    expect([...screens.map((screen) => screen.id)].sort()).toEqual(['12/activity', '12/ade', '12/office', '12/revisão', '12/settings', 'ipe/activity', 'ipe/ade', 'ipe/office', 'ipe/revisão', 'ipe/settings'])
    for (const screen of screens.filter((item) => !item.dialog)) expect(screen.html, screen.id).toMatch(/Esperando você/)
    expect(screens.find((screen) => screen.id === 'ipe/ade')!.html).toContain('Quadro')
  })

  it('no máximo uma ação principal por tela e por diálogo', () => {
    const primaries = (html: string) => (html.match(/<(button|a)\b[^>]*class="[^"]*\b(is-primary|ui-button--primary)\b/g) ?? []).length
    for (const screen of screens) {
      const dialogs = [...screen.html.matchAll(/<(dialog|div|section)\b[^>]*role="dialog"[\s\S]*?<\/\1>/g)].map((match) => match[0])
      const outside = dialogs.reduce((html, dialog) => html.replace(dialog, ''), screen.html)
      expect(primaries(outside), screen.id).toBeLessThanOrEqual(1)
      for (const dialog of dialogs) expect(primaries(dialog), `${screen.id} diálogo`).toBeLessThanOrEqual(1)
    }
  })

  it('todo botão, link, campo e aba tem nome acessível', () => {
    const missing: string[] = []
    for (const screen of screens) {
      const { html } = screen
      const labelled = new Set([...html.matchAll(/<label\b[^>]*for="([^"]+)"/g)].map((match) => match[1]))
      for (const match of html.matchAll(/<(button|a|input|select|textarea)\b([^>]*)>|<\w+\b([^>]*role="tab"[^>]*)>/g)) {
        const tag = match[1] ?? 'tab'
        const attributes = match[2] ?? match[3] ?? ''
        if (/type="hidden"|aria-hidden="true"/.test(attributes)) continue
        if (/aria-label="[^"]+"|aria-labelledby="[^"]+"|title="[^"]+"/.test(attributes)) continue
        const id = attributes.match(/\bid="([^"]+)"/)?.[1]
        if (id && labelled.has(id)) continue
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const before = html.slice(0, match.index)
          const open = before.lastIndexOf('<label'), close = before.lastIndexOf('</label>')
          if (open > close || /placeholder="[^"]+"/.test(attributes)) continue
          missing.push(`${screen.id}: ${match[0].slice(0, 100)}`)
          continue
        }
        const close = tag === 'tab' ? html.indexOf('</', match.index! + match[0].length) : html.indexOf(`</${tag}>`, match.index! + match[0].length)
        const inner = html.slice(match.index! + match[0].length, close)
          .replace(/<(\w+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/g, '')
          .replace(/<img\b[^>]*alt="([^"]+)"[^>]*>/g, '$1')
          .replace(/<[^>]+>/g, '').trim()
        if (!inner) missing.push(`${screen.id}: ${match[0].slice(0, 100)}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('nenhuma palavra proibida no texto visível de Trabalho, Quadro, Configurações, Revisão e Atividade', () => {
    expect(screens.flatMap((screen) => forbiddenWordsIn(visibleText(screen.html)).map((found) => `${screen.id}: ${found}`))).toEqual([])
  })

  it('só running e reviewing mexem o bicho, em todas as telas', () => {
    const allowed = (['running', 'reviewing'] as UiState[]).map((state) => motionFor(state))
    for (const screen of screens) {
      for (const match of screen.html.matchAll(/data-motion="([^"]+)"/g)) expect(allowed, screen.id).toContain(match[1])
      for (const pod of screen.html.matchAll(/<button\b[^>]*class="(?:cz-pod|cz-mirante-pod)\b[^"]*"[^>]*data-pose="([^"]+)"[\s\S]*?<\/button>/g)) {
        const motion = pod[0].match(/data-motion="([^"]+)"/)?.[1]
        expect(motion, `${screen.id} ${pod[1]}`).toBe(pod[1] === 'trabalhando' ? 'work' : pod[1] === 'revisando' ? 'read' : undefined)
      }
    }
  })
})

describe('regras de design nas folhas', () => {
  it('nenhuma cor literal fora de sombra, filtro ou variável (pendências em lista fechada)', () => {
    const literal = declarations.filter((d) => !d.selector.startsWith('@keyframes') && !d.at.includes('@keyframes')
      && !/^(--[\w-]+|box-shadow|text-shadow|filter)\s*:/.test(d.text) && /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(d.text))
    expect(unique(literal.map(key))).toEqual(unique(literalColorPending))
  })

  it('âmbar só nos seletores de "esperando você" (avisos ainda em lista de pendência)', () => {
    const amber = declarations.filter((d) => d.sheet !== 'tokens.css' && /var\(--(color-state-needs-you|natural-amber|gate-amber)/.test(d.text) && !/^--/.test(d.text))
    expect(unique(amber.map(key))).toEqual(unique([...amberForNeedsYou, ...amberPending]))
  })

  it('o verde da ação principal não entra no Escritório', () => {
    expect(declarations.filter((d) => /\.cz-office/.test(d.selector) && /--color-action-primary/.test(d.text)).map(key)).toEqual([])
  })

  it('todo tipo de controle tem regra de :focus-visible', () => {
    const selectors = declarations.filter((d) => /:focus-visible/.test(d.selector)).flatMap((d) => d.selector.split(',').map((part) => part.trim()))
    for (const control of ['button', 'a', 'input', 'select', 'textarea']) {
      expect(selectors, control).toContain(`${control}:focus-visible`)
    }
    expect(selectors.some((selector) => /(ui-tab|\[role="?tab"?\]).*:focus-visible/.test(selector))).toBe(true)
  })

  it('movimento reduzido cobre toda animação e transição com duração', () => {
    const reduced = declarations.filter((d) => /prefers-reduced-motion:\s*reduce/.test(d.at))
    const universal = reduced.filter((d) => /^\*, ?\*::before, ?\*::after$/.test(d.selector.replace(/\s+/g, ' ')) && /!important/.test(d.text))
    for (const property of ['animation-duration', 'transition-duration']) {
      expect(universal.map((d) => d.text).join(';'), property).toMatch(new RegExp(`${property}\\s*:\\s*\\.01ms !important`))
    }
    expect(reduced.some((d) => d.selector === '[data-motion]' && /^animation\s*:\s*none$/.test(d.text))).toBe(true)
    const moving = declarations.filter((d) => /^(animation|transition)(-duration)?\s*:/.test(d.text) && /[1-9]\d*(\.\d+)?m?s|\.\d*[1-9]\d*m?s/.test(d.text) && !/prefers-reduced-motion/.test(d.at))
    expect(moving.length).toBeGreaterThan(0)
  })
})
