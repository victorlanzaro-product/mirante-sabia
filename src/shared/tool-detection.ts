import type { ProviderId } from './domain'

export type ToolProvider = Extract<ProviderId, 'codex-cli' | 'claude-code'>
export type ToolState = 'missing' | 'signed_out' | 'incompatible' | 'error' | 'ready'

/** Resultado da detecção de uma ferramenta; `nextAction` já vem em português e é acionável. */
export interface ToolDetection {
  provider: ToolProvider
  state: ToolState
  executablePath?: string
  version?: string
  /** ISO 8601 da última verificação. */
  checkedAt: string
  detail?: string
  nextAction: string
}
