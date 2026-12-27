import type { AppView } from './app-views'
import { useTexts } from './idiomas/useTexts'
import { nextTabForKey, Tabs } from './ui'

export type AppTab = 'ade' | 'office'

/** Duas formas de ver a mesma sessão, nesta ordem. Atividade e Configurações ficam fora da lista de abas. */
export const APP_TABS: readonly AppTab[] = ['ade', 'office']

export const tabPanelId = 'app-tab-panel'
export const tabId = (view: AppTab) => `app-tab-${view}`

/** Aba que deve aparecer marcada para a visão atual; Atividade e Configurações não marcam nenhuma. */
export function selectedTab(view: AppView): AppTab | undefined {
  return view === 'ade' || view === 'office' ? view : undefined
}

/** Setas, Home e End movem entre as abas (padrão WAI-ARIA de abas com ativação automática). */
export function tabForKey(current: AppTab, key: string): AppTab | undefined {
  return nextTabForKey(APP_TABS.map((id) => ({ id })), current, key)
}

export interface AppTabsProps {
  activeView: AppView
  onSelectTab: (tab: AppTab) => void
}

export function AppTabs(props: AppTabsProps) {
  const { tabs, tabsLabel } = useTexts().top
  return <Tabs items={APP_TABS.map((id) => ({ id, label: tabs[id] }))} selected={selectedTab(props.activeView)} onSelect={props.onSelectTab} label={tabsLabel} tabId={tabId} panelId={tabPanelId} />
}
