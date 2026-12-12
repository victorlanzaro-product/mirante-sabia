import type { NeedsYou } from './project-attention'
import { attentionSelection } from './attention-selection'
import type { AppView } from './app-views'

export function attentionActionOutcome(agentId: string, item: NeedsYou): { agentId: string; taskId: string; view?: AppView; openPlan: boolean } {
  const selection = attentionSelection(agentId, item.taskId)
  return { ...selection, ...(item.action === 'open_settings' ? { view: 'settings' as const } : item.action === 'view_error' ? { view: 'activity' as const } : {}), openPlan: item.action === 'review_plan' }
}
