import { describe, expect, it } from 'vitest'
import { CAIXA_DO_LUGAR, caixasDaFloresta, estiloDaCaixa, LUGARES_POR_CLAREIRA, PALCO_MINIMO, posicoesDaFloresta, rolagemPara, type Caixa } from '../../src/renderer/src/cerrado/floresta-posicoes'

/** Janela e barras do app acima do palco: topo, abas de projeto e resumo do Escritório. Na tela larga as abas sobem para o topo. */
const JANELAS = [[980, 680, 139], [1024, 700, 139], [1440, 900, 139], [1920, 1080, 139], [1920, 1080, 97]] as const

const cruza = (a: Caixa, b: Caixa) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

function problemas(largura: number, altura: number): string[] {
  const p = posicoesDaFloresta(largura, altura)
  const caixas = caixasDaFloresta(p)
  const erros = caixas.filter(([, c]) => c.x < 0 || c.y < 0 || c.x + c.w > p.largura || c.y + c.h > p.altura).map(([nome]) => `${nome} sai do palco`)
  caixas.forEach(([nome, caixa], i) => caixas.slice(i + 1).forEach(([outro, outra]) => { if (cruza(caixa, outra)) erros.push(`${nome} encosta em ${outro}`) }))
  return erros
}

describe('posições da floresta', () => {
  it.each(JANELAS)('na janela de %i×%i, com %i px de barras, nada sai do palco nem se sobrepõe', (w, h, barras) => {
    const p = posicoesDaFloresta(w, h - barras)
    expect([p.largura, p.altura]).toEqual([w, h - barras])
    expect(p.clareiras).toHaveLength(LUGARES_POR_CLAREIRA)
    expect(caixasDaFloresta(p)).toHaveLength(LUGARES_POR_CLAREIRA + 5)
    expect(problemas(w, h - barras)).toEqual([])
  })

  it('também cabe na janela mínima com a barra de título do Mac', () => {
    expect(problemas(980, 513)).toEqual([])
  })

  it('continua sem sobreposição em qualquer tamanho entre a janela mínima e uma tela 4K', () => {
    const erros: string[] = []
    for (let w = PALCO_MINIMO.w; w <= 3840; w += w < 1500 ? 13 : 97) {
      for (let h = PALCO_MINIMO.h; h <= 2021; h += h < 800 ? 11 : 83) {
        const lista = problemas(w, h)
        if (lista.length) erros.push(`${w}×${h}: ${lista.join(', ')}`)
      }
    }
    expect(erros).toEqual([])
  })

  it('abaixo do mínimo guarda o desenho mínimo, para a cena rolar em vez de se espremer', () => {
    expect(posicoesDaFloresta(600, 300)).toEqual(posicoesDaFloresta(PALCO_MINIMO.w, PALCO_MINIMO.h))
    expect(posicoesDaFloresta(0, 0)).toEqual(posicoesDaFloresta(PALCO_MINIMO.w, PALCO_MINIMO.h))
    expect(posicoesDaFloresta(Number.NaN, Number.NaN)).toEqual(posicoesDaFloresta(PALCO_MINIMO.w, PALCO_MINIMO.h))
  })

  it('os lugares seguem a ordem das mesas e a caixa vira estilo sem conta', () => {
    const { clareiras } = posicoesDaFloresta(1440, 761)
    const colunas = clareiras.map((c) => c.x)
    expect(colunas.slice(0, 4)).toEqual([...colunas.slice(0, 4)].sort((a, b) => a - b))
    expect(colunas.slice(4)).toEqual(colunas.slice(0, 4))
    for (let i = 0; i < 4; i++) expect(clareiras[i + 4].y).toBeGreaterThan(clareiras[i].y + clareiras[i].h)
    expect(estiloDaCaixa(clareiras[0])).toEqual({ left: clareiras[0].x, top: clareiras[0].y, width: CAIXA_DO_LUGAR.w, height: CAIXA_DO_LUGAR.h })
  })

  it.each([[980, 541], [1024, 561]])('com o painel aberto em %i×%i, a rolagem deixa cada um dos oito lugares inteiro à vista', (w, h) => {
    const vista = { left: 0, top: 0, w: Math.round(w - w * 0.4 - 24), h }
    const planta = posicoesDaFloresta(vista.w, h)
    for (const caixa of [...planta.clareiras, planta.mirante]) {
      const { left, top } = rolagemPara(caixa, vista, planta)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(left + vista.w).toBeLessThanOrEqual(planta.largura)
      expect(caixa.x).toBeGreaterThanOrEqual(left)
      expect(caixa.x + caixa.w).toBeLessThanOrEqual(left + vista.w)
      expect(caixa.y).toBeGreaterThanOrEqual(top)
      expect(caixa.y + caixa.h).toBeLessThanOrEqual(top + h)
    }
  })

  it('quem já está à vista não move a planta', () => {
    const planta = posicoesDaFloresta(1440, 761)
    expect(rolagemPara(planta.clareiras[0], { left: 0, top: 0, w: 1036, h: 761 }, planta)).toEqual({ left: 0, top: 0 })
  })
})
