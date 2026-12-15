import type { ReactElement } from 'react'
import { stateMeta, type StateIcon, type UiState } from './state-meta'

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** Ícones de 16×16 em `currentColor`: a cor vem da classe do estado, a forma distingue sem depender dela. */
const icons: Record<StateIcon, ReactElement> = {
  play: <path d="M4.5 2.75v10.5L13 8z" fill="currentColor" />,
  diamond: <path d="M8 1.75 14.25 8 8 14.25 1.75 8z" fill="currentColor" />,
  clock: <><circle cx="8" cy="8" r="6" {...stroke} /><path d="M8 4.75V8l2.25 1.5" {...stroke} /></>,
  blocked: <><circle cx="8" cy="8" r="6" {...stroke} /><path d="M3.9 12.1 12.1 3.9" {...stroke} /></>,
  failed: <><circle cx="8" cy="8" r="6" {...stroke} /><path d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8" {...stroke} /></>,
  'signal-off': <circle cx="8" cy="8" r="5.5" {...stroke} strokeDasharray="2.2 2.2" />,
  idle: <circle cx="8" cy="8" r="4.5" {...stroke} />,
  dash: <path d="M4 8h8" {...stroke} />
}

export function StateIconGlyph({ icon }: { icon: StateIcon }) {
  return <svg className="ui-state-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">{icons[icon]}</svg>
}

export interface StateBadgeProps {
  state: UiState
  /** Classe extra do contexto (ex.: `ade-state`). */
  className?: string
}

/** Selo de estado: ícone + texto, cor do estado, e o rótulo como nome acessível. */
export function StateBadge({ state, className }: StateBadgeProps) {
  const meta = stateMeta[state]
  return <span className={`ui-state-badge ui-state--${meta.tone}${className ? ` ${className}` : ''}`} data-state={state} role="img" aria-label={meta.label}>
    <StateIconGlyph icon={meta.icon} /><span className="ui-state-label">{meta.label}</span>
  </span>
}
