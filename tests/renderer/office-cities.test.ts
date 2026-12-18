import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES, normalizeAppPreferences } from '../../src/renderer/src/app-preferences'
import { miranteSprite, spriteForPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { OfficeScene, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { DEFAULT_OFFICE_CITY, isOfficeCityId, OFFICE_CITIES, officeCity, type OfficeCityId } from '../../src/renderer/src/cerrado/office-cities'
import { OfficeWindowView } from '../../src/renderer/src/cerrado/OfficeWindowView'

const seat = (agentId: string, mirante: boolean, index: number): SceneSeat => {
  const animal = mirante ? 'mirante' : 'capivara'
  const member: CastMember = { agentId, animal, sprite: mirante ? miranteSprite : spriteForPose(animal, 'trabalhando'), mirante, seat: index }
  return { member, name: mirante ? 'Mirante' : 'Capivara', state: 'running' }
}
const seats = [seat('m1', true, 0), seat('a1', false, 1)]

const renderView = (city: OfficeCityId) => renderToStaticMarkup(createElement('svg', null, createElement(OfficeWindowView, { city })))

describe('cidades da janela do Escritório', () => {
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

  it.each([
    ['brasilia', 'cz-ipe-petals'],
    ['rio-de-janeiro', 'cz-bondinho'],
    ['sao-paulo', 'cz-drizzle'],
    ['salvador', 'cz-farol-light']
  ] as const)('desenha %s recortado pelo vidro da janela', (city, marker) => {
    const html = renderView(city)
    expect(html).toContain(`data-city="${city}"`)
    expect(html).toContain('clip-path="url(#cz-window-glass)"')
    expect(html).toContain(marker)
    expect(html).toContain(`url(#cz-sky-`)
  })

  it('cada cidade tem uma vista diferente', () => {
    const views = OFFICE_CITIES.map((city) => renderView(city.id).replace(/data-city="[^"]+"/, ''))
    expect(new Set(views).size).toBe(OFFICE_CITIES.length)
  })

  it('o Escritório mostra a cidade escolhida e o seletor no painel do topo', () => {
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {}, city: 'salvador', onChangeCity: () => {} }))
    expect(html).toContain('data-city="salvador"')
    expect(html).toContain('aria-label="Cidade vista pela janela do Escritório"')
    for (const city of OFFICE_CITIES) expect(html).toContain(`>${city.name} · ${city.uf}</option>`)
    expect(html).toMatch(/<option value="salvador" selected="">/)
  })

  it('sem quem troque a cidade, ou na versão compacta, não mostra o seletor e usa Brasília por padrão', () => {
    const plain = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(plain).toContain('data-city="brasilia"')
    expect(plain).not.toContain('cz-office-city')
    const compact = renderToStaticMarkup(createElement(OfficeScene, { seats, compact: true, onSelect: () => {}, city: 'rio-de-janeiro', onChangeCity: () => {} }))
    expect(compact).toContain('data-city="rio-de-janeiro"')
    expect(compact).not.toContain('cz-office-city')
  })
})
