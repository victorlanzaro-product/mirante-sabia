import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/src/App'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { projectAttention } from '../../src/renderer/src/project-attention'
import { adeAgentRows, adeSession, boardFor, usageRows } from '../../src/renderer/src/ade-model'
import { AdeShell } from '../../src/renderer/src/AdeShell'
import { APP_TABS, AppTabs, selectedTab, tabForKey } from '../../src/renderer/src/AppTabs'
import { hashFor, parseViewHash, type AppView } from '../../src/renderer/src/app-views'

const noop = () => {}
const tabs = (activeView: AppView) => renderToStaticMarkup(createElement(AppTabs, { activeView, onSelectTab: noop }))
const roleTabs = (html: string) => [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)</g)].map((match) => ({ label: match[1], selected: /aria-selected="true"/.test(match[0]) }))

describe('T2: abas Trabalho, Escritório e Dividido no topo', () => {
  it('mostra exatamente três abas, Trabalho, Escritório e Dividido, numa tablist', () => {
    const html = tabs('ade')
    expect(html).toContain('role="tablist"')
    expect(roleTabs(html).map((tab) => tab.label)).toEqual(['Trabalho', 'Escritório', 'Dividido'])
  })

  it('marca a aba da visão atual e nenhuma em Atividade ou Configurações', () => {
    expect(roleTabs(tabs('ade')).map((tab) => tab.selected)).toEqual([true, false, false])
    expect(roleTabs(tabs('office')).map((tab) => tab.selected)).toEqual([false, true, false])
    expect(roleTabs(tabs('split')).map((tab) => tab.selected)).toEqual([false, false, true])
    expect(roleTabs(tabs('activity')).some((tab) => tab.selected)).toBe(false)
    expect(roleTabs(tabs('settings')).some((tab) => tab.selected)).toBe(false)
    expect(selectedTab('settings')).toBeUndefined()
  })

  it('Atividade e Configurações continuam acessíveis, fora da tablist', () => {
    vi.stubGlobal('window', { location: { search: '', hash: '#/settings' } })
    const html = renderToStaticMarkup(createElement(App))
    vi.unstubAllGlobals()
    expect(html).toMatch(/aria-label="Configurações"[^>]*aria-current="page"/)
    expect(html).toContain('aria-label="Atividade"')
    expect(tabs('settings')).not.toMatch(/Atividade|Configurações/)
  })

  it('setas, Home e End alternam as abas em ciclo', () => {
    expect(tabForKey('ade', 'ArrowRight')).toBe('office')
    expect(tabForKey('office', 'ArrowRight')).toBe('split')
    expect(tabForKey('split', 'ArrowRight')).toBe('ade')
    expect(tabForKey('ade', 'ArrowLeft')).toBe('split')
    expect(tabForKey('office', 'Home')).toBe('ade')
    expect(tabForKey('ade', 'End')).toBe(APP_TABS[APP_TABS.length - 1].view)
    expect(tabForKey('ade', 'Enter')).toBeUndefined()
  })

  it('5c: usa o primitivo Tabs, com um só marcador de aba ativa', () => {
    const html = tabs('office')
    expect(html).toContain('class="ui-tabs" role="tablist" aria-label="Áreas do projeto"')
    expect(html).toContain('id="app-tab-office" type="button" role="tab" aria-selected="true" aria-controls="app-tab-panel" tabindex="0" class="ui-tab is-selected">Escritório<')
    expect(html).toContain('id="app-tab-ade" type="button" role="tab" aria-selected="false" aria-controls="app-tab-panel" tabindex="-1" class="ui-tab">Trabalho<')
    // Antes havia dois marcadores: o sublinhado de ade.css e a faixa interna menta de natural-theme.css (mais o fundo de pílula).
    const sheets = ['ade.css', 'natural-theme.css', 'office.css'].map((name) => readFileSync(resolve('src/renderer/src', name), 'utf8')).join('\n')
    expect(sheets).not.toMatch(/\.app-nav-button\.active/)
    expect(sheets).not.toMatch(/app-nav[^{]*\{[^}]*(text-decoration|box-shadow: inset|background)/)
  })

  it('sem aba marcada (Atividade, Configurações), a primeira continua alcançável por Tab', () => {
    expect(tabs('settings').match(/tabindex="0"/g)).toHaveLength(1)
    expect(tabs('settings')).toMatch(/id="app-tab-ade"[^>]*tabindex="0"/)
  })

  it('hashes antigos continuam válidos', () => {
    expect(parseViewHash('#/canvas')).toBe('ade')
    expect(parseViewHash('#office')).toBe('office')
    expect(parseViewHash('#/office/')).toBe('office')
    expect(parseViewHash('#/Office')).toBe('office')
    expect(parseViewHash('#/escritorio')).toBe('office')
    expect(parseViewHash('#/dividido')).toBe('split')
    expect(parseViewHash(hashFor('split'))).toBe('split')
    expect(hashFor('office')).toBe('#/office')
    expect(parseViewHash('#/activity')).toBe('activity')
    expect(parseViewHash('#/settings')).toBe('settings')
  })
})

describe('T2: trocar do agente A para o B não deixa resto de A', () => {
  const events = createDemoOfficeEvents(12)
  const state = projectEvents(events)
  const rows = adeAgentRows(Object.values(state.agents), projectAttention(events))
  const messages = Object.values(state.messages)
  const render = (index: number) => renderToStaticMarkup(createElement(AdeShell, {
    projects: Object.values(state.projects), activeProjectId: 'project-demo-office', rows, selectedAgentId: rows[index].id, onSelectAgent: noop,
    session: adeSession(rows[index], events, messages), board: boardFor(Object.values(state.tasks)), onSelectTask: noop, usage: usageRows([]),
    leftCollapsed: false, rightCollapsed: false, onToggleLeft: noop, onToggleRight: noop, onOpenOffice: noop
  }))
  const sessionPart = (html: string) => html.slice(html.indexOf('ade-session-head'), html.indexOf('ade-tasks') > 0 ? html.indexOf('ade-tasks') : undefined)

  it('a sessão de B só traz nome, atividade e mensagens de B', () => {
    const a = adeSession(rows[0], events, messages)!
    const b = adeSession(rows[1], events, messages)!
    const html = sessionPart(render(1))
    expect(html).toContain(`<h2 id="ade-session-title" class="ade-session-title" tabindex="-1">${b.agent.name}</h2>`)
    expect(html).not.toContain(`<h2 id="ade-session-title" class="ade-session-title" tabindex="-1">${a.agent.name}</h2>`)
    const onlyA = [...a.activity, ...a.messages].map((item) => item.text).filter((text) => ![...b.activity, ...b.messages].some((item) => item.text === text))
    for (const text of onlyA) expect(html).not.toContain(text)
    if (a.agent.reason && a.agent.reason !== b.agent.reason) expect(html).not.toContain(a.agent.reason)
  })
})

describe('T2: as abas não publicam evento nem abrem janela', () => {
  const source = (name: string) => readFileSync(resolve(process.cwd(), 'src/renderer/src', name), 'utf8')
  it('AppTabs não toca na ponte nem abre janela', () => {
    expect(source('AppTabs.tsx')).not.toMatch(/window\.mirante|ipcRenderer|window\.open|\bopen\(/)
  })
  it('a troca de aba no App só navega no hash', () => {
    const app = source('App.tsx')
    const selectTab = /const selectTab = [^\n]*/.exec(app)?.[0] ?? ''
    expect(selectTab).toMatch(/openOffice\(false\)|navigate\('ade'\)/)
    expect(selectTab).not.toMatch(/window\.mirante|window\.open/)
    expect(app).not.toMatch(/window\.open\(/)
  })
})
