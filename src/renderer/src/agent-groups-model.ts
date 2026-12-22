import type { UiState } from './ui/state-meta'
import { STAGE_NAMES, type StageId } from './stage-names'

export type AgentGroupId = 'needs_you' | 'running' | 'reviewing' | 'parked'

type AgentGroupTitle = typeof STAGE_NAMES.needsYou | typeof STAGE_NAMES.doing | typeof STAGE_NAMES.review | 'Parados'

export interface AgentGroup {
  id: AgentGroupId
  title: AgentGroupTitle
  agentIds: string[]
}

const groupByState: Record<UiState, AgentGroupId> = {
  needs_you: 'needs_you',
  delivery_ready: 'needs_you',
  plan_pending: 'needs_you',
  running: 'running',
  reviewing: 'reviewing',
  blocked: 'parked',
  failed: 'parked',
  no_signal: 'parked',
  idle: 'parked',
  unknown: 'parked'
}

/** Mesma regra do grupo "Esperando você" da tela Trabalho; bloqueado e falhou ficam em "Parados". */
export function waitsForYou(state: UiState): boolean {
  return groupByState[state] === 'needs_you'
}

const orderedGroups: ReadonlyArray<{ id: AgentGroupId; title: AgentGroupTitle }> = [
  { id: 'needs_you', title: STAGE_NAMES.needsYou },
  { id: 'running', title: STAGE_NAMES.doing },
  { id: 'reviewing', title: STAGE_NAMES.review },
  { id: 'parked', title: 'Parados' }
]

export function agentGroups(agents: Array<{ id: string; state: UiState; requests: unknown[] }>): AgentGroup[] {
  const agentIdsByGroup: Record<AgentGroupId, string[]> = {
    needs_you: [], running: [], reviewing: [], parked: []
  }
  for (const agent of agents) agentIdsByGroup[groupByState[agent.state]].push(agent.id)

  return orderedGroups.flatMap(({ id, title }) => {
    const agentIds = agentIdsByGroup[id]
    return agentIds.length ? [{ id, title, agentIds }] : []
  })
}

export function boardNumbers(counters: { queued: number; running: number; reviewing: number; awaitingYou: number; done: number }): Array<{ id: StageId; label: typeof STAGE_NAMES[StageId]; count: number }> {
  return [
    { id: 'queue', label: STAGE_NAMES.queue, count: counters.queued },
    { id: 'doing', label: STAGE_NAMES.doing, count: counters.running },
    { id: 'review', label: STAGE_NAMES.review, count: counters.reviewing },
    { id: 'needsYou', label: STAGE_NAMES.needsYou, count: counters.awaitingYou },
    { id: 'done', label: STAGE_NAMES.done, count: counters.done }
  ]
}
