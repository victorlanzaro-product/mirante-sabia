import type { NeedsYou } from './project-attention'
import { attentionSelection } from './attention-selection'
import type { AppView } from './app-views'

export function attentionActionOutcome(agentId: string, item: NeedsYou): { agentId: string; taskId: string; view?: AppView; openPlan: boolean } {
  const selection = attentionSelection(agentId, item.taskId)
  return { ...selection, ...(item.action === 'open_settings' ? { view: 'settings' as const } : item.action === 'view_error' ? { view: 'activity' as const } : {}), openPlan: item.action === 'review_plan' }
}

/** Applies an attention action through UI callbacks only; this path never publishes domain events. */
export function handleAttentionAction(agentId: string, item: NeedsYou, ui: {
  selectAgent: (id: string) => void
  showInspector: () => void
  selectTask: (id: string) => void
  openPlan: () => void
  navigate: (view: AppView) => void
}): void {
  const outcome = attentionActionOutcome(agentId, item)
  ui.selectAgent(outcome.agentId)
  ui.showInspector()
  ui.selectTask(outcome.taskId)
  if (outcome.openPlan) ui.openPlan()
  if (outcome.view) ui.navigate(outcome.view)
}
