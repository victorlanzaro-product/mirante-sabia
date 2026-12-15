import type { AppView } from './app-views'
import { nextTabForKey, Tabs } from './ui'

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

const tabItems = APP_TABS.map(({ view, label }) => ({ id: view, label }))

/** Setas, Home e End movem entre as abas (padrão WAI-ARIA de abas com ativação automática). */
export function tabForKey(current: AppTab, key: string): AppTab | undefined {
  return nextTabForKey(tabItems, current, key)
}

export interface AppTabsProps {
  activeView: AppView
  onSelectTab: (tab: AppTab) => void
  onOpenActivity: () => void
  onOpenSettings: () => void
}

export function AppTabs(props: AppTabsProps) {
  return <div className="app-navigation-bar">
    <Tabs items={tabItems} selected={selectedTab(props.activeView)} onSelect={props.onSelectTab} label="Áreas do projeto"
      tabId={tabId} panelId={tabPanelId} className="app-navigation" tabClassName="app-nav-button" />
    <div className="app-secondary-nav">
      <button type="button" className={'app-secondary-button' + (props.activeView === 'activity' ? ' active' : '')} aria-current={props.activeView === 'activity' ? 'page' : undefined} onClick={props.onOpenActivity}>Atividade</button>
      <button type="button" className={'app-secondary-button' + (props.activeView === 'settings' ? ' active' : '')} aria-current={props.activeView === 'settings' ? 'page' : undefined} onClick={props.onOpenSettings}>Configurações</button>
    </div>
  </div>
}
