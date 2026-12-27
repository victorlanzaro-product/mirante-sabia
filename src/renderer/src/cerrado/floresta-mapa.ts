import { alturaDaVia, type Caixa, type PosicoesDaFloresta } from './floresta-posicoes'

/**
 * Mapa da floresta em pixels: terra, lago, vias, clareiras e o lugar das plantas.
 * Função pura e sem sorteio de verdade: o mesmo tamanho dá sempre o mesmo mapa.
 * Cada ponto do mapa vale 2×2 pixels da tela.
 */
export const PONTO = 2

/** Tamanho de cada imagem, em pontos do mapa. */
export const OBJETOS = {
  ipe: { w: 62, h: 68 }, buriti: { w: 50, h: 72 }, pequi: { w: 60, h: 62 }, cupim: { w: 30, h: 23 }, pedras: { w: 36, h: 22 },
  capim: { w: 30, h: 21 }, congresso: { w: 80, h: 71 }, 'congresso-p': { w: 64, h: 56 }, catedral: { w: 42, h: 40 }, 'catedral-p': { w: 30, h: 28 }
} as const
export type NomeDoObjeto = keyof typeof OBJETOS

/** `x` é o meio e `y` a base do objeto, em pixels da tela. */
export interface ObjetoNoMapa { nome: NomeDoObjeto; x: number; y: number; marco: boolean }
export interface MapaDaFloresta {
  /** Em pontos. */
  largura: number
  altura: number
  /** RGBA, um ponto a cada quatro bytes. */
  pixels: Uint8ClampedArray<ArrayBuffer>
  /** Do fundo para a frente. */
  objetos: ObjetoNoMapa[]
}

export const CORES = {
  mataEscura: '#636331', mata: '#6b6a34', mataClara: '#747138', folha: '#817b40',
  via: '#d29b73', viaClara: '#dba981', viaBorda: '#94603f',
  terraEscura: '#b26a49', terra: '#bb7350', terraClara: '#c37c58', terraBorda: '#7d4a35',
  lagoFundo: '#2f6470', lago: '#37707b', lagoClaro: '#4a8791', areia: '#c9a272'
} as const

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const TINTA = Object.fromEntries(Object.entries(CORES).map(([nome, hex]) => [nome, rgb(hex)])) as Record<keyof typeof CORES, [number, number, number]>

function chuvisco(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0
  n = Math.imul(n ^ n >>> 13, 1274126177)
  return ((n ^ n >>> 16) >>> 0) / 2 ** 32
}

/** Manchas suaves de tamanho `escala`, entre 0 e 1. */
function mancha(x: number, y: number, escala: number): number {
  const px = x / escala, py = y / escala
  const a = Math.floor(px), b = Math.floor(py)
  const fx = px - a, fy = py - b
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  return (chuvisco(a, b) * (1 - u) + chuvisco(a + 1, b) * u) * (1 - v) + (chuvisco(a, b + 1) * (1 - u) + chuvisco(a + 1, b + 1) * u) * v
}

function sequencia(semente: number): () => number {
  let s = semente
  return () => {
    s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 | 0
    return (s >>> 0) / 2 ** 32
  }
}

const dist = (x: number, y: number) => Math.sqrt(x * x + y * y)

/** Distâncias em pixels da tela: negativo é dentro. */
function terreno(p: PosicoesDaFloresta) {
  const { largura: W, amplo, via, congresso, mirante } = p
  const cx = via.cx
  const praca = congresso.y + congresso.h
  const pracaW = congresso.w / 2 + 14, pracaH = amplo ? 17 : 13
  const pista = amplo ? 26 : 20, meiaPista = amplo ? 9 : 7, meiaVia = amplo ? 16 : 10
  const rx = amplo ? 96 : 89, ry = amplo ? 78 : 76
  const lugares = p.clareiras.map((c) => {
    const x = c.x + c.w / 2, y = c.y + c.h / 2 - 8, naVia = alturaDaVia(via, x)
    return { x, y, de: Math.min(y + 16, naVia), ate: Math.max(y + 16, naVia) }
  })
  const mx = mirante.x + mirante.w / 2, my = mirante.y + mirante.h / 2
  const mrx = amplo ? 112 : 92, mry = amplo ? 88 : 80, acesso = amplo ? 20 : 16

  const lago = (x: number, y: number) => {
    const u = Math.abs(x - cx) / (W / 2)
    return y - ((amplo ? 26 : 6) + (amplo ? 112 : 62) * Math.max(0, (u - 0.22) / 0.78) ** 1.5 + (mancha(x, 3, 60) - 0.5) * (amplo ? 30 : 18))
  }
  /** Eixo curvo, as duas pistas do Eixo Monumental e a praça. `naVia` é a altura da via nesta coluna. */
  const eixo = (x: number, y: number, naVia: number) => {
    const a = Math.abs(x - cx)
    let d = a < via.alcance + 118 ? Math.abs(y - naVia) * 0.96 - meiaVia : 1e9
    if (y > praca - 8) d = Math.min(d, Math.abs(a - pista) - meiaPista)
    return Math.min(d, Math.max(a - pracaW, Math.abs(y - praca + 6) - pracaH))
  }
  const clareira = (x: number, y: number) => {
    let d = (dist((x - mx) / mrx, (y - my) / mry) - 1) * 85
    for (const c of lugares) {
      d = Math.min(d, (dist((x - c.x) / rx, (y - c.y) / ry) - 1) * 80)
      if (y > c.de && y < c.ate) d = Math.min(d, Math.abs(x - c.x) - acesso)
    }
    return d
  }
  return { lago, eixo, clareira }
}

function pintaChao(p: PosicoesDaFloresta, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const { lago, eixo, clareira } = terreno(p)
  const pixels = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w; i++) {
    const x = i * PONTO, naVia = alturaDaVia(p.via, x), margem = lago(x, 0)
    for (let j = 0; j < h; j++) {
      const y = j * PONTO, r = chuvisco(i, j)
      const n = (mancha(i, j, 7) - 0.5) * 9 + (mancha(i + 99, j, 3) - 0.5) * 4
      const e = eixo(x, y, naVia) + n * 0.35
      let cor: [number, number, number]
      if (e < 0) cor = e > -2 ? TINTA.viaBorda : r >= 0.02 && mancha(i, j, 14) > 0.55 ? TINTA.viaClara : TINTA.via
      else {
        const d = clareira(x, y) + n, l = margem + y
        if (d < 0) cor = d > -3 ? TINTA.terraBorda : d > -6 || r < 0.012 ? TINTA.terraEscura : mancha(i, j, 18) > 0.62 ? TINTA.terraClara : TINTA.terra
        else if (l < 0) cor = l > -4 || mancha(i * 0.35, j * 2.2, 6) > 0.76 ? TINTA.lagoClaro : mancha(i, j, 24) > 0.5 ? TINTA.lago : TINTA.lagoFundo
        else if (l < 7) cor = TINTA.areia
        else if (r < 0.018) cor = TINTA.folha
        else if (r > 0.985) cor = TINTA.mataEscura
        else {
          const m = mancha(i, j, 30) * 0.7 + mancha(i, j, 9) * 0.3
          cor = m < 0.36 ? TINTA.mataEscura : m < 0.6 ? TINTA.mata : TINTA.mataClara
        }
      }
      const k = (j * w + i) * 4
      pixels[k] = cor[0]; pixels[k + 1] = cor[1]; pixels[k + 2] = cor[2]; pixels[k + 3] = 255
    }
  }
  return pixels
}

/** Área que o objeto cobre na tela. */
export function caixaDoObjeto(o: ObjetoNoMapa): Caixa {
  const { w, h } = OBJETOS[o.nome]
  return { x: o.x - w, y: o.y - h * PONTO, w: w * PONTO, h: h * PONTO }
}

function planta(p: PosicoesDaFloresta): ObjetoNoMapa[] {
  const { largura: W, altura: H, amplo, via } = p
  const { lago, eixo, clareira } = terreno(p)
  const marco = (nome: NomeDoObjeto, c: Caixa): ObjetoNoMapa => ({ nome, x: c.x + c.w / 2, y: c.y + c.h, marco: true })
  const objetos = [marco(amplo ? 'congresso' : 'congresso-p', p.congresso), marco(amplo ? 'catedral' : 'catedral-p', p.catedral)]
  const folga = (c: Caixa): Caixa => ({ x: c.x - 6, y: c.y - 6, w: c.w + 12, h: c.h + 14 })
  const reservadas = [...p.clareiras, p.mirante, folga(p.congresso), folga(p.catedral), { x: via.cx - 112, y: H - 66, w: 224, h: 66 }]
  const sorteio = sequencia(20260421)

  const cabe = (o: ObjetoNoMapa, encosta: number) => {
    const { w, h } = OBJETOS[o.nome], c = caixaDoObjeto(o)
    if (o.y <= h * 1.5 || lago(o.x, o.y - 2) <= 16) return false
    if (reservadas.some((r) => c.x + encosta < r.x + r.w && c.x + c.w - encosta > r.x && c.y + encosta < r.y + r.h && c.y + c.h > r.y)) return false
    for (const lado of [-0.6, 0, 0.6]) {
      const x = o.x + w * lado, y = o.y - 4
      if (Math.min(eixo(x, y, alturaDaVia(via, x)), clareira(x, y)) <= 9) return false
    }
    return !objetos.some((q) => Math.abs(q.x - o.x) < (OBJETOS[q.nome].w + w) * 0.72 && Math.abs(q.y - o.y) < (OBJETOS[q.nome].h + h) * 0.6)
  }
  const espalha = (nomes: NomeDoObjeto[], quantos: number, encosta: number, onde: (x: number, y: number) => boolean) => {
    for (let tentativa = 0, postos = 0; tentativa < 4000 && postos < quantos; tentativa++) {
      const o: ObjetoNoMapa = { nome: nomes[Math.floor(sorteio() * nomes.length)], x: Math.round(sorteio() * W), y: Math.round(sorteio() * (H + 50)), marco: false }
      if (onde(o.x, o.y) && cabe(o, encosta)) { objetos.push(o); postos++ }
    }
  }
  const borda = (x: number, y: number) => x < W * 0.07 || x > W * 0.93 || y > H * 0.9 || y < H * 0.3
  // A mata acompanha a área: numa tela grande não sobra campo vazio.
  const area = Math.min(2.2, Math.max(1, W * H / (amplo ? 1440 * 761 : 1024 * 561)))
  const q = (n: number) => Math.round(n * area)
  espalha(['ipe'], q(amplo ? 7 : 5), 6, borda)
  espalha(['buriti'], q(amplo ? 9 : 7), 6, (x, y) => borda(x, y) || lago(x, y) < 70)
  espalha(['pequi'], q(amplo ? 10 : 7), 6, borda)
  espalha(['cupim', 'pedras'], q(amplo ? 7 : 4), 0, () => true)
  espalha(['capim'], q(amplo ? 16 : 9), 0, () => true)
  return objetos.sort((a, b) => a.y - b.y)
}

export function mapaDaFloresta(p: PosicoesDaFloresta): MapaDaFloresta {
  const largura = Math.ceil(p.largura / PONTO), altura = Math.ceil(p.altura / PONTO)
  return { largura, altura, pixels: pintaChao(p, largura, altura), objetos: planta(p) }
}
