#!/usr/bin/env node
// Arte original do Escritório (Cerrado ao Entardecer v2), desenhada por código: sem imagem de terceiros nem gerada por IA.
// Uso: node scripts/gerar-arte-cerrado.mjs [pasta]. Determinístico e sem dependências.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../src/renderer/assets/cerrado'))
const INK = '#1b1426'
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const mix = (h, t, to) => { const a = rgb(h), b = rgb(to); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('') }
const dark = (h, t = 0.28) => mix(h, t, '#2a1030')
const light = (h, t = 0.22) => mix(h, t, '#fff2c8')

class Tela {
  constructor(w, h) { this.w = w; this.h = h; this.p = new Array(w * h).fill(null) }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.p[y * this.w + x] = c; return this }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.p[y * this.w + x] : null }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); return this }
  /** Elipse com sombra embaixo e luz em cima, em tons chapados. */
  el(cx, cy, rx, ry, c, s = true) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry
      if (dx * dx + dy * dy > 1) continue
      const l = dy * 0.8 - dx * 0.45
      this.set(x, y, !s ? c : l > 0.55 ? dark(c) : l < -0.6 ? light(c) : c)
    }
    return this
  }
  poly(pts, c) {
    const ys = pts.map((p) => p[1])
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      const xs = []
      pts.forEach(([x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; const yy = y + 0.01; if ((y1 <= yy && y2 > yy) || (y2 <= yy && y1 > yy)) xs.push(x1 + ((yy - y1) * (x2 - x1)) / (y2 - y1)) })
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x <= Math.round(xs[i + 1]); x++) this.set(x, y, c)
    }
    return this
  }
  line(x1, y1, x2, y2, c, t = 1) {
    const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1)
    for (let i = 0; i <= n; i++) this.rect(Math.round(x1 + ((x2 - x1) * i) / n), Math.round(y1 + ((y2 - y1) * i) / n), t, t, c)
    return this
  }
  /** Contorno escuro em volta da silhueta. */
  ink(c = INK) {
    const q = this.p.slice()
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.get(x, y) && (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))) q[y * this.w + x] = c
    this.p = q
    return this
  }
  paste(o, x, y) { for (let j = 0; j < o.h; j++) for (let i = 0; i < o.w; i++) { const c = o.get(i, j); if (c) this.set(x + i, y + j, c) } return this }
  png() {
    const raw = Buffer.alloc(this.h * (1 + this.w * 4))
    this.p.forEach((c, i) => { if (!c) return; const o = Math.floor(i / this.w) * (1 + this.w * 4) + 1 + (i % this.w) * 4; raw.set([...rgb(c), 255], o) })
    const tab = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
    const crc = (b) => { let c = 0xffffffff; for (const v of b) c = tab[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
    const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const l = Buffer.alloc(4), k = Buffer.alloc(4); l.writeUInt32BE(d.length); k.writeUInt32BE(crc(b)); return Buffer.concat([l, b, k]) }
    const head = Buffer.alloc(13); head.writeUInt32BE(this.w, 0); head.writeUInt32BE(this.h, 4); head.set([8, 6, 0, 0, 0], 8)
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
  }
}
const eye = (t, x, y, white = true) => { t.rect(x, y, 3, 4, INK); if (white) t.set(x + 1, y, '#ffffff') }
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// Bustos 48×46, virados para a direita, para sentar atrás da mesa.
const bichos = {
  capivara(t) {
    const c = '#b8663a'
    t.el(17, 44, 13, 14, c).el(13, 9, 3, 4, dark(c)).el(22, 7, 3, 3, dark(c)).el(21, 20, 14, 13, c)
    t.poly([[24, 11], [38, 12], [42, 16], [42, 28], [37, 32], [24, 32]], c).rect(38, 14, 4, 9, dark(c)).rect(25, 29, 14, 3, dark(c, .2))
    t.rect(39, 16, 2, 2, INK).line(34, 27, 41, 27, INK); eye(t, 25, 15)
    t.el(28, 42, 9, 4, light(c, .1))
  },
  'arara-azul'(t) {
    const b = '#2478e0', y = '#ffc928', k = '#3b3d4d'
    t.el(17, 42, 12, 17, b).el(25, 43, 5, 12, y).el(11, 42, 6, 14, dark(b, .35)).el(21, 18, 14, 14, b)
    t.poly([[8, 10], [12, 4], [22, 2], [30, 6], [20, 9]], '#66b6ff').el(28, 20, 7, 8, y)
    t.poly([[31, 11], [39, 13], [43, 19], [43, 28], [39, 33], [36, 26], [31, 25]], k).line(33, 13, 39, 16, '#7a7d92').line(32, 25, 37, 26, INK)
    t.el(26, 16, 3, 3, '#fff6c9', false).rect(26, 15, 2, 3, INK)
  },
  'onca-pintada'(t) {
    const c = '#f5b52e', s = '#3a2016'
    t.el(17, 45, 13, 13, c).el(11, 8, 5, 5, c).el(11, 8, 2, 2, s, false).el(28, 6, 5, 5, c).el(28, 6, 2, 2, s, false).el(21, 20, 16, 14, c)
    t.el(33, 25, 8, 7, '#fff3da').rect(38, 20, 4, 3, s).line(35, 28, 40, 28, s)
    for (const [x, y] of [[10, 14], [15, 11], [20, 8], [8, 20], [14, 18], [19, 14], [11, 26], [17, 24], [22, 28], [15, 31], [23, 10], [8, 39], [14, 40], [20, 38], [11, 44], [24, 43], [18, 44]]) t.rect(x, y, 2, 2, s)
    eye(t, 26, 16); t.el(28, 42, 8, 4, c).rect(27, 40, 2, 2, s)
  },
  tucano(t) {
    const k = '#2b2a38', o = '#ff9a1f'
    t.el(16, 41, 13, 16, k).el(18, 18, 13, 14, k).el(22, 23, 8, 10, '#fff6e2')
    t.poly([[25, 10], [36, 9], [45, 14], [47, 21], [46, 27], [42, 24], [26, 24]], o).poly([[25, 10], [36, 9], [42, 12], [26, 14]], '#ffc94a').poly([[42, 13], [46, 16], [47, 25], [43, 24]], INK).line(27, 19, 42, 19, dark(o))
    t.el(20, 15, 4, 4, '#4fb7ff', false).rect(19, 14, 3, 3, INK)
  },
  tamandua(t) {
    const c = '#8b6a50', l = '#e3c8a0'
    t.el(16, 40, 14, 17, c).poly([[4, 30], [13, 22], [24, 44], [17, 46]], INK).line(13, 21, 25, 44, l, 2)
    t.el(19, 16, 11, 10, l).poly([[20, 7], [30, 11], [46, 29], [46, 33], [42, 33], [22, 26]], l).poly([[22, 24], [42, 33], [38, 33], [20, 28]], dark(l))
    t.el(12, 9, 4, 4, c).rect(43, 30, 3, 2, INK); eye(t, 25, 14)
  },
  'tatu-bola'(t) {
    const c = '#d87a58', d = dark(c, .4)
    t.el(17, 30, 16, 22, c)
    for (const y of [15, 21, 27, 33, 39]) for (let x = 1; x < 34; x++) if (t.get(x, y)) t.set(x, y, d)
    for (let r = 0; r < 7; r++) for (let x = (r % 2) * 3 + 2; x < 34; x += 6) for (let y = 9 + r * 6 - 6; y < 15 + r * 6 - 6; y++) if (t.get(x, y)) t.set(x, y, d)
    t.el(24, 12, 3, 6, '#f2a98a').poly([[24, 15], [33, 14], [44, 25], [44, 29], [38, 33], [26, 32]], '#f2a98a').rect(42, 25, 3, 3, d); eye(t, 32, 19)
    t.el(29, 42, 8, 4, '#f2a98a')
  },
  coruja(t) {
    const c = '#a8683c', y = '#ffc928'
    t.el(22, 44, 14, 14, c)
    for (let i = 0; i < 12; i++) t.rect(14 + (i % 4) * 5, 34 + Math.floor(i / 4) * 5, 2, 2, '#f0d3a0')
    t.poly([[6, 2], [17, 8], [8, 17]], c).poly([[38, 2], [27, 8], [36, 17]], c).el(22, 19, 16, 14, c).el(15, 19, 8, 8, '#f0d3a0').el(29, 19, 8, 8, '#f0d3a0')
    t.el(15, 19, 6, 6, y, false).el(29, 19, 6, 6, y, false).el(16, 19, 3, 3, INK, false).el(30, 19, 3, 3, INK, false).set(17, 17, '#ffffff').set(31, 17, '#ffffff')
    t.poly([[20, 22], [25, 22], [22, 29]], '#f08a24').line(9, 10, 20, 14, INK, 2).line(35, 10, 25, 14, INK, 2)
  },
  'mico-leao-dourado'(t) {
    const c = '#ff9c1a'
    t.el(16, 43, 12, 14, c).el(19, 19, 17, 17, c)
    for (let a = 0; a < 18; a++) { const r = a * Math.PI / 9; t.el(19 + Math.cos(r) * 16, 19 + Math.sin(r) * 16, 3, 3, a % 2 ? c : light(c), false) }
    for (const [x, y] of [[8, 12], [12, 7], [7, 22], [11, 29], [18, 33], [14, 15], [20, 5]]) t.line(x, y, x + 3, y + 2, dark(c, .35))
    t.el(25, 21, 9, 10, '#c9825c').el(29, 26, 6, 5, '#dd9d74').rect(20, 18, 3, 3, INK).rect(28, 18, 3, 3, INK).rect(29, 23, 3, 2, INK).line(27, 28, 32, 28, INK)
    t.el(28, 42, 8, 4, c)
  },
  lontra(t) {
    const c = '#8d5a40', l = '#e8c8a0'
    t.el(17, 44, 13, 14, c).el(24, 45, 6, 9, l).el(10, 11, 4, 4, dark(c)).el(26, 8, 3, 3, dark(c)).el(21, 20, 15, 12, c).el(33, 24, 8, 7, l).rect(37, 18, 5, 3, INK).line(33, 27, 39, 27, INK)
    eye(t, 25, 15)
    for (const y of [23, 26]) t.line(40, y, 46, y + (y - 24), '#ffffff')
    t.line(27, 24, 22, 23, '#ffffff').line(27, 27, 22, 28, '#ffffff').el(29, 42, 8, 4, c)
  },
  papagaio(t) {
    const g = '#58b82e', y = '#ffd633', k = '#5a5d6c'
    t.el(17, 42, 12, 17, g).el(11, 42, 6, 14, dark(g, .35)).rect(8, 33, 6, 4, '#e23b3b').el(21, 18, 14, 14, g).el(26, 14, 9, 8, y).poly([[14, 5], [22, 2], [30, 7], [20, 9]], '#7bd8f0')
    t.poly([[31, 12], [38, 13], [42, 19], [42, 27], [38, 31], [35, 25], [30, 24]], k).line(33, 14, 38, 16, '#9a9db0')
    t.el(26, 16, 3, 3, '#ffffff', false).rect(26, 15, 2, 3, INK)
  },
  jabuti(t) {
    const c = '#8a5426', y = '#e8a73a', g = '#7fae3f'
    t.poly([[26, 30], [36, 20], [42, 28], [34, 40]], g).el(39, 20, 8, 7, g).el(17, 33, 17, 17, c)
    for (const [x, y0] of [[16, 21], [7, 28], [24, 28], [15, 33], [6, 39], [25, 39]]) t.el(x, y0, 4, 4, y).el(x, y0, 1.5, 1.5, dark(y, .4), false)
    t.rect(2, 44, 32, 2, y); eye(t, 40, 16); t.line(41, 24, 46, 23, INK).el(32, 43, 6, 3, g)
  }
}
/** Maestro 60×84, em pé: pernas longas e pretas, crina, orelhas grandes. */
function maestro(t) {
  const c = '#e8692c', k = '#2c2230'
  t.poly([[2, 40], [12, 34], [14, 44], [8, 62], [3, 60]], c).poly([[3, 54], [9, 54], [8, 63], [3, 62]], '#fff3da')
  t.rect(13, 52, 5, 31, k).rect(21, 52, 4, 30, dark(k)).rect(33, 50, 5, 33, k).rect(40, 48, 4, 34, dark(k)).rect(13, 80, 8, 3, k).rect(33, 80, 8, 3, k)
  t.el(26, 42, 17, 12, c).poly([[30, 36], [33, 18], [46, 20], [45, 46], [36, 52]], c).poly([[13, 32], [26, 26], [31, 14], [37, 12], [38, 24], [32, 36], [20, 38]], k)
  t.poly([[33, 16], [31, 1], [36, 1], [41, 13]], c).poly([[34, 12], [33, 4], [35, 4], [38, 12]], '#f6b48a').poly([[42, 14], [44, 0], [49, 1], [48, 15]], c).poly([[44, 12], [45, 4], [47, 4], [47, 12]], '#f6b48a')
  t.el(42, 20, 9, 8, c).poly([[44, 16], [58, 22], [59, 26], [46, 29]], c).poly([[45, 26], [58, 25], [56, 28], [46, 31]], '#fff3da').rect(56, 21, 4, 3, INK).el(41, 34, 4, 5, '#fff3da')
  eye(t, 44, 16)
}

// Metadados de rosto/objeto para variar as 4 poses (trabalhando não altera um pixel do desenho base).
const POSES = ['trabalhando', 'esperando', 'revisando', 'bloqueado', 'ocioso']
const rostoBicho = {
  capivara: { eyes: [{ x: 25, y: 15, w: 3, h: 4, bg: '#b8663a' }], prop: [35, 32], lupa: [39, 34], shiftRev: 1 },
  'arara-azul': { eyes: [{ x: 26, y: 15, w: 2, h: 3, bg: '#fff6c9', closedX: [24, 28], closedY: 16 }], prop: [34, 32], lupa: [38, 35], shiftRev: 1 },
  'onca-pintada': { eyes: [{ x: 26, y: 16, w: 3, h: 4, bg: '#f5b52e' }], prop: [35, 32], lupa: [39, 34], shiftRev: 1 },
  tucano: { eyes: [{ x: 19, y: 14, w: 3, h: 3, bg: '#4fb7ff', closedX: [18, 22], closedY: 15 }], prop: [34, 32], lupa: [38, 35], shiftRev: 0 },
  tamandua: { eyes: [{ x: 25, y: 14, w: 3, h: 4, bg: '#e3c8a0' }], prop: [34, 33], lupa: [37, 35], shiftRev: 0 },
  'tatu-bola': { eyes: [{ x: 32, y: 19, w: 3, h: 4, bg: '#f2a98a' }], prop: [35, 33], lupa: [39, 35], shiftRev: 0 },
  coruja: { eyes: [{ x: 13, y: 16, w: 7, h: 7, bg: '#ffc928', round: [15, 19, 5], closedX: [11, 19], closedY: 19, brow: 1 }, { x: 27, y: 16, w: 7, h: 7, bg: '#ffc928', round: [29, 19, 5], closedX: [25, 33], closedY: 19, brow: -1 }], prop: [35, 32], lupa: [39, 34], shiftRev: 1 },
  'mico-leao-dourado': { eyes: [{ x: 20, y: 18, w: 3, h: 3, bg: '#c9825c', brow: 1 }, { x: 28, y: 18, w: 3, h: 3, bg: '#c9825c', brow: -1 }], prop: [35, 32], lupa: [39, 34], shiftRev: 1 },
  lontra: { eyes: [{ x: 25, y: 15, w: 3, h: 4, bg: '#8d5a40' }], prop: [35, 32], lupa: [39, 34], shiftRev: 1 },
  papagaio: { eyes: [{ x: 26, y: 15, w: 2, h: 3, bg: '#ffffff', closedX: [24, 28], closedY: 16 }], prop: [34, 32], lupa: [38, 35], shiftRev: 1 },
  jabuti: { eyes: [{ x: 40, y: 16, w: 3, h: 4, bg: '#7fae3f' }], prop: [35, 32], lupa: [39, 35], shiftRev: 0 },
  maestro: { eyes: [{ x: 44, y: 16, w: 3, h: 4, bg: '#e8692c' }], prop: [46, 36], lupa: [50, 38], shiftRev: 0, shiftUp: 0, shiftIdle: 0 }
}

/** Pequeno objeto de cada pose (sempre sem texto). */
function desenhaObjeto(t, pose, meta) {
  const [px, py] = meta.prop
  if (pose === 'esperando') {
    // Folha/prancheta dourada levantada aguardando retorno.
    t.rect(px, py, 10, 12, INK)
    t.rect(px + 1, py + 1, 8, 10, '#fff3da')
    t.rect(px + 2, py, 6, 2, '#d9a648')
    t.rect(px + 2, py + 4, 6, 1, '#c89b6e')
    t.rect(px + 2, py + 7, 4, 1, '#c89b6e')
  } else if (pose === 'revisando') {
    // Lupa pequena com lente azulada e cabo de madeira.
    const [lx, ly] = meta.lupa
    t.line(lx - 4, ly + 4, lx - 8, ly + 8, INK, 3)
    t.line(lx - 4, ly + 4, lx - 7, ly + 7, '#c0743c', 1)
    t.el(lx, ly, 5, 5, INK, false)
    t.el(lx, ly, 3.5, 3.5, '#8ee0ff', false)
    t.rect(lx - 2, ly - 2, 2, 1, '#ffffff')
  } else if (pose === 'bloqueado') {
    // Disco coral geométrico com barra horizontal (sem texto).
    const cx = px + 5, cy = py + 5
    t.el(cx, cy, 5.5, 5.5, INK, false)
    t.el(cx, cy, 4.2, 4.2, '#e24b3b', false)
    t.rect(cx - 2, cy - 1, 5, 2, '#ffffff')
  } else if (pose === 'ocioso') {
    // Caneca morna com dois fios de vapor.
    t.rect(px + 1, py + 3, 8, 9, INK)
    t.rect(px + 2, py + 4, 6, 7, '#f5efe0')
    t.rect(px + 2, py + 6, 6, 2, '#d88a6a')
    t.rect(px + 9, py + 5, 2, 4, INK)
    t.set(px + 9, py + 6, '#f5efe0').set(px + 9, py + 7, '#f5efe0')
    t.set(px + 3, py + 1, '#ffe9b8').set(px + 4, py, '#ffe9b8')
    t.set(px + 6, py + 1, '#ffe9b8').set(px + 7, py, '#ffe9b8')
  }
}

/** Aplica a variação de expressão/postura e pequeno objeto para a pose escolhida. */
function aplicaPose(desenha, w, h, id, pose) {
  const b = new Tela(w, h)
  desenha(b)
  if (pose === 'trabalhando') return b
  const meta = rostoBicho[id]
  const shift = pose === 'esperando' ? [0, meta.shiftUp ?? -1]
    : pose === 'revisando' ? [meta.shiftRev, 0]
    : pose === 'bloqueado' ? [-1, 0]
    : [0, meta.shiftIdle ?? 2]
  const out = new Tela(w, h)
  out.paste(b, shift[0], shift[1])
  for (const e of meta.eyes) {
    const ex = e.x + shift[0], ey = e.y + shift[1]
    if (pose === 'esperando') {
      // Olhar atento: brilho extra no topo do olho.
      out.set(ex + Math.floor(e.w / 2), ey, '#ffffff')
    } else if (pose === 'revisando') {
      // Sobrancelha concentrada reta sobre o olho.
      out.line(ex - 1, ey - 1, ex + e.w, ey - 1, INK, 1)
    } else if (pose === 'bloqueado') {
      // Sobrancelha inclinada de preocupação (espelhada em rostos frontais).
      const dir = e.brow ?? 1
      out.line(ex - 1, dir > 0 ? ey : ey - 2, ex + e.w, dir > 0 ? ey - 2 : ey, INK, 1)
    } else if (pose === 'ocioso') {
      // Olhos fechados em repouso, preservando o contorno redondo nos olhos com anel.
      const cy = (e.closedY ?? (e.y + Math.floor(e.h / 2))) + shift[1]
      if (e.round) out.el(e.round[0] + shift[0], e.round[1] + shift[1], e.round[2], e.round[2], e.bg, false)
      else out.rect(ex, ey, e.w, e.h, e.bg)
      const [x1, x2] = e.closedX ? [e.closedX[0] + shift[0], e.closedX[1] + shift[0]] : [ex, ex + e.w - 1]
      out.line(x1, cy, x2, cy, INK, 1)
    }
  }
  desenhaObjeto(out, pose, meta)
  return out
}

// Mesas 78×52 (o bicho fica entre a cadeira e a mesa).
function cadeira() { const t = new Tela(26, 50), c = '#4a4458'; t.el(9, 18, 8, 17, c).rect(2, 20, 14, 18, c).rect(4, 38, 18, 4, dark(c)).rect(10, 42, 4, 7, dark(c)); return t.ink() }
function mesa(v) {
  const t = new Tela(84, 56), w = '#c0743c', s = '#12675d', g = '#6ff0cf'
  // luminária
  t.line(70, 36, 70, 12, '#d9a648', 2).line(70, 12, 58, 6, '#d9a648', 2).rect(48, 5, 12, 4, '#5a4a55').rect(50, 9, 8, 3, '#ffe98a')
  // monitor
  t.rect(42, 14, 24, 21, '#3a3a50').rect(44, 16, 20, 17, s).rect(51, 35, 6, 3, '#3a3a50').rect(47, 37, 14, 2, '#3a3a50')
  const L = (x, y, n) => t.rect(x, y, n, 1, g)
  if (v === 0) { L(46, 19, 9); L(46, 22, 13); L(46, 25, 7); L(46, 28, 11) }
  if (v === 1) [4, 7, 5, 10].forEach((h, i) => t.rect(47 + i * 4, 30 - h, 2, h, g))
  if (v === 2) t.poly([[46, 30], [51, 22], [55, 27], [58, 24], [62, 30]], g).rect(58, 18, 3, 3, g)
  if (v === 3) { t.rect(52, 18, 5, 4, g).rect(47, 26, 4, 4, g).rect(58, 26, 4, 4, g).line(54, 22, 54, 24, g).line(49, 24, 60, 24, g) }
  if (v === 4) { t.line(50, 20, 47, 24, g).line(47, 24, 50, 28, g).line(58, 20, 61, 24, g).line(61, 24, 58, 28, g).line(55, 19, 53, 29, g) }
  if (v === 5) for (const y of [19, 23, 27]) { t.rect(47, y, 2, 2, g); L(51, y, 10) }
  // objeto da mesa
  if (v % 3 === 0) { t.rect(74, 31, 7, 7, '#d88a6a'); for (const [x, y] of [[73, 25], [77, 22], [81, 26], [75, 20], [79, 29]]) t.el(x, y, 2.5, 3, '#6fae2e') }
  if (v % 3 === 1) t.rect(72, 34, 10, 4, '#3d8fd1').rect(73, 30, 9, 4, '#f0b840').rect(72, 27, 9, 3, '#d8503c')
  if (v % 3 === 2) t.rect(73, 30, 6, 8, '#f5efe0').rect(79, 32, 2, 4, '#f5efe0').rect(75, 33, 2, 2, '#2f9b5a')
  t.rect(34, 36, 7, 2, '#5a5468')
  t.rect(4, 38, 79, 5, w).rect(4, 38, 79, 1, light(w)).rect(4, 43, 79, 2, dark(w, .4)).rect(7, 45, 4, 10, dark(w, .3)).rect(76, 45, 4, 10, dark(w, .3)).rect(12, 45, 63, 4, dark(w, .5))
  return t.ink()
}

function planta(t, x, y, n, c = '#4f9a3a', pot = '#c9826a') {
  const p = new Tela(60, 70)
  for (let i = 0; i < n; i++) { const a = -Math.PI * (0.08 + (0.84 * i) / (n - 1)), r = 20 + (i % 3) * 4, ex = 30 + Math.cos(a) * r, ey = 44 + Math.sin(a) * r * 1.2; const col = i % 2 ? c : light(c, .15); p.poly([[30, 46], [30 + Math.cos(a - .3) * r * .6, 44 + Math.sin(a - .3) * r * .8], [ex, ey], [30 + Math.cos(a + .3) * r * .6, 44 + Math.sin(a + .3) * r * .8]], col).line(30, 45, ex, ey, dark(c, .4)) }
  p.poly([[20, 45], [40, 45], [37, 66], [23, 66]], pot).rect(19, 44, 23, 4, light(pot)).rect(33, 49, 4, 17, dark(pot))
  t.paste(p.ink(), x, y)
}

/** Miolo 528×296 original desenhado a 3x em 1584×888. O miolo 390×296 (x 69) basta para o Dividido. */
function cenarioCore() {
  const t = new Tela(528, 296)
  const wall = '#6d4a66'
  t.rect(0, 0, 528, 296, wall)
  // céu
  const ceu = ['#5b3a8e', '#7d3f97', '#a5459a', '#cf4f8f', '#ee6480', '#ff8468', '#ffa65c']
  for (let y = 4; y < 62; y++) for (let x = 74; x < 462; x++) { const f = (y - 4) / 58 * 7, i = Math.min(6, Math.floor(f)); t.set(x, y, ceu[Math.min(6, i + (f - i > .6 && (x + y) % 2 ? 1 : 0))]) }
  for (let i = 0; i < 26; i++) { const x = 80 + rnd() * 360, y = 8 + rnd() * 38, w = 12 + rnd() * 30; t.rect(Math.round(x), Math.round(y), Math.round(w), 2, i % 2 ? '#ff9a78' : '#e8688e').rect(Math.round(x + 5), Math.round(y) - 1, Math.round(w * .5), 1, '#ffb88a') }
  t.el(392, 31, 13, 13, '#ff9d5c', false).el(392, 31, 10, 10, '#ffd95a', false).el(390, 29, 6, 6, '#fff0a0', false)
  for (let x = 74; x < 462; x++) t.rect(x, Math.round(46 - 4 * Math.sin(x / 31) - 3 * Math.sin(x / 13)), 1, 20, '#5a3f7c')
  for (let i = 0; i < 60; i++) t.el(76 + i * 6.5, 56 + (i * 7) % 4, 5, 4, i % 3 ? '#3f4a4a' : '#566a3c')
  // Congresso
  const p = '#fbe3cf', ps = '#cfa7a8'
  t.rect(216, 50, 142, 3, p).rect(216, 53, 142, 2, ps); for (let x = 220; x < 356; x += 7) t.rect(x, 55, 2, 7, p)
  t.rect(270, 11, 8, 41, p).rect(276, 11, 2, 41, ps).rect(282, 11, 8, 41, p).rect(288, 11, 2, 41, ps).rect(278, 25, 4, 3, p)
  for (let y = 0; y < 13; y++) { const w = Math.round(17 * Math.sqrt(1 - ((12 - y) / 13) ** 2)); t.rect(243 - w, 38 + y, w * 2, 1, y < 4 ? '#ffffff' : p) }
  for (let y = 0; y < 9; y++) t.rect(315 + y * 1.6, 41 + y, 42 - y * 3.2, 1, y < 2 ? '#ffffff' : p)
  t.rect(74, 60, 388, 8, '#63813c').rect(74, 60, 388, 1, '#88a648')
  // caixilho
  t.rect(72, 0, 392, 4, '#2c2438').rect(72, 64, 392, 4, '#2c2438'); for (const x of [72, 152, 228, 298, 374, 460]) t.rect(x, 0, 3, 68, '#2c2438')
  t.rect(0, 68, 528, 20, '#70506f').rect(0, 68, 528, 1, '#8b6888').rect(0, 86, 528, 2, '#4a3048')
  // piso
  for (let y = 88; y < 296; y++) { const r = Math.floor((y - 88) / 7); t.rect(0, y, 528, 1, (y - 88) % 7 === 6 ? '#7e3c30' : ['#a9553d', '#b25c41', '#a3503a'][r % 3]) }
  for (let r = 0; r < 30; r++) for (let x = (r * 53) % 80; x < 528; x += 80) t.rect(x, 88 + r * 7, 1, 6, '#7e3c30')
  for (let i = 0; i < 90; i++) t.rect(Math.floor(rnd() * 520), 90 + Math.floor(rnd() * 29) * 7, 6 + Math.floor(rnd() * 14), 1, '#c06a4a')
  // estante modernista à esquerda
  t.poly([[0, 0], [72, 10], [72, 86], [0, 100]], '#e0a878'); for (let i = 0; i < 6; i++) t.line(i * 14, 0, i * 14, 98, '#f3cb9c', 3).line(i * 14 + 3, 0, i * 14 + 3, 98, '#a86c54')
  for (const y of [24, 50, 76]) t.line(0, y - 2, 72, y, '#f3cb9c', 3).line(0, y + 1, 72, y + 3, '#a86c54')
  // cobogó à direita
  t.poly([[464, 8], [528, 0], [528, 112], [464, 92]], '#e2683c')
  for (let y = 4; y < 110; y += 12) for (let x = 467; x < 528; x += 12) { const b = '#7c2e2c'; if (y > 90 + (x - 464) * .3 - 10) continue; t.poly([[x + 1, y + 1], [x + 8, y + 1], [x + 1, y + 8]], b).poly([[x + 10, y + 3], [x + 10, y + 10], [x + 3, y + 10]], b) }
  t.rect(484, 42, 30, 42, '#3a2a30').rect(486, 44, 26, 38, '#f3e6cc').rect(488, 46, 22, 34, '#17504f').rect(496, 54, 3, 16, '#f3e6cc').rect(501, 54, 3, 16, '#f3e6cc').rect(490, 70, 18, 2, '#f3e6cc').poly([[490, 66], [496, 70], [490, 70]], '#f3e6cc')
  // ipê-amarelo
  const ipe = new Tela(170, 90)
  ipe.line(14, 88, 26, 50, '#7a3f34', 6).line(26, 52, 58, 30, '#7a3f34', 5).line(58, 30, 110, 24, '#7a3f34', 3).line(26, 52, 20, 22, '#7a3f34', 4).line(60, 30, 84, 44, '#7a3f34', 3)
  for (const [x, y, r] of [[18, 14, 13], [38, 10, 12], [58, 12, 14], [80, 10, 12], [100, 14, 12], [118, 20, 10], [10, 28, 10], [78, 34, 11], [98, 40, 9], [54, 26, 10], [34, 24, 9], [130, 28, 7]]) for (let i = 0; i < r * 1.7; i++) { const a = rnd() * 6.28, q = rnd() * r; ipe.el(x + Math.cos(a) * q, y + Math.sin(a) * q * .7, 3, 2.5, ['#ffc81e', '#ffdb3d', '#f0a612'][i % 3], false) }
  t.paste(ipe.ink('#6b4020'), 62, 0)
  // trepadeira
  const vine = new Tela(80, 70); for (let i = 0; i < 70; i++) { const x = 4 + rnd() * 72, h = 10 + 40 * Math.abs(x - 34) / 42; vine.el(x, rnd() * h, 4, 3, i % 3 ? '#5c9e34' : '#83c043') } t.paste(vine.ink('#24402a'), 398, 0)
  // plantas, sofá, luminária, tapete, aparador
  planta(t, 42, 52, 9); planta(t, 418, 50, 9); planta(t, -14, 68, 11, '#3f8a45', '#d79a80'); planta(t, 16, 96, 9, '#6fa83a', '#d79a80')
  const h = new Tela(14, 34); for (let i = 0; i < 5; i++) h.poly([[7, 4 + i * 6], [i % 2 ? 13 : 1, 2 + i * 6], [7, 10 + i * 6]], '#e8432e'); t.paste(h.ink(), 12, 104)
  t.poly([[456, 178], [528, 196], [528, 238], [494, 230]], '#f0c9a0').poly([[464, 182], [528, 199], [528, 231], [497, 224]], '#c9452f').poly([[478, 190], [506, 197], [516, 212], [493, 208]], '#f0c9a0')
  const sofa = new Tela(70, 74), v = '#b8432f'; sofa.poly([[14, 6], [68, 0], [68, 34], [18, 34]], v).poly([[4, 34], [68, 30], [68, 50], [10, 52]], light(v, .12)).poly([[10, 50], [68, 48], [68, 54], [12, 56]], dark(v)).rect(14, 56, 3, 14, INK).rect(50, 54, 3, 14, INK); for (const x of [28, 44, 58]) sofa.line(x, 4, x + 2, 34, dark(v)); t.paste(sofa.ink(), 466, 118)
  const lamp = new Tela(26, 52); lamp.poly([[6, 2], [20, 2], [24, 16], [2, 16]], '#ffe27a').rect(11, 16, 4, 10, '#c99a4a').rect(1, 26, 24, 4, '#a5623a').rect(4, 30, 3, 20, '#7a4630').rect(19, 30, 3, 20, '#7a4630'); t.paste(lamp.ink(), 462, 98)
  const ap = new Tela(44, 130), m = '#b5693a'; ap.rect(0, 22, 42, 5, m).rect(2, 27, 4, 80, dark(m)).rect(34, 27, 5, 80, dark(m)).rect(4, 62, 32, 4, m).rect(4, 98, 32, 4, m).rect(8, 4, 4, 18, '#fbe3cf').rect(14, 4, 4, 18, '#fbe3cf').rect(2, 18, 26, 4, '#fbe3cf'); [['#3d8fd1', 14], ['#f0b840', 16], ['#d8503c', 12], ['#7a5aa8', 15]].forEach(([c, hh], i) => ap.rect(12 + i * 5, 62 - hh, 4, hh, c)); t.paste(ap.ink(), 0, 164)
  planta(t, 2, 140, 7, '#6fae2e', '#c98a6a'); planta(t, -16, 236, 11, '#4f9a3a'); planta(t, 482, 232, 11, '#4f9a3a')
  return t
}

/** Cenário estendido (888×620): continua piso, paredes e céu em torno do miolo 528×296 sem alterar nenhum pixel interno. */
function cenario() {
  const core = cenarioCore()
  const PAD_X = 180, PAD_TOP = 64, PAD_BOTTOM = 260
  const W = PAD_X + 528 + PAD_X, H = PAD_TOP + 296 + PAD_BOTTOM
  const big = new Tela(W, H)
  let extSeed = 1337
  const rndExt = () => ((extSeed = (extSeed * 16807) % 2147483647) / 2147483647)
  const ceu = ['#5b3a8e', '#7d3f97', '#a5459a', '#cf4f8f', '#ee6480', '#ff8468', '#ffa65c']
  const ceuTopo = ['#3c2769', '#4a307c', '#5b3a8e']

  // Parede base em toda a área estendida.
  big.rect(0, 0, W, H, '#6d4a66')

  // Bandeira superior de céu acima da janela central (y < 0).
  for (let y = 0; y < PAD_TOP; y++) {
    const f = (y / PAD_TOP) * 3, i = Math.min(2, Math.floor(f))
    for (let x = PAD_X + 74; x < PAD_X + 462; x++) {
      big.set(x, y, ceuTopo[Math.min(2, i + (f - i > .6 && (x + y) % 2 ? 1 : 0))])
    }
  }
  for (const x of [72, 152, 228, 298, 374, 460]) big.rect(PAD_X + x, 0, 3, PAD_TOP, '#2c2438')

  // Janelas laterais com céu do Cerrado, morros, mata e caixilho (esquerda e direita).
  const janelaLateral = (x1, x2, mullions) => {
    for (let y = 0; y < PAD_TOP + 4; y++) {
      const f = (y / (PAD_TOP + 4)) * 3, i = Math.min(2, Math.floor(f))
      for (let x = x1; x < x2; x++) big.set(x, y, ceuTopo[Math.min(2, i + (f - i > .6 && (x + y) % 2 ? 1 : 0))])
    }
    for (let y = 4; y < 62; y++) {
      const f = (y - 4) / 58 * 7, i = Math.min(6, Math.floor(f))
      for (let x = x1; x < x2; x++) big.set(x, PAD_TOP + y, ceu[Math.min(6, i + (f - i > .6 && (x + y) % 2 ? 1 : 0))])
    }
    for (let i = 0; i < 8; i++) {
      const cx = x1 + 6 + rndExt() * Math.max(10, x2 - x1 - 28), cy = PAD_TOP + 8 + rndExt() * 34, cw = 10 + rndExt() * 20
      big.rect(Math.round(cx), Math.round(cy), Math.round(cw), 2, i % 2 ? '#ff9a78' : '#e8688e')
    }
    for (let x = x1; x < x2; x++) big.rect(x, PAD_TOP + Math.round(46 - 4 * Math.sin((x - PAD_X) / 31) - 3 * Math.sin((x - PAD_X) / 13)), 1, 20, '#5a3f7c')
    for (let x = x1 + 2; x < x2 - 2; x += 7) big.el(x, PAD_TOP + 56 + (x % 4), 5, 4, x % 3 ? '#3f4a4a' : '#566a3c')
    big.rect(x1, PAD_TOP + 60, x2 - x1, 8, '#63813c').rect(x1, PAD_TOP + 60, x2 - x1, 1, '#88a648')
    big.rect(x1 - 2, PAD_TOP, x2 - x1 + 4, 4, '#2c2438').rect(x1 - 2, PAD_TOP + 64, x2 - x1 + 4, 4, '#2c2438')
    for (const mx of mullions) big.rect(mx, 0, 3, PAD_TOP + 68, '#2c2438')
  }
  janelaLateral(12, PAD_X - 38, [10, 76, PAD_X - 40])
  janelaLateral(PAD_X + 580, W - 12, [PAD_X + 578, PAD_X + 644, W - 14])

  // Faixa de parede/rodapé (y 68..87) em toda a largura.
  big.rect(0, PAD_TOP + 68, W, 20, '#70506f').rect(0, PAD_TOP + 68, W, 1, '#8b6888').rect(0, PAD_TOP + 86, W, 2, '#4a3048')

  // Piso de tábuas terracota em toda a largura e até o fundo estendido, alinhado às juntas do miolo.
  const floorEndY = 296 + PAD_BOTTOM
  for (let y = 88; y < floorEndY; y++) {
    const r = Math.floor((y - 88) / 7)
    big.rect(0, PAD_TOP + y, W, 1, (y - 88) % 7 === 6 ? '#7e3c30' : ['#a9553d', '#b25c41', '#a3503a'][r % 3])
  }
  const totalRows = Math.ceil((floorEndY - 88) / 7)
  for (let r = 0; r < totalRows; r++) {
    const phase = (r * 53) % 80
    for (let x = phase - 240; x < 528 + PAD_X; x += 80) {
      if (x >= -PAD_X) big.rect(PAD_X + x, PAD_TOP + 88 + r * 7, 1, 6, '#7e3c30')
    }
  }
  for (let i = 0; i < 240; i++) {
    const rx = Math.floor(rndExt() * (W - 18))
    const ry = PAD_TOP + 90 + Math.floor(rndExt() * (totalRows - 1)) * 7
    big.rect(rx, ry, 6 + Math.floor(rndExt() * 14), 1, '#c06a4a')
  }

  // Continuação suave da estante à esquerda (x -28..0) e do cobogó à direita (x 528..568).
  big.poly([[PAD_X - 28, PAD_TOP - 4], [PAD_X, PAD_TOP], [PAD_X, PAD_TOP + 100], [PAD_X - 28, PAD_TOP + 104]], '#e0a878')
  for (let x = PAD_X - 28; x <= PAD_X; x += 14) big.line(x, PAD_TOP - 3, x, PAD_TOP + 102, '#f3cb9c', 3).line(x + 3, PAD_TOP - 3, x + 3, PAD_TOP + 102, '#a86c54')
  for (const y of [24, 50, 76]) big.line(PAD_X - 28, PAD_TOP + y - 3, PAD_X, PAD_TOP + y - 2, '#f3cb9c', 3).line(PAD_X - 28, PAD_TOP + y, PAD_X, PAD_TOP + y + 1, '#a86c54')

  big.poly([[PAD_X + 528, PAD_TOP], [PAD_X + 568, PAD_TOP - 5], [PAD_X + 568, PAD_TOP + 116], [PAD_X + 528, PAD_TOP + 112]], '#e2683c')
  for (let y = 4; y < 110; y += 12) for (let x = 527; x < 564; x += 12) {
    const b = '#7c2e2c'
    big.poly([[PAD_X + x + 1, PAD_TOP + y + 1], [PAD_X + x + 8, PAD_TOP + y + 1], [PAD_X + x + 1, PAD_TOP + y + 8]], b)
    big.poly([[PAD_X + x + 10, PAD_TOP + y + 3], [PAD_X + x + 10, PAD_TOP + y + 10], [PAD_X + x + 3, PAD_TOP + y + 10]], b)
  }

  // Fechamento limpo das pontas que encostam nas bordas do miolo (tapete, sofá, plantas dos cantos).
  big.poly([[PAD_X + 528, PAD_TOP + 196], [PAD_X + 558, PAD_TOP + 204], [PAD_X + 552, PAD_TOP + 244], [PAD_X + 528, PAD_TOP + 238]], '#f0c9a0')
    .poly([[PAD_X + 528, PAD_TOP + 199], [PAD_X + 551, PAD_TOP + 206], [PAD_X + 547, PAD_TOP + 236], [PAD_X + 528, PAD_TOP + 231]], '#c9452f')
  const arm = new Tela(22, 74), v = '#b8432f'
  arm.poly([[0, 0], [16, 2], [18, 34], [0, 34]], v).poly([[0, 30], [18, 30], [18, 50], [0, 50]], light(v, .12)).poly([[0, 48], [18, 48], [18, 54], [0, 54]], dark(v)).rect(10, 54, 4, 14, INK)
  big.paste(arm.ink(), PAD_X + 527, PAD_TOP + 118)
  planta(big, PAD_X - 14, PAD_TOP + 68, 11, '#3f8a45', '#d79a80')
  planta(big, PAD_X - 16, PAD_TOP + 236, 11, '#4f9a3a')
  planta(big, PAD_X + 482, PAD_TOP + 232, 11, '#4f9a3a')

  // Cola o miolo 528×296 por último: garante 100% de identidade pixel a pixel na área existente.
  big.paste(core, PAD_X, PAD_TOP)
  return big
}

mkdirSync(out, { recursive: true })
const salvar = (nome, t) => writeFileSync(join(out, `${nome}.png`), t.png())
const nomePose = (id, pose) => pose === 'trabalhando' ? id : `${id}-${pose}`
for (const [id, desenha] of Object.entries(bichos)) {
  for (const pose of POSES) {
    const t = new Tela(50, 48)
    t.paste(aplicaPose(desenha, 48, 46, id, pose), 1, 1)
    salvar(nomePose(id, pose), t.ink())
  }
}
for (const pose of POSES) {
  const m = new Tela(62, 86)
  salvar(nomePose('maestro', pose), m.paste(aplicaPose(maestro, 60, 84, 'maestro', pose), 1, 1).ink())
}
salvar('cadeira', cadeira()); for (let v = 0; v < 6; v++) salvar(`mesa-${v}`, mesa(v))
salvar('cenario', cenario())
