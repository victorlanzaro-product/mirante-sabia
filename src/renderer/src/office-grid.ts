/**
 * Planta procedural do Escritório, em coordenadas lógicas inteiras (pixels de cena, antes do zoom).
 *
 * Geometria fixa e independente da quantidade de mesas: a mesa `seat` sempre cai no mesmo
 * ponto. Por isso o layout para N+1 mantém as N primeiras posições, inclusive quando a faixa
 * muda; o que muda com a faixa é só `bounds`, `band` e `needsMinimap`.
 */

/** Módulo de uma mesa: mesa + animal + etiqueta cabem em 64x56. */
export const DESK_W = 64
export const DESK_H = 56
/** Ilha = 2x2 mesas encostadas (as células do módulo já trazem o respiro). */
export const ISLAND_COLS = 2
export const ISLAND_SEATS = 4
export const ISLAND_W = DESK_W * ISLAND_COLS // 128
export const ISLAND_H = DESK_H * 2 // 112
/** Corredor entre ilhas da mesma ala: largura de uma pessoa de pé. */
export const ISLAND_GAP = 16
/** Corredor entre alas. */
export const WING_GAP = 32
/** Margem da cena e respiro entre o posto do Maestro e a primeira ala. */
export const MARGIN = 16
/** Uma ala é uma fileira de 3 ilhas (12 mesas); alas se dispõem em 2 colunas. */
export const ISLANDS_PER_WING = 3
export const WING_COLS = 2

const WING_W = ISLANDS_PER_WING * ISLAND_W + (ISLANDS_PER_WING - 1) * ISLAND_GAP // 416
const WING_H = ISLAND_H
const MAESTRO_Y = MARGIN
const GRID_TOP = MAESTRO_Y + DESK_H + ISLAND_GAP // 88

export type OfficeBand = 'ilha-1' | 'ilhas-2' | 'ilhas-3' | 'duas-alas' | 'alas' | 'panoramica'

export interface OfficeDesk { seat: number; x: number; y: number; island: number; wing: number }
export interface OfficeLayout {
  desks: OfficeDesk[]
  /** Canto superior esquerdo do módulo 64x56 do Maestro, em pé, acima da grade. */
  maestroPost: { x: number; y: number }
  bounds: { w: number; h: number }
  band: OfficeBand
  needsMinimap: boolean
}

export function bandFor(seatCount: number): OfficeBand {
  if (seatCount <= 4) return 'ilha-1'
  if (seatCount <= 8) return 'ilhas-2'
  if (seatCount <= 12) return 'ilhas-3'
  if (seatCount <= 24) return 'duas-alas'
  if (seatCount <= 50) return 'alas'
  return 'panoramica'
}

function islandOrigin(island: number): { x: number; y: number; wing: number } {
  const wing = Math.floor(island / ISLANDS_PER_WING)
  const inWing = island % ISLANDS_PER_WING
  const wingCol = wing % WING_COLS
  const wingRow = Math.floor(wing / WING_COLS)
  return {
    wing,
    x: MARGIN + wingCol * (WING_W + WING_GAP) + inWing * (ISLAND_W + ISLAND_GAP),
    y: GRID_TOP + wingRow * (WING_H + WING_GAP)
  }
}

/**
 * `seatCount` é o número de mesas a desenhar (maior seat + 1, ver `officeRoster`).
 * Ordem dentro da ilha: esquerda-direita, depois a fileira de baixo. Ilhas e alas
 * enchem na mesma ordem. Bounds cobrem as ilhas inteiras ocupadas (não só as mesas
 * usadas), mais o posto do Maestro e a margem. Acima de 50 a fórmula continua
 * (mais alas em linhas), com faixa `panoramica`.
 */
export function layoutOffice(seatCount: number): OfficeLayout {
  const count = Number.isFinite(seatCount) ? Math.max(0, Math.floor(seatCount)) : 0
  const desks: OfficeDesk[] = []
  for (let seat = 0; seat < count; seat++) {
    const island = Math.floor(seat / ISLAND_SEATS)
    const slot = seat % ISLAND_SEATS
    const origin = islandOrigin(island)
    desks.push({
      seat, island, wing: origin.wing,
      x: origin.x + (slot % ISLAND_COLS) * DESK_W,
      y: origin.y + Math.floor(slot / ISLAND_COLS) * DESK_H
    })
  }
  let right = MARGIN + DESK_W
  let bottom = MAESTRO_Y + DESK_H
  const islands = Math.ceil(count / ISLAND_SEATS)
  for (let island = 0; island < islands; island++) {
    const origin = islandOrigin(island)
    right = Math.max(right, origin.x + ISLAND_W)
    bottom = Math.max(bottom, origin.y + ISLAND_H)
  }
  const band = bandFor(count)
  return {
    desks,
    maestroPost: { x: MARGIN, y: MAESTRO_Y },
    bounds: { w: right + MARGIN, h: bottom + MARGIN },
    band,
    needsMinimap: band === 'alas' || band === 'panoramica'
  }
}
