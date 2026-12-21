import { describe, expect, it } from 'vitest'
import { diferenca } from '../../scripts/comparar-telas.cjs'

describe('comparar-telas · diferenca', () => {
  it('retorna zero para imagens iguais', () => {
    const image = new Uint8Array(16)
    expect(diferenca(image, image, 2, 2)).toEqual({ pixels: 0, percentual: 0 })
  })

  it('conta um pixel e retorna a fração da imagem', () => {
    const before = new Uint8Array(16)
    const after = new Uint8Array(16)
    after[8] = 8
    expect(diferenca(before, after, 2, 2)).toEqual({ pixels: 1, percentual: 1 / 4 })
  })

  it('ignora diferenças até a tolerância por canal', () => {
    const before = new Uint8Array(4)
    const after = new Uint8Array([2, 0, 0, 0])
    expect(diferenca(before, after, 1, 1, 2).pixels).toBe(0)
    after[0] = 3
    expect(diferenca(before, after, 1, 1, 2).pixels).toBe(1)
  })

  it('falha com mensagem clara se os bitmaps não correspondem às dimensões', () => {
    expect(() => diferenca(new Uint8Array(4), new Uint8Array(8), 1, 1)).toThrow(/Tamanhos de bitmap incompatíveis/)
  })
})
