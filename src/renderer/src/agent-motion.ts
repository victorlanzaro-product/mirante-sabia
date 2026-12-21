import type { CSSProperties } from 'react'
import type { UiState } from './ui/state-meta'

/** `work`: pulinho de quem trabalha. `read`: balanço de quem revisa. Sem valor: parado. */
export type Motion = 'work' | 'read' | undefined

/** Duração de cada ciclo, em segundos. O CSS usa os mesmos valores. */
export const MOTION_PERIOD_S = { work: 0.72, read: 2.8 } as const

/** O bicho só se mexe enquanto trabalha ou revisa. */
export function motionFor(state: UiState): Motion {
  if (state === 'running') return 'work'
  if (state === 'reviewing') return 'read'
  return undefined
}

/** Atraso negativo e fixo por agente, dentro de um ciclo, para os bichos não pularem juntos. */
export function motionDelay(agentId: string, motion: NonNullable<Motion> = 'work'): string {
  let hash = 2166136261
  for (let index = 0; index < agentId.length; index++) hash = Math.imul(hash ^ agentId.charCodeAt(index), 16777619)
  const steps = Math.round(MOTION_PERIOD_S[motion] * 1000)
  return `-${(((hash >>> 0) % steps) / 1000).toFixed(3)}s`
}

/** Atributos do elemento que se mexe. Vazio quando o bicho está parado. */
export function motionProps(agentId: string, state: UiState): { 'data-motion'?: Motion; style?: CSSProperties } {
  const motion = motionFor(state)
  return motion ? { 'data-motion': motion, style: { '--cz-delay': motionDelay(agentId, motion) } as CSSProperties } : {}
}
