import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OperatorSessionProvider, type OperatorSessionValue } from '../../src/renderer/src/operator-session'
import { SettingsPage } from '../../src/renderer/src/SettingsPage'

// 5c · Configurações: botões do cabeçalho viram o primitivo Button; a linha de runtimes (montada no App.tsx)
// deixa de colar texto e de esmaecer a ação desabilitada só por CSS.
const noop = () => {}
const session = (overrides: Partial<OperatorSessionValue> = {}) => ({
  busy: false, launchError: null, clearLaunchError: noop, projectName: 'Projeto fictício', projectGoal: '', tasks: [], selectedTaskId: '',
  setSelectedTaskId: noop, navigate: noop, openSettings: noop, recoveryPanel: null, maestroPanel: null, maestroChat: null, taskForm: null,
  projectConfiguration: null, policyConfiguration: null, operationsBoard: null, activityTimeline: null, settingsSummary: null,
  showTaskForm: false, showPolicy: false, openPolicy: noop, openProjectForm: noop, exportAudit: noop, toggleTaskForm: noop, ...overrides
}) as OperatorSessionValue
const render = (value: OperatorSessionValue) => renderToStaticMarkup(createElement(OperatorSessionProvider, { value }, createElement(SettingsPage)))
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (css: string, selector: string) => strip(css).match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''

describe('5c · Configurações', () => {
  it('Editar projeto, Exportar auditoria e Abrir governança usam o Button', () => {
    const html = render(session())
    expect(html).toContain('<button type="button" class="ui-button ui-button--secondary ui-button--md">Editar projeto</button>')
    expect(html).toContain('<button type="button" class="ui-button ui-button--primary ui-button--md">Exportar auditoria</button>')
    expect(html).toContain('<button type="button" class="ui-button ui-button--secondary ui-button--md settings-open-policy">Abrir governança</button>')
  })

  it('exportar desabilitado enquanto ocupado, sem governança aberta duplicada', () => {
    const html = render(session({ busy: true, showPolicy: true }))
    expect(html).toMatch(/<button type="button" class="ui-button ui-button--primary ui-button--md" disabled="">Exportar auditoria/)
    expect(html).not.toContain('Abrir governança')
  })

  it('cada runtime é um bloco em grade: nome, versão, situação e perfil não colam', () => {
    const office = readFileSync('src/renderer/src/office.css', 'utf8')
    expect(rule(office, '.settings-summary article')).toMatch(/display:grid;/)
    expect(rule(office, '.settings-summary > div')).toMatch(/align-content:start;/)
  })

  it('a ação em texto não é mono nem caixa alta espaçada, e desabilitada não esmaece por opacidade', () => {
    const controls = readFileSync('src/renderer/src/controls.css', 'utf8')
    const base = rule(controls, '.text-action')
    expect(base).toMatch(/font:600 var\(--text-sm\) var\(--font-ui\);/)
    expect(base).toMatch(/text-transform:none; letter-spacing:0;/)
    expect(rule(controls, '.text-action:disabled')).toBe(' opacity:1; color:var(--color-text-muted); cursor:not-allowed; ')
    // O verde forçado do tema vale só para a ação habilitada; a desabilitada fica no texto secundário.
    const theme = readFileSync('src/renderer/src/natural-theme.css', 'utf8')
    expect(rule(theme, '.text-action:enabled')).toContain('color: var(--natural-blue) !important;')
    expect(rule(theme, '.text-action')).not.toMatch(/color:/)
  })
})
