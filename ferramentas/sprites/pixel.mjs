// Biblioteca mínima de pixel art para os sprites do Escritório.
// Camadas de 64×64 com cores em hex; sombreamento e contorno automáticos dão a mesma
// "linguagem" a todo o elenco. PNG indexado escrito à mão (zlib do Node), sem dependências.
import { deflateSync } from 'node:zlib'

export const INK = '#1e1624'

/**
 * Transformação de desenho (escala + deslocamento) aplicada às coordenadas das primitivas.
 * Cada personagem é desenhado num espaço de projeto e depois ampliado para preencher o
 * quadro de 64 px; como a rasterização acontece já na escala final, o pixel fica limpo.
 */
let T = { s: 1, dx: 0, dy: 0 }
export function withTransform(t, fn) {
  const previous = T
  T = t
  try { return fn() } finally { T = previous }
}
export const scale = () => T.s
const mx = (x) => x * T.s + T.dx
const my = (y) => y * T.s + T.dy

export class Layer {
  constructor(w = 64, h = 64) {
    this.w = w
    this.h = h
    this.p = new Array(w * h).fill(null)
  }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h }
  get(x, y) { return this.inside(x, y) ? this.p[y * this.w + x] : null }
  /** Pixel cru, sem transformação. */
  px(x, y, c) {
    x = Math.round(x); y = Math.round(y)
    if (this.inside(x, y)) this.p[y * this.w + x] = c
    return this
  }
  /** Pixel de detalhe no espaço de projeto (continua 1 px depois de ampliado). */
  set(x, y, c) { return this.px(mx(x), my(y), c) }
  rect(x, y, w, h, c) {
    const x0 = Math.round(mx(x)), y0 = Math.round(my(y))
    const x1 = Math.max(x0 + 1, Math.round(mx(x + w))), y1 = Math.max(y0 + 1, Math.round(my(y + h)))
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) this.px(i, j, c)
    return this
  }
  /** Elipse cheia; `rot` em graus gira a elipse em torno do centro. */
  ellipse(cx, cy, rx, ry, c, rot = 0) {
    cx = mx(cx); cy = my(cy); rx *= T.s; ry *= T.s
    const a = (rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
    const r = Math.max(rx, ry) + 1
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx, dy = y - cy
        const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry
        if (u * u + v * v <= 1.0001) this.px(x, y, c)
      }
    }
    return this
  }
  /** Polígono cheio (centro do pixel, regra par-ímpar). */
  poly(points, c) {
    points = points.map(([x, y]) => [mx(x), my(y)])
    const ys = points.map((p) => p[1])
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const xs = []
      for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i], [x1, y1] = points[(i + 1) % points.length]
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0))
      }
      xs.sort((a, b) => a - b)
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) this.px(x, y, c)
    }
    return this
  }
  line(x0, y0, x1, y1, c) {
    x0 = mx(x0); y0 = my(y0); x1 = mx(x1); y1 = my(y1)
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1)
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      this.px(x0, y0, c)
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
    }
    return this
  }
  /** Pinta só onde já há pixel (recorte pela própria forma). */
  clip(draw) {
    const tmp = new Layer(this.w, this.h)
    draw(tmp)
    for (let i = 0; i < this.p.length; i++) if (this.p[i] !== null && tmp.p[i] !== null) this.p[i] = tmp.p[i]
    return this
  }
  /** Troca uma cor por outra onde `pred(x, y)` for verdadeiro. */
  recolor(from, to, pred = () => true) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (this.p[y * this.w + x] === from && pred((x - T.dx) / T.s, (y - T.dy) / T.s)) this.p[y * this.w + x] = to
    return this
  }
  /**
   * Sombreamento automático da forma: luz em cima à esquerda, sombra embaixo à direita.
   * Só altera pixels da cor `base` (assim detalhes pintados antes ficam intactos).
   */
  shade(base, light, dark, { k = 2, lx = -1, ly = -1 } = {}) {
    const filled = (x, y) => this.get(x, y) !== null
    const out = this.p.slice()
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.p[y * this.w + x] !== base) continue
      if (dark && !filled(x - lx * k, y - ly * k)) out[y * this.w + x] = dark
      else if (light && !filled(x + lx * k, y + ly * k)) out[y * this.w + x] = light
    }
    this.p = out
    return this
  }
  /** Remove pixels soltos (com no máximo um vizinho), que viram espinhos no contorno. */
  tidy() {
    for (let pass = 0; pass < 2; pass++) {
      const out = this.p.slice()
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        if (this.p[y * this.w + x] === null) continue
        const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => this.get(x + dx, y + dy) !== null).length
        if (n <= 1) out[y * this.w + x] = null
      }
      this.p = out
    }
    return this
  }
  /** Contorno de 1px por fora (vizinhança 4) na cor `ink`. */
  outline(ink = INK) {
    const out = this.p.slice()
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.p[y * this.w + x] !== null) continue
      if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) out[y * this.w + x] = ink
    }
    this.p = out
    return this
  }
  /** Compõe `layer` por cima, deslocada de (dx, dy). */
  over(layer, dx = 0, dy = 0) {
    for (let y = 0; y < layer.h; y++) for (let x = 0; x < layer.w; x++) {
      const c = layer.p[y * layer.w + x]
      if (c !== null) this.px(x + dx, y + dy, c)
    }
    return this
  }
  flipX() {
    const out = new Layer(this.w, this.h)
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) out.p[y * this.w + (this.w - 1 - x)] = this.p[y * this.w + x]
    return out
  }
  /** Caixa dos pixels pintados: [x0, y0, x1, y1] inclusivo, ou null. */
  bbox() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (this.p[y * this.w + x] !== null) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
    }
    return x1 < 0 ? null : [x0, y0, x1, y1]
  }
  colors() { return new Set(this.p.filter((c) => c !== null)) }
}

/** Parte do corpo: desenha, sombreia e contorna numa camada própria antes de compor. */
export function part(draw, { outline = true, tidy = true, w = 64, h = 64 } = {}) {
  const layer = new Layer(w, h)
  draw(layer)
  if (tidy) layer.tidy()
  if (outline) layer.outline()
  return layer
}

/**
 * Desenha todas as poses de um personagem com a mesma escala, escolhida para que a união das
 * poses preencha o quadro (`w`×`h`, menos `margin`), apoiada no chão e centrada.
 * `draw(pose, withBadge)` deve devolver uma Layer; os selos ficam fora da medida.
 * `lift` sobe o personagem no quadro (a base fica escondida atrás da mesa na cena).
 */
export function fitAll(poses, draw, { w = 64, h = 64, margin = 1, maxScale = 3, fixedScale, lift = 0 } = {}) {
  let box = null
  for (const pose of poses) {
    const b = withTransform({ s: 1, dx: 0, dy: 0 }, () => draw(pose, false)).bbox()
    if (b) box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b
  }
  const bw = box[2] - box[0] + 1, bh = box[3] - box[1] + 1
  const s = fixedScale ?? Math.min((w - 2 * margin) / bw, (h - 2 * margin) / bh, maxScale)
  const t = { s, dx: Math.round((w - bw * s) / 2 - box[0] * s), dy: Math.round(h - margin - (box[3] + 1) * s) - lift }
  const layers = Object.fromEntries(poses.map((pose) => [pose, withTransform(t, () => draw(pose, true))]))
  return Object.defineProperty(layers, 'scale', { value: s, enumerable: false })
}

export function compose(w, h, layers) {
  const out = new Layer(w, h)
  for (const item of layers) {
    if (!item) continue
    const [layer, dx, dy] = Array.isArray(item) ? item : [item, 0, 0]
    out.over(layer, Math.round(dx * T.s), Math.round(dy * T.s))
  }
  return out
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

const crcTable = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** PNG indexado (tipo 3, 8 bits): índice 0 transparente, paleta em ordem estável. */
export function encodePng(layer) {
  const palette = [...layer.colors()].sort()
  if (palette.length > 255) throw new Error(`paleta grande demais: ${palette.length}`)
  const index = new Map(palette.map((c, i) => [c, i + 1]))
  const raw = Buffer.alloc((layer.w + 1) * layer.h)
  for (let y = 0; y < layer.h; y++) {
    raw[y * (layer.w + 1)] = 0
    for (let x = 0; x < layer.w; x++) {
      const c = layer.p[y * layer.w + x]
      raw[y * (layer.w + 1) + 1 + x] = c === null ? 0 : index.get(c)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(layer.w, 0); ihdr.writeUInt32BE(layer.h, 4)
  ihdr[8] = 8; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const plte = Buffer.from([0, 0, 0, ...palette.flatMap(rgb)])
  const trns = Buffer.from([0, ...palette.map(() => 255)])
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('tRNS', trns),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ])
}
