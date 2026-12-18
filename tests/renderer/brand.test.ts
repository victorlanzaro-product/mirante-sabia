import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi, afterEach } from 'vitest'
import { App } from '../../src/renderer/src/App'

afterEach(() => { vi.unstubAllGlobals() })

it.each([16, 32, 64, 512])('distribui o PNG do sabiá em %i px sem reamostragem', size => {
  const png = readFileSync(`src/brand/sabia-${size}.png`)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size])
})

it('identifica o app no primeiro quadro sem depender do carregamento da imagem', () => {
  vi.stubGlobal('window', { location: { search: '', hash: '' } })
  const html = renderToStaticMarkup(createElement(App))
  expect(html).toContain('<h1>Mirante Sabiá</h1>')
  expect(html).toMatch(/class="cz-brand">.*?<img [^>]*alt=""/)
})
