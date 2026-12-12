import type { OfficeSceneModel } from './office-scene-model'
export interface OfficeHudModel { needsYou: number; blocked: number; tasks: number }
export function projectOfficeHud(scene: Pick<OfficeSceneModel, 'agents' | 'summary'>): OfficeHudModel {
  const needsYou = scene.agents.filter((agent) => agent.needsYou).length
  const blocked = scene.agents.filter((agent) => ['blocked', 'failed'].includes(agent.visualState)).length
  return { needsYou, blocked, tasks: scene.summary.activeTasks }
}
