/** Cidades aceitas na preferência guardada. O Escritório não mostra mais o seletor. */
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
