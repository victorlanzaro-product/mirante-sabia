import type { AppView } from './app-views'
import { nextTabForKey, Tabs } from './ui'

export type AppTab = 'ade' | 'office' | 'split'

/** Três formas de ver a mesma sessão, nesta ordem. Atividade e Configurações ficam fora da lista de abas. */
export const APP_TABS: ReadonlyArray<{ view: AppTab; label: string }> = [
  { view: 'ade', label: 'Trabalho' },
  { view: 'office', label: 'Escritório' },
  { view: 'split', label: 'Dividido' }
]

export const tabPanelId = 'app-tab-panel'
export const tabId = (view: AppTab) => `app-tab-${view}`

/** Aba que deve aparecer marcada para a visão atual; Atividade e Configurações não marcam nenhuma. */
export function selectedTab(view: AppView): AppTab | undefined {
  return view === 'ade' || view === 'office' || view === 'split' ? view : undefined
}

const tabItems = APP_TABS.map(({ view, label }) => ({ id: view, label }))

/** Setas, Home e End movem entre as abas (padrão WAI-ARIA de abas com ativação automática). */
export function tabForKey(current: AppTab, key: string): AppTab | undefined {
  return nextTabForKey(tabItems, current, key)
}

export interface AppTabsProps {
  activeView: AppView
  onSelectTab: (tab: AppTab) => void
}

export function AppTabs(props: AppTabsProps) {
  return <Tabs items={tabItems} selected={selectedTab(props.activeView)} onSelect={props.onSelectTab} label="Áreas do projeto" tabId={tabId} panelId={tabPanelId} />
}
