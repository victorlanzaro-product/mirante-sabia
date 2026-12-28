import type { ExecutionKind } from './domain'

export type WorkKind = 'quick' | 'standard' | 'review'
import type { ProviderId } from './domain'

export interface WorkModel { provider: ProviderId; model: string }
export type ProjectModels = Partial<Record<WorkKind, WorkModel>>

export function workKindFor(kind: ExecutionKind, taskMode?: 'quick'): WorkKind | undefined {
  if (kind === 'implementation') return taskMode ?? 'standard'
  if (kind === 'review') return 'review'
}

export function modelForWork({ models, agent, work }: { models?: ProjectModels; agent: { runtime: string; model?: string }; work?: WorkKind }) {
  const choice = work && models?.[work]
  return choice?.provider === agent.runtime && choice.model.trim() ? choice.model : agent.model
}
