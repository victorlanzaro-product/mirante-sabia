import type { SemanticColorToken } from '../palette'
import { STAGE_NAMES } from '../stage-names'

/**
 * Estados de apresentação do plano Cerrado (D3). A projeção de hoje (`adeStates`) só produz parte deles;
 * `reviewing`, `delivery_ready`, `plan_pending`, `failed` e `no_signal` chegam com o P2, e o selo já os desenha.
 */
export type UiState =
  | 'running' | 'reviewing' | 'needs_you' | 'delivery_ready' | 'plan_pending'
  | 'blocked' | 'failed' | 'no_signal' | 'idle' | 'unknown'

/** Forma do ícone: estado nunca é só cor (regra 4 do plano). */
export type StateIcon = 'play' | 'diamond' | 'clock' | 'blocked' | 'failed' | 'signal-off' | 'idle' | 'dash'

/** Família de cor: dá a classe `ui-state--{tone}` e aponta para `--color-state-{tone}`. */
export type StateTone = 'running' | 'review' | 'needs-you' | 'blocked' | 'idle'

export interface StateMeta {
  label: string
  tone: StateTone
  /** Token semântico da cor do texto e do ícone. */
  token: SemanticColorToken
  icon: StateIcon
  /** Caractere equivalente ao ícone, para onde não cabe SVG (texto da cena). */
  glyph: string
}

const tones: Record<StateTone, SemanticColorToken> = {
  running: 'stateRunning', review: 'stateReview', 'needs-you': 'stateNeedsYou', blocked: 'stateBlocked', idle: 'stateIdle'
}
const meta = (label: string, tone: StateTone, icon: StateIcon, glyph: string): StateMeta => ({ label, tone, token: tones[tone], icon, glyph })

/** Um estado, um rótulo, uma cor e um ícone: o mesmo no selo, na etiqueta da cena e no rodapé. */
export const stateMeta: Record<UiState, StateMeta> = {
  running: meta(STAGE_NAMES.doing, 'running', 'play', '▶'),
  reviewing: meta(STAGE_NAMES.review, 'review', 'diamond', '◆'),
  needs_you: meta(STAGE_NAMES.needsYou, 'needs-you', 'clock', '◷'),
  delivery_ready: meta('Entrega pronta', 'needs-you', 'clock', '◷'),
  plan_pending: meta('Plano pendente', 'needs-you', 'clock', '◷'),
  blocked: meta('Bloqueado', 'blocked', 'blocked', '⊘'),
  failed: meta('Falhou', 'blocked', 'failed', '×'),
  no_signal: meta('Sem sinal', 'idle', 'signal-off', '◌'),
  idle: meta('Ocioso', 'idle', 'idle', '○'),
  // Sem cor própria: usa a de ocioso, e o texto diz que o estado não é conhecido.
  unknown: meta('desconhecido', 'idle', 'dash', '–')
}

export const uiStates = Object.keys(stateMeta) as UiState[]
