import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FlorestaFundo, pintaObjetos } from '../../src/renderer/src/cerrado/FlorestaFundo'
import { caixaDoObjeto, CORES, mapaDaFloresta, OBJETOS, PONTO, type NomeDoObjeto } from '../../src/renderer/src/cerrado/floresta-mapa'
import { posicoesDaFloresta } from '../../src/renderer/src/cerrado/floresta-posicoes'
import { MesaDaFloresta, NotebookDaFloresta } from '../../src/renderer/src/cerrado/MesaDaFloresta'

const PALCOS = [[980, 541], [1024, 561], [1440, 761], [1920, 941]] as const
const pasta = join(process.cwd(), 'src/renderer/assets/cerrado/floresta')
const css = readFileSync(join(process.cwd(), 'src/renderer/src/cerrado/floresta.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('mapa da floresta', () => {
  it.each(PALCOS)('no palco de %i×%i o mesmo tamanho dá sempre o mesmo mapa', (w, h) => {
    const um = mapaDaFloresta(posicoesDaFloresta(w, h))
    const outro = mapaDaFloresta(posicoesDaFloresta(w, h))
    expect([um.largura, um.altura]).toEqual([Math.ceil(w / PONTO), Math.ceil(h / PONTO)])
    expect(um.pixels).toHaveLength(um.largura * um.altura * 4)
    expect(um.objetos).toEqual(outro.objetos)
    expect(Buffer.compare(Buffer.from(um.pixels.buffer), Buffer.from(outro.pixels.buffer))).toBe(0)
  })

  it.each(PALCOS)('no palco de %i×%i planta nenhuma entra num lugar, no Mirante ou num marco', (w, h) => {
    const p = posicoesDaFloresta(w, h)
    const { objetos } = mapaDaFloresta(p)
    const plantas = objetos.filter((o) => !o.marco)
    expect(plantas.length).toBeGreaterThanOrEqual(15)
    // A copa pode encostar 6 px na lateral de uma caixa: o fundo fica atrás e a placa é opaca.
    const invasoras = plantas.flatMap((o) => {
      const c = caixaDoObjeto(o)
      return [...p.clareiras, p.mirante, p.congresso, p.catedral]
        .filter((r) => c.x + 6 < r.x + r.w && c.x + c.w - 6 > r.x && c.y + 6 < r.y + r.h && c.y + c.h > r.y).map(() => `${o.nome} em ${o.x},${o.y}`)
    })
    expect(invasoras).toEqual([])
  })

  it('todo ponto do chão é opaco e o centro de cada lugar é terra', () => {
    const p = posicoesDaFloresta(1440, 761)
    const { pixels, largura } = mapaDaFloresta(p)
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) throw new Error(`ponto ${i} transparente`)
    const terras = [CORES.terra, CORES.terraClara, CORES.terraEscura].map((hex) => hex.slice(1))
    for (const c of p.clareiras) {
      const k = (Math.floor((c.y + 90) / PONTO) * largura + Math.floor((c.x + c.w / 2) / PONTO)) * 4
      expect(terras).toContain(Buffer.from(pixels.slice(k, k + 3)).toString('hex'))
    }
  })

  it('as dez imagens têm o tamanho que o mapa espera e a origem está anotada', () => {
    const nomes = Object.keys(OBJETOS) as NomeDoObjeto[]
    expect(readdirSync(pasta).filter((nome) => nome.endsWith('.png')).sort()).toEqual(nomes.map((nome) => `${nome}.png`).sort())
    for (const nome of nomes) {
      const png = readFileSync(join(pasta, `${nome}.png`))
      expect({ nome, w: png.readUInt32BE(16), h: png.readUInt32BE(20) }).toEqual({ nome, ...OBJETOS[nome] })
    }
    expect(existsSync(join(pasta, 'ORIGEM.md'))).toBe(true)
  })
})

describe('fundo da floresta', () => {
  it('fica fora da leitura de tela, não recebe clique e já nasce com a cor da mata', () => {
    const html = renderToStaticMarkup(createElement(FlorestaFundo, { largura: 1440, altura: 761 }))
    expect(html).toMatch(/^<canvas class="cz-floresta-fundo" aria-hidden="true"/)
    expect(html).toContain(`background-color:${CORES.mata}`)
    expect(css).toMatch(/\.cz-floresta-fundo \{[^}]*pointer-events: none/)
  })

  it('imagem que não carregou fica de fora e as outras são desenhadas', () => {
    const mapa = mapaDaFloresta(posicoesDaFloresta(1024, 561))
    const desenhadas: unknown[] = []
    const tela = { fillStyle: '', filter: 'none', fillRect: () => {}, drawImage: (imagem: unknown) => { desenhadas.push(imagem) } }
    const imagens = Object.fromEntries(Object.keys(OBJETOS).filter((nome) => nome !== 'ipe').map((nome) => [nome, nome])) as never
    pintaObjetos(tela as never, mapa, imagens)
    expect(desenhadas).toEqual(mapa.objetos.map((o) => o.nome).filter((nome) => nome !== 'ipe'))
    pintaObjetos(tela as never, mapa, {})
    expect(tela.filter).toBe('none')
  })

  it('nada no estilo da floresta se mexe', () => {
    expect(css).not.toMatch(/animation|transition|@keyframes/)
  })
})

describe('mesa da floresta', () => {
  it('a tela só acende quando há trabalho', () => {
    const linhas = (html: string) => html.match(/<g /g)?.length ?? 0
    expect(linhas(renderToStaticMarkup(createElement(NotebookDaFloresta)))).toBe(0)
    expect(linhas(renderToStaticMarkup(createElement(NotebookDaFloresta, { aceso: true })))).toBe(1)
    expect(renderToStaticMarkup(createElement(NotebookDaFloresta, { aceso: true, fatigue: 'slumped' }))).toContain('opacity="0.4"')
    expect(renderToStaticMarkup(createElement(MesaDaFloresta))).toContain('aria-hidden="true"')
  })
})
