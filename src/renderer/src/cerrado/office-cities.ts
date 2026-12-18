/** Cidades que podem aparecer na janela panorâmica do Escritório. A ordem é a do seletor. */
export type OfficeCityId = 'brasilia' | 'rio-de-janeiro' | 'sao-paulo' | 'salvador'

export interface OfficeCity {
  id: OfficeCityId
  name: string
  uf: string
}

export const OFFICE_CITIES: readonly OfficeCity[] = [
  { id: 'brasilia', name: 'Brasília', uf: 'DF' },
  { id: 'rio-de-janeiro', name: 'Rio de Janeiro', uf: 'RJ' },
  { id: 'sao-paulo', name: 'São Paulo', uf: 'SP' },
  { id: 'salvador', name: 'Salvador', uf: 'BA' }
]

export const DEFAULT_OFFICE_CITY: OfficeCityId = 'brasilia'

export function isOfficeCityId(value: unknown): value is OfficeCityId {
  return OFFICE_CITIES.some((city) => city.id === value)
}

export function officeCity(id: OfficeCityId): OfficeCity {
  return OFFICE_CITIES.find((city) => city.id === id) ?? OFFICE_CITIES[0]
}
