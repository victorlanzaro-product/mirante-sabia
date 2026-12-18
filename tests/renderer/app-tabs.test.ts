import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/src/App'
import { APP_TABS, AppTabs, selectedTab, tabForKey } from '../../src/renderer/src/AppTabs'
import { hashFor, parseViewHash, type AppView } from '../../src/renderer/src/app-views'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents, DEMO_NOW } from '../../src/renderer/src/demo-office'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { timelineFor } from '../../src/renderer/src/cerrado/session-model'
import { Workspace, type WorkAgent } from '../../src/renderer/src/cerrado/Workspace'
import type { UiState } from '../../src/renderer/src/ui'
import type { DomainEvent } from '../../src/shared/domain'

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

describe('T2: trocar do agente A para o B no Workspace não deixa resto de A no painel central', () => {
  const baseEvents = createDemoOfficeEvents(12)
  const extraMessage: DomainEvent = {
    id: 'demo-msg-a-exclusiva',
    type: 'message.sent',
    projectId: 'project-demo-office',
    actorId: 'demo-agent-6',
    correlationId: 'demo-corr-a',
    occurredAt: DEMO_NOW,
    payload: {
      from: 'demo-agent-6',
      to: 'human',
      body: 'Mensagem exclusiva do agente A para revisão.',
      taskId: 'demo-task-6',
      threadId: 'task:demo-task-6',
      act: 'inform'
    }
  }
  const events = [...baseEvents, extraMessage]
  const state = projectEvents(events)
  const projectId = state.project?.id ?? Object.values(state.projects)[0]?.id
  const now = Date.parse(DEMO_NOW)
  const operational = projectOperational(state, { now, projectId })
  const byId = new Map(operational.agents.map((item) => [item.id, item]))
  const agents = Object.values(state.agents)
  const workAgents: WorkAgent[] = castFor(events, agents, projectId).flatMap((member) => {
    const item = byId.get(member.agentId)
    return item ? [{ id: item.id, name: item.name, state: item.state as UiState, reason: item.reason, member, requests: operational.requests.filter((r) => r.agentId === item.id) }] : []
  })
  const renderCenter = (agentId: string) => {
    const html = renderToStaticMarkup(createElement(Workspace, {
      mode: 'ade', demo: true, agents: workAgents, selectedAgentId: agentId,
      onSelectAgent: noop, onOpenSession: noop, onOpenOffice: noop,
      requests: operational.requests, onOpenRequest: noop, nextRequestControl: null,
      timeline: timelineFor(agentId, {
        messages: Object.values(state.messages), executions: Object.values(state.executions),
        events, evidence: Object.values(state.evidence), tasks: Object.values(state.tasks), agents, now
      }),
      files: [], terminal: null, projection: operational, miranteMessages: [],
      draft: '', onDraft: noop, onSend: noop, canSend: false, busy: false, onMiranteSend: noop, onDrawer: noop, usage: []
    }))
    return html.slice(html.indexOf('<section class="cz-center"'), html.indexOf('<aside class="cz-right"'))
  }

  it('o painel central de B só traz dados de B e não vaza nome, atividade, mensagem nem motivo de A', () => {
    const agentA = workAgents.find((item) => item.id === 'demo-agent-6')!
    const agentB = workAgents.find((item) => item.id === 'demo-agent-1')!
    const centerA = renderCenter(agentA.id)
    const centerB = renderCenter(agentB.id)

    expect(centerA).toContain(agentA.name)
    expect(centerA).toContain('Mensagem exclusiva do agente A para revisão.')
    expect(centerA).toContain('Falha fictícia de demonstração')

    expect(centerB).toContain(`<h2 id="ade-session-title" tabindex="-1">${agentB.name}</h2>`)
    expect(centerB).toContain('Priorize o caminho crítico.')
    expect(centerB).toContain('npm test')

    expect(centerB).not.toContain(agentA.name)
    expect(centerB).not.toContain('Documentar API')
    expect(centerB).not.toContain('Mensagem exclusiva do agente A para revisão.')
    expect(centerB).not.toContain('Falha fictícia de demonstração')
    if (agentA.reason && agentA.reason !== agentB.reason) expect(centerB).not.toContain(agentA.reason)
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
