import type { UiState } from '../ui'

export const OFFICE_IDLE_CTA_TEXT = 'Me diga o que você precisa'
export const OFFICE_IDLE_CTA_SUBTITLE = 'Começar conversa com o Maestro'

const IDLE_STATES: ReadonlySet<UiState> = new Set<UiState>(['idle', 'unknown'])

export function findMaestroSeat<T extends { member: { maestro: boolean } }>(seats: readonly T[]): T | undefined {
  return seats.find((seat) => seat.member.maestro)
}

/**
 * Retorna true somente quando há um Maestro no Escritório e todos os assentos
 * estão ociosos (`idle` ou `unknown`) — sem trabalho ativo, revisão,
 * pendência, bloqueio ou agente sem sinal (`no_signal`).
 */
export function isOfficeIdle(seats: readonly { member: { maestro: boolean }; state: UiState }[]): boolean {
  if (seats.length === 0) return false
  if (!findMaestroSeat(seats)) return false
  return seats.every((seat) => IDLE_STATES.has(seat.state))
}
