import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES, normalizeAppPreferences } from '../../src/renderer/src/app-preferences'
import { miranteSprite, spriteForPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { OfficeScene, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { DEFAULT_OFFICE_CITY, isOfficeCityId, OFFICE_CITIES, officeCity } from '../../src/renderer/src/cerrado/office-cities'

const seat = (agentId: string, mirante: boolean, index: number): SceneSeat => {
  const animal = mirante ? 'mirante' : 'capivara'
  const member: CastMember = { agentId, animal, sprite: mirante ? miranteSprite : spriteForPose(animal, 'trabalhando'), mirante, seat: index }
  return { member, name: mirante ? 'Mirante' : 'Capivara', state: 'running' }
}
const seats = [seat('m1', true, 0), seat('a1', false, 1)]

describe('cidade guardada nas preferências', () => {
  it('tem Brasília como padrão e ids únicos', () => {
    expect(DEFAULT_OFFICE_CITY).toBe('brasilia')
    expect(OFFICE_CITIES.map((city) => city.id)).toEqual(['brasilia', 'rio-de-janeiro', 'sao-paulo', 'salvador'])
    expect(new Set(OFFICE_CITIES.map((city) => city.id)).size).toBe(OFFICE_CITIES.length)
    expect(isOfficeCityId('salvador')).toBe(true)
    expect(isOfficeCityId('recife')).toBe(false)
    expect(officeCity('sao-paulo')).toMatchObject({ name: 'São Paulo', uf: 'SP' })
  })

  it('guarda a cidade nas preferências e volta para Brasília com valor antigo ou inválido', () => {
    expect(DEFAULT_APP_PREFERENCES.officeCity).toBe('brasilia')
    expect(normalizeAppPreferences({}).officeCity).toBe('brasilia')
    expect(normalizeAppPreferences({ officeCity: 'recife' }).officeCity).toBe('brasilia')
    expect(normalizeAppPreferences({ officeCity: 'rio-de-janeiro' }).officeCity).toBe('rio-de-janeiro')
  })

  it('o Escritório mostra o seletor no painel do topo', () => {
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {}, city: 'salvador', onChangeCity: () => {} }))
    expect(html).toContain('aria-label="Cidade vista pela janela do Escritório"')
    for (const city of OFFICE_CITIES) expect(html).toContain(`>${city.name} · ${city.uf}</option>`)
    expect(html).toMatch(/<option value="salvador" selected="">/)
  })

  it('sem quem troque a cidade não mostra o seletor', () => {
    const plain = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(plain).not.toContain('cz-office-city')
  })
})
