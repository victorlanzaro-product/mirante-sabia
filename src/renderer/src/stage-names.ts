export const STAGE_NAMES = {
  queue: 'Na fila',
  doing: 'Trabalhando',
  review: 'Revisando',
  needsYou: 'Esperando você',
  done: 'Entregue'
} as const

export type StageId = keyof typeof STAGE_NAMES
