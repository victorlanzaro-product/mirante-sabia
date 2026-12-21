import type { AgentConversationMode } from './app-preferences'

export type AgentConversationTab = 'chat' | 'terminal'

export function conversationTabForSelection(mode: AgentConversationMode, isMirante: boolean): AgentConversationTab {
  return isMirante ? 'chat' : mode
}

export function warnsBeforeSending(isMirante: boolean, agentWorking: boolean): boolean {
  // A pessoa pode abrir Chat manualmente mesmo quando Terminal é o padrão.
  return !isMirante && agentWorking
}
