import type { OfficeSceneModel } from './office-scene-model'

export type OfficeHudKind = 'flow' | 'turn'

export interface OfficeHudModel {
  first: { label: string; value: number; kind: OfficeHudKind }
  blocked: number
  tasks: number
}

export function projectOfficeHud(scene: Pick<OfficeSceneModel, 'agents' | 'summary'>): OfficeHudModel {
  const yourTurn = scene.agents.filter((agent) => agent.visualState === 'awaiting_human').length
  const blocked = scene.agents.filter((agent) => ['blocked', 'failed'].includes(agent.visualState)).length
  const first = yourTurn > 0
    ? { label: 'Sua vez', value: yourTurn, kind: 'turn' as const }
    : { label: 'Trabalhando', value: scene.summary.working, kind: 'flow' as const }
  return { first, blocked, tasks: scene.summary.activeTasks }
}
