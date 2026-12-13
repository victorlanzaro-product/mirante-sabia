import type { KeyboardEvent } from 'react'
import type { AppView } from './app-views'

export type AppTab = 'ade' | 'office'

/** As duas abas do topo, nesta ordem. Atividade e Configurações ficam fora da lista de abas. */
export const APP_TABS: ReadonlyArray<{ view: AppTab; label: string }> = [
  { view: 'ade', label: 'ADE' },
  { view: 'office', label: 'Escritório' }
]

export const tabPanelId = 'app-tab-panel'
export const tabId = (view: AppTab) => `app-tab-${view}`

/** Aba que deve aparecer marcada para a visão atual; Atividade e Configurações não marcam nenhuma. */
export function selectedTab(view: AppView): AppTab | undefined {
  return view === 'ade' || view === 'office' ? view : undefined
}

/** Setas, Home e End movem entre as abas (padrão WAI-ARIA de abas com ativação automática). */
export function tabForKey(current: AppTab, key: string): AppTab | undefined {
  const index = APP_TABS.findIndex((tab) => tab.view === current)
  const last = APP_TABS.length - 1
  const next = key === 'ArrowRight' ? (index + 1) % APP_TABS.length
    : key === 'ArrowLeft' ? (index - 1 + APP_TABS.length) % APP_TABS.length
    : key === 'Home' ? 0
    : key === 'End' ? last
    : undefined
  return next === undefined ? undefined : APP_TABS[next].view
}

export interface AppTabsProps {
  activeView: AppView
  onSelectTab: (tab: AppTab) => void
  onOpenActivity: () => void
  onOpenSettings: () => void
}

export function AppTabs(props: AppTabsProps) {
  const current = selectedTab(props.activeView)
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tab: AppTab) => {
    const next = tabForKey(tab, event.key)
    if (!next) return
    event.preventDefault()
    props.onSelectTab(next)
    document.getElementById(tabId(next))?.focus()
  }
  return <div className="app-navigation-bar">
    <div className="app-navigation" role="tablist" aria-label="Áreas do projeto">
      {APP_TABS.map(({ view, label }) => {
        const selected = current === view
        return <button key={view} id={tabId(view)} type="button" role="tab" aria-selected={selected} aria-controls={tabPanelId}
          tabIndex={selected || (!current && view === 'ade') ? 0 : -1}
          className={'app-nav-button' + (selected ? ' active' : '')}
          onClick={() => props.onSelectTab(view)} onKeyDown={(event) => onKeyDown(event, view)}>{label}</button>
      })}
    </div>
    <div className="app-secondary-nav">
      <button type="button" className={'app-secondary-button' + (props.activeView === 'activity' ? ' active' : '')} aria-current={props.activeView === 'activity' ? 'page' : undefined} onClick={props.onOpenActivity}>Atividade</button>
      <button type="button" className={'app-secondary-button' + (props.activeView === 'settings' ? ' active' : '')} aria-current={props.activeView === 'settings' ? 'page' : undefined} onClick={props.onOpenSettings}>Configurações</button>
    </div>
  </div>
}
