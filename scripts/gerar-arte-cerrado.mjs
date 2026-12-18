#!/usr/bin/env node
// Arte pixel art do cenário do Escritório (mesas, cadeira e fundo; perspectiva 1 ponto central).
// Uso: node scripts/gerar-arte-cerrado.mjs [pasta]. Determinístico e sem dependências.
// Os personagens (Mirante sabiá e animais do squad) saem de ferramentas/sprites/gerar-sprites.mjs.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../src/renderer/assets/cerrado'))
const INK = '#120d16'
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

class Tela {
  constructor(w, h) {
    this.w = w
    this.h = h
    this.p = new Array(w * h).fill(null)
  }
  set(x, y, c) {
    x = Math.round(x)
    y = Math.round(y)
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.p[y * this.w + x] = c
    return this
  }
  get(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.p[y * this.w + x] : null
  }
  rect(x, y, w, h, c) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
    return this
  }
  el(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry
        if (dx * dx + dy * dy <= 1) this.set(x, y, c)
      }
    }
    return this
  }
  dither(x, y, w, h, c1, c2) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, (i + j) % 2 === 0 ? c1 : c2)
    return this
  }
  line(x1, y1, x2, y2, c) {
    const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1)
    for (let i = 0; i <= n; i++) this.set(x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n, c)
    return this
  }
  ink(c = INK) {
    const q = this.p.slice()
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (!this.get(x, y) && (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))) {
          q[y * this.w + x] = c
        }
      }
    }
    this.p = q
    return this
  }
  paste(o, ox, oy) {
    for (let j = 0; j < o.h; j++) {
      for (let i = 0; i < o.w; i++) {
        const c = o.get(i, j)
        if (c) this.set(ox + i, oy + j, c)
      }
    }
    return this
  }
  png() {
    const raw = Buffer.alloc(this.h * (1 + this.w * 4))
    this.p.forEach((c, i) => {
      if (!c) return
      const o = Math.floor(i / this.w) * (1 + this.w * 4) + 1 + (i % this.w) * 4
      raw.set([...rgb(c), 255], o)
    })
    const tab = Array.from({ length: 256 }, (_, n) => {
      for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
      return n >>> 0
    })
    const crc = (b) => {
      let c = 0xffffffff
      for (const v of b) c = tab[(c ^ v) & 255] ^ (c >>> 8)
      return (c ^ 0xffffffff) >>> 0
    }
    const chunk = (t, d) => {
      const b = Buffer.concat([Buffer.from(t), d])
      const l = Buffer.alloc(4), k = Buffer.alloc(4)
      l.writeUInt32BE(d.length)
      k.writeUInt32BE(crc(b))
      return Buffer.concat([l, b, k])
    }
    const head = Buffer.alloc(13)
    head.writeUInt32BE(this.w, 0)
    head.writeUInt32BE(this.h, 4)
    head.set([8, 6, 0, 0, 0], 8)
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0))
    ])
  }
}

// Mesa 102×48 em perspectiva de 1 ponto com monitor deslocado para a lateral direita (rosto do animal 100% livre).
function drawDesk(variant) {
  const t = new Tela(102, 48)
  const monX = 66
  t.rect(monX, 7, 26, 18, '#2c2938').rect(monX + 2, 9, 22, 13, '#133d3a')
  const lineCol = variant % 2 === 0 ? '#5be3b8' : '#3fb592'
  t.rect(monX + 5, 12, 9 + (variant % 3) * 2, 2, lineCol)
  t.rect(monX + 5, 16, 14 - (variant % 2) * 3, 2, '#3fb592')
  t.rect(monX + 10, 25, 6, 3, '#24212e')
  // Detalhe sutil no canto externo (nunca tampando o rosto)
  if (variant % 3 === 0) t.rect(10, 21, 6, 6, '#d96b43').rect(16, 22, 2, 3, '#d96b43')
  else if (variant % 3 === 1) t.rect(10, 20, 7, 7, '#c46f47').rect(9, 16, 9, 4, '#589e48')
  else t.rect(10, 22, 8, 5, '#f2c94c')
  for (let row = 0; row < 9; row++) {
    const inset = Math.round((8 - row) * 0.6)
    const col = row < 2 ? '#d48d4d' : row < 7 ? '#b87239' : '#965728'
    t.rect(3 + inset, 26 + row, 96 - inset * 2, 1, col)
  }
  t.rect(24, 28, 22, 3, '#363245').rect(26, 29, 18, 1, '#6c6582')
  t.rect(3, 35, 96, 4, '#7a431d')
  t.rect(7, 39, 6, 8, '#633416').rect(89, 39, 6, 8, '#633416').rect(13, 39, 76, 4, '#4d2712')
  return t.ink()
}

function drawChair() {
  const t = new Tela(32, 48)
  t.rect(6, 4, 20, 26, '#3b3447').rect(8, 6, 16, 20, '#4c435c')
  t.rect(4, 30, 24, 6, '#2d2738').rect(14, 36, 4, 8, '#231e2b').rect(8, 43, 16, 3, '#231e2b')
  return t.ink()
}

// Cenário 768×452 estendido com margens (1448×876) em perspectiva fixa de 1 ponto central VP=(384, 152).
function drawScenario() {
  const CORE_W = 768, CORE_H = 452
  const PAD_X = 340, PAD_TOP = 64, PAD_BOTTOM = 360
  const W = CORE_W + PAD_X * 2, H = CORE_H + PAD_TOP + PAD_BOTTOM
  const VP_X = PAD_X + 384, VP_Y = PAD_TOP + 152
  const FLOOR_TOP = PAD_TOP + 166
  const t = new Tela(W, H)

  // Parede de fundo estendida
  t.rect(0, 0, W, FLOOR_TOP, '#4a354c')
  t.rect(0, FLOOR_TOP - 8, W, 8, '#362538')
  t.rect(0, FLOOR_TOP - 2, W, 2, INK)

  // Janela panorâmica do Cerrado centralizada em VP_X
  const winX = PAD_X + 144, winY = PAD_TOP + 18, winW = 480, winH = 122
  const sky = ['#2a1d4a', '#442663', '#6b336e', '#9e4767', '#d46a55', '#f29c50', '#f7cb68']
  const bandH = Math.ceil(winH / sky.length)
  sky.forEach((c, idx) => t.rect(winX, winY + idx * bandH, winW, bandH, c))
  t.el(PAD_X + 520, winY + 90, 16, 16, '#ffe58f').el(PAD_X + 520, winY + 90, 11, 11, '#fff6cc')
  for (let x = winX; x < winX + winW; x++) {
    const h = Math.round(14 + Math.sin((x - PAD_X) * 0.025) * 6 + Math.cos((x - PAD_X) * 0.06) * 3)
    t.rect(x, winY + winH - h, 1, h, '#3d2a4d')
    t.rect(x, winY + winH - 7, 1, 7, '#2f4a37')
  }
  // Silhueta de Brasília centralizada
  t.rect(PAD_X + 376, winY + 56, 7, 56, '#f2e8dc').rect(PAD_X + 386, winY + 56, 7, 56, '#f2e8dc')
  t.el(PAD_X + 355, winY + 106, 16, 10, '#f2e8dc').rect(PAD_X + 340, winY + 107, 92, 5, '#e0d3c3')
  t.rect(PAD_X + 404, winY + 100, 24, 6, '#f2e8dc')
  // Molduras da janela
  t.rect(winX - 4, winY - 4, winW + 8, 4, '#241a2b').rect(winX - 4, winY + winH, winW + 8, 5, '#241a2b')
  t.rect(winX - 4, winY, 4, winH, '#241a2b').rect(winX + winW, winY, 4, winH, '#241a2b')
  for (let mx = winX + 120; mx < winX + winW; mx += 120) t.rect(mx, winY, 3, winH, '#241a2b')
  t.rect(winX, winY + 60, winW, 3, '#241a2b')

  // Ripado de madeira à esquerda (alinhado reto na parede)
  for (let sx = PAD_X + 24; sx < PAD_X + 118; sx += 10) {
    t.rect(sx, PAD_TOP + 26, 7, 130, '#c48d5a').rect(sx + 7, PAD_TOP + 26, 3, 130, '#362538')
  }
  // Cobogó à direita (alinhado reto na parede, sem inclinação torta)
  t.rect(PAD_X + 650, PAD_TOP + 26, 94, 130, '#b55638')
  for (let cy = PAD_TOP + 32; cy < PAD_TOP + 150; cy += 14) {
    for (let cx = PAD_X + 656; cx < PAD_X + 738; cx += 14) {
      t.rect(cx, cy, 8, 8, '#3b2436').rect(cx + 2, cy + 2, 4, 4, '#d1714f')
    }
  }

  // Piso de madeira com perspectiva de 1 ponto (tábuas alargando em direção à frente)
  t.rect(0, FLOOR_TOP, W, H - FLOOR_TOP, '#8c4e32')
  let y = FLOOR_TOP, step = 6, rowIdx = 0
  while (y < H) {
    t.rect(0, Math.round(y), W, Math.ceil(step), rowIdx % 2 === 0 ? '#965536' : '#85492e')
    t.rect(0, Math.round(y), W, 1, '#5e311d')
    y += step
    step += 0.95
    rowIdx++
  }
  // Linhas de fuga do piso irradiando de VP=(VP_X, VP_Y)
  for (let bx = -320; bx <= W + 320; bx += 96) {
    const topX = VP_X + (bx - VP_X) * ((FLOOR_TOP - VP_Y) / (H - VP_Y))
    t.line(topX, FLOOR_TOP, bx, H, '#6b3822')
  }

  // Tapete central no corredor do Maestro em perspectiva exata de 1 ponto
  for (let ry = PAD_TOP + 196; ry < PAD_TOP + 432; ry++) {
    const k = (ry - VP_Y) / (CORE_H + PAD_TOP - VP_Y)
    const halfW = Math.round(84 * k)
    const border = ry < PAD_TOP + 201 || ry > PAD_TOP + 426
    t.rect(VP_X - halfW, ry, halfW * 2, 1, border ? '#e0c69f' : '#a63e32')
    if (!border) {
      t.rect(VP_X - halfW, ry, 4, 1, '#e0c69f')
      t.rect(VP_X + halfW - 4, ry, 4, 1, '#e0c69f')
    }
  }
  return t
}

mkdirSync(out, { recursive: true })
const save = (name, tela) => writeFileSync(join(out, `${name}.png`), tela.png())

// Mesas (102×48), cadeira (32×48) e cenário estendido (1128×776)
for (let i = 0; i < 6; i++) save(`mesa-${i}`, drawDesk(i))
save('cadeira', drawChair())
save('cenario', drawScenario())
