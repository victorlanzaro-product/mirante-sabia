import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync('src/renderer/src/cerrado/cerrado.css', 'utf8')
const rule = (selector: string) => css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? ''

it('focar um item da conversa não empurra o cabeçalho para fora da janela', () => {
  expect(rule('.cz.cz')).toContain('overflow: clip')
  expect(rule('.cz-center-scroll')).toContain('position: relative')
})

it('os botões da permissão ficam à vista mesmo com comando longo', () => {
  expect(rule('.cz-permission .cz-actions')).toContain('position: sticky')
})
