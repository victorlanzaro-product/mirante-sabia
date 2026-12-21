import type { ConfigureProjectInput } from '../../shared/bridge'
import type { Project } from '../../shared/domain'

export type ReviewPreference = NonNullable<Project['reviewPreference']>

export const REVIEW_PREFERENCE_OPTIONS: ReadonlyArray<{ value: ReviewPreference; label: string; recommended?: boolean }> = [
  { value: 'always', label: 'Sempre incluir revisor' },
  { value: 'as-needed', label: 'Quando fizer sentido', recommended: true }
]

export function reviewPreferenceUpdate(project: Pick<Project, 'id' | 'name' | 'goal'>, reviewPreference: ReviewPreference): ConfigureProjectInput {
  return { name: project.name, goal: project.goal, projectId: project.id, reviewPreference }
}
