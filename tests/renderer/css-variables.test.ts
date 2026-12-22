import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { paletteCssVariables } from '../../src/renderer/src/palette'

const root = join(process.cwd(), 'src/renderer/src')
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(css|tsx?)$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name)).sort()
  .map((path) => ({ name: relative(root, path).split(sep).join('/'), text: readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }))
  // Nomes montados em template (`var(--x-${...})`) não aparecem no texto: confere os valores já gerados.
  .concat({ name: 'palette.ts', text: Object.values(paletteCssVariables).join(' ') })

/**
 * Nomes que alguém define: declaração em CSS, chave de `style` ou `setProperty` no TypeScript.
 * As `--ade-*` ficam de fora: o TypeScript só as entrega no `style` da Revisão (ver `insideReview`).
 */
function definedNames(sources: typeof files): Set<string> {
  return new Set(sources.flatMap(({ name, text }) => [...text.matchAll(name.endsWith('.css')
    ? /(?:^|[{;])\s*(--[\w-]+)\s*:/g
    : /(?<=setProperty\(\s*['"])(--[\w-]+)|(?<=['"])(--[\w-]+)(?=['"](?:\s+as string\])?\s*:)/g)].map((match) => match[1] ?? match[2])))
}

/** O diálogo da Revisão recebe `paletteCssVariables` no `style`; `.task-review-empty` sozinha também aparece fora dele. */
const insideReview = (selector: string) => selector.replace(/\([^)]*\)/g, '').split(',').every((part) => /\.task-review(?!-empty)/.test(part))

interface Use { file: string; selector: string; variable: string; fallback: boolean }

function uses(sources: typeof files): Use[] {
  return sources.flatMap(({ name, text }) => {
    const find = (selector: string, body: string) => [...body.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)]
      .map((match): Use => ({ file: name, selector, variable: match[1], fallback: match[2] === ',' }))
    if (!name.endsWith('.css')) return [
      ...find('', text),
      ...[...text.matchAll(/cssVar:\s*'(--[\w-]+)'/g)].map((match): Use => ({ file: name, selector: '', variable: match[1], fallback: false }))
    ]
    return [...text.matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap((rule) => find(rule[1].trim().replace(/\s+/g, ' '), rule[2]))
  })
}

const key = (use: Use) => `${use.file} | ${use.selector} | ${use.variable}`
function undefinedUses(sources: typeof files): Use[] {
  const defined = definedNames(sources)
  return uses(sources).filter((use) => !defined.has(use.variable) && !(use.variable in paletteCssVariables && insideReview(use.selector)))
}
const unique = (items: string[]) => [...new Set(items)].sort()

/**
 * Exceções `folha | seletor | variável` com valor reserva para um nome que ninguém define. Hoje não há nenhuma:
 * as reservas em uso (`--cz-delay`, `--cz-tone`...) cobrem variáveis que o CSS ou o TypeScript definem.
 */
const intentionalFallback: string[] = []

/** Regras antigas que nenhuma tela usa mais. Lista fechada nos dois sentidos: apagou a regra, tire daqui. */
const unusedRules = [
  "ade.css | .ade",
  "ade.css | .ade .ade-collapse",
  "ade.css | .ade .ade-needs-you .ade-primary",
  "ade.css | .ade .ade-plan",
  "ade.css | .ade .ade-primary, .eixo .ade-primary",
  "ade.css | .ade .ade-session-head",
  "ade.css | .ade .ade-session-head .ade-primary",
  "ade.css | .ade .project-picker [role=\"alert\"]",
  "ade.css | .ade .project-picker button",
  "ade.css | .ade .project-picker button:hover",
  "ade.css | .ade button, .eixo button",
  "ade.css | .ade button:is(.ade-task, .ade-agent, .ade-collapse, .ade-primary):hover",
  "ade.css | .ade h2",
  "ade.css | .ade h3",
  "ade.css | .ade h3 small",
  "ade.css | .ade, .eixo",
  "ade.css | .ade-center",
  "ade.css | .ade-center .ade-session-head h2",
  "ade.css | .ade-composer label",
  "ade.css | .ade-composer textarea",
  "ade.css | .ade-feed li",
  "ade.css | .ade-left, .ade-center, .ade-right, .ade-bar",
  "ade.css | .ade-needs-you",
  "ade.css | .ade-needs-you strong",
  "ade.css | .ade-needs-you.is-visited",
  "ade.css | .ade-projects li",
  "ade.css | .ade-projects li[aria-current=\"true\"]",
  "ade.css | .ade-usage b",
  "ade.css | .eixo .eixo-hit:hover",
  "ade.css | .eixo-toolbar",
  "ade.css | .next-request-bar",
  "ade.css | :is(.ade-request-title, .ade-session-title):focus-visible, .ade-request-title:focus",
  "cerrado/cerrado.css | .ade .project-picker-actions > .project-picker-secondary"
]

describe('variáveis CSS', () => {
  it('toda variável usada tem definição onde a regra vale', () => {
    const found = undefinedUses(files).filter((use) => !(use.fallback && intentionalFallback.includes(key(use))))
    expect(unique(found.map((use) => `${use.file} | ${use.selector}`))).toEqual(unique(unusedRules))
  })

  it('cada valor reserva intencional ainda é necessário', () => {
    expect(unique(undefinedUses(files).filter((use) => use.fallback).map(key))).toEqual(unique(intentionalFallback))
  })

  it('reprova nome inexistente mesmo com valor reserva e aceita o definido pelo TypeScript', () => {
    const sample = (css: string, ts = '') => undefinedUses([{ name: 'a.css', text: css }, { name: 'a.tsx', text: ts }]).map((use) => use.variable)
    expect(sample('.a { color: var(--inexistente, #ff8a8a); }')).toEqual(['--inexistente'])
    expect(sample('@media (width > 1px) { .a { color: var(--b, var(--c)); } }')).toEqual(['--b', '--c'])
    expect(sample('.a { --b: red; color: var(--b); }')).toEqual([])
    expect(sample('.a { left: var(--x); top: var(--y); right: var(--z); }', "style={{ '--x': 1, ['--y' as string]: 2 }}; node.style.setProperty('--z', '3')")).toEqual([])
    expect(sample('.a { color: var(--ade-text); } .task-review p { color: var(--ade-text); }')).toEqual(['--ade-text'])
  })
})
