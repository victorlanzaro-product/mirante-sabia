/** Animais do cerrado que ocupam as mesas do Escritório. O Mirante é sempre o sabiá-laranjeira. */
export const OFFICE_ANIMALS = ['capivara', 'arara-azul', 'onca-pintada', 'tucano', 'tamandua', 'tatu-bola', 'coruja', 'mico-leao-dourado', 'lontra', 'papagaio', 'jabuti'] as const

export type OfficeAnimal = (typeof OFFICE_ANIMALS)[number]

export const OFFICE_ANIMAL_LABELS: Record<OfficeAnimal, string> = {
  capivara: 'Capivara',
  'arara-azul': 'Arara-azul',
  'onca-pintada': 'Onça-pintada',
  tucano: 'Tucano',
  tamandua: 'Tamanduá',
  'tatu-bola': 'Tatu-bola',
  coruja: 'Coruja',
  'mico-leao-dourado': 'Mico-leão-dourado',
  lontra: 'Lontra',
  papagaio: 'Papagaio',
  jabuti: 'Jabuti'
}

export const isOfficeAnimal = (value: unknown): value is OfficeAnimal =>
  typeof value === 'string' && (OFFICE_ANIMALS as readonly string[]).includes(value)

/** Maior número de mesa aceito num pedido de criação. */
export const MAX_OFFICE_SEAT = 63
export const isOfficeSeat = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_OFFICE_SEAT
