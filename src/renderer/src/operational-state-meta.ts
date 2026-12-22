import type { PaletteToken } from './palette'
import { STAGE_NAMES, stageInSentence } from './stage-names'

/**
 * Estado operacional de um agente, derivado por `projectOperational`. Um vocabulário só
 * para lista, fila, rodapé e cena: o mesmo estado tem o mesmo rótulo, cor e ícone em todo lugar.
 */
export type OperationalState =
  | 'running' | 'reviewing' | 'delivery_ready' | 'plan_pending' | 'needs_you' | 'blocked' | 'failed' | 'no_signal' | 'idle' | 'unknown'

export interface OperationalStateMeta {
  /** Rótulo curto em PT-BR. */
  label: string
  /** Ícone textual; vai com `aria-hidden`, o rótulo é que é lido. */
  icon: string
  /** Token de `palette.ts` que existe nesta base (variável `--ade-*`). */
  token: PaletteToken
  /**
   * Variável semântica do design Cerrado (`tokens.css`, PR 5a). Ainda não existe nesta base:
   * fica como string para o consumidor usar `var(cssVar, var(--ade-…))` até o 5a entrar.
   */
  cssVar: string
}

export const stateMeta: Record<OperationalState, OperationalStateMeta> = {
  running: { label: STAGE_NAMES.doing, icon: '▶', token: 'stateWorking', cssVar: '--color-state-running' },
  reviewing: { label: STAGE_NAMES.review, icon: '◆', token: 'stateWorking', cssVar: '--color-state-review' },
  delivery_ready: { label: 'Entrega pronta', icon: '⏱', token: 'stateNeedsYou', cssVar: '--color-state-needs-you' },
  plan_pending: { label: `Plano ${stageInSentence('needsYou')}`, icon: '⏱', token: 'stateNeedsYou', cssVar: '--color-state-needs-you' },
  needs_you: { label: STAGE_NAMES.needsYou, icon: '⏱', token: 'stateNeedsYou', cssVar: '--color-state-needs-you' },
  blocked: { label: 'Bloqueado', icon: '⛔', token: 'stateBlocked', cssVar: '--color-state-blocked' },
  failed: { label: 'Falhou', icon: '✕', token: 'stateBlocked', cssVar: '--color-state-blocked' },
  no_signal: { label: 'Sem sinal da ferramenta', icon: '?', token: 'stateIdle', cssVar: '--color-state-idle' },
  idle: { label: 'Ocioso', icon: '–', token: 'stateIdle', cssVar: '--color-state-idle' },
  unknown: { label: 'Desconhecido', icon: '?', token: 'stateIdle', cssVar: '--color-state-idle' }
}
