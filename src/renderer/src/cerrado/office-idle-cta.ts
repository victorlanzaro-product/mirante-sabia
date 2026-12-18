import type { UiState } from '../ui'

export const OFFICE_IDLE_CTA_TEXT = 'Me diga o que você precisa'
export const OFFICE_IDLE_CTA_SUBTITLE = 'Começar conversa com o Mirante'

const IDLE_STATES: ReadonlySet<UiState> = new Set<UiState>(['idle', 'unknown'])

export function findMiranteSeat<T extends { member: { mirante: boolean } }>(seats: readonly T[]): T | undefined {
  return seats.find((seat) => seat.member.mirante)
}

/**
 * Retorna true somente quando há um Mirante no Escritório e todos os assentos
 * estão ociosos (`idle` ou `unknown`) — sem trabalho ativo, revisão,
 * pendência, bloqueio ou agente sem sinal (`no_signal`).
 */
export function isOfficeIdle(seats: readonly { member: { mirante: boolean }; state: UiState }[]): boolean {
  if (seats.length === 0) return false
  if (!findMiranteSeat(seats)) return false
  return seats.every((seat) => IDLE_STATES.has(seat.state))
}
