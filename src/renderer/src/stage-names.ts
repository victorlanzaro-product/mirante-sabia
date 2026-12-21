export const STAGE_NAMES = {
  queue: 'Na fila',
  doing: 'Trabalhando',
  review: 'Revisando',
  needsYou: 'Esperando você',
  done: 'Entregue'
} as const

export type StageId = keyof typeof STAGE_NAMES

/** O mesmo nome no meio de uma frase ou de uma contagem: "2 trabalhando". */
export const stageInSentence = (stage: StageId): string => STAGE_NAMES[stage].toLowerCase()
