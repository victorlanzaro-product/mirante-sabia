/** A queue selection always replaces both fields so an agent cannot inherit the prior task. */
export function attentionSelection(agentId: string, taskId?: string): { agentId: string; taskId: string } {
  return { agentId, taskId: taskId ?? '' }
}
