import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/src/App'
import { APP_PREFERENCES_STORAGE_KEY } from '../../src/renderer/src/app-preferences'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'

const storage = (values = new Map<string, string>()) => ({ getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } })

afterEach(() => vi.unstubAllGlobals())

describe('demonstração no navegador', () => {
  it('mostra a faixa de dados fictícios e esconde as boas-vindas de instalação', () => {
    vi.stubGlobal('window', { location: { search: '?demo=12', hash: '' }, localStorage: storage() })
    const html = renderToStaticMarkup(createElement(App))
    expect(html).toContain('Demonstração com dados fictícios. Nada é executado.')
    expect(html).not.toContain('Oi! Eu sou o Mirante')
  })

  it('a demo Ipê também leva a faixa e não abre as boas-vindas de instalação', () => {
    vi.stubGlobal('window', { location: { search: '?demo=ipe', hash: '' }, localStorage: storage(new Map([[APP_PREFERENCES_STORAGE_KEY, JSON.stringify({ language: 'pt-BR' })]])) })
    const html = renderToStaticMarkup(createElement(App))
    expect(html).toContain('Demonstração com dados fictícios. Nada é executado.')
    expect(html).not.toContain('Oi! Eu sou o Mirante')
  })

  it('os agentes da demo 12 usam os nomes dos animais', () => {
    const names = Object.values(projectEvents(createDemoOfficeEvents(12)).agents).map((agent) => agent.name)
    expect(names).toContain('Capivara')
    expect(names).toContain('Tucano')
    expect(names.join(' ')).not.toMatch(/Especialista \d|Revisor \d/)
  })
})
