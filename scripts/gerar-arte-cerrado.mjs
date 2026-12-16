#!/usr/bin/env node
// Arte pixel art do Escritório (Cerrado v3 — resolução travada 768×452, grid 64×64, perspectiva 1 ponto central).
// Uso: node scripts/gerar-arte-cerrado.mjs [pasta]. Determinístico e sem dependências.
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

const eye = (t, x, y, closed = false, w = 4, h = 4) => {
  if (closed) t.rect(x, y + 2, w, 1, INK)
  else {
    t.rect(x, y, w, h, '#0c0910')
    t.set(x + 1, y, '#ffffff')
  }
}

// Aplica marcas visuais distintas para cada uma das 5 poses no grid 64×64.
function applyPoseOverlay(t, pose) {
  if (pose === 'esperando') {
    t.rect(48, 8, 9, 12, '#f2b84b').rect(51, 10, 3, 5, INK).rect(51, 16, 3, 2, INK)
  } else if (pose === 'revisando') {
    // Pequena lupa pixelada no canto superior direito
    t.el(52, 14, 5, 5, '#5ba4e6').el(52, 14, 3, 3, '#c7e6ff').line(56, 18, 59, 21, '#d9c5a0')
  } else if (pose === 'bloqueado') {
    t.rect(48, 8, 10, 10, '#e05a5a').line(50, 10, 55, 15, '#ffffff').line(55, 10, 50, 15, '#ffffff')
  } else if (pose === 'ocioso') {
    // Pequeno Zzz discreto
    t.rect(48, 10, 5, 1, '#b9adc6').line(52, 11, 48, 14, '#b9adc6').rect(48, 14, 5, 1, '#b9adc6')
    t.rect(54, 6, 4, 1, '#8f849c').line(57, 7, 54, 9, '#8f849c').rect(54, 9, 4, 1, '#8f849c')
  }
}

// 11 animais em grid 64×64, ângulo 3/4 frontal (inspirado no lobo-guará do Gab).
const bichos = {
  capivara(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(28, 54 + bob, 17, 11, '#a8693c').el(19, 17 + bob, 4, 4, '#754424').el(34, 17 + bob, 4, 4, '#754424')
    t.el(28, 31 + bob, 16, 13, '#a8693c').el(27, 23 + bob, 12, 5, '#c78754')
    t.rect(30, 27 + bob, 19, 14, '#a8693c').rect(41, 29 + bob, 8, 10, '#613820')
    t.rect(44, 31 + bob, 3, 2, INK).rect(35, 39 + bob, 9, 2, INK)
    t.dither(32, 35 + bob, 7, 3, '#a8693c', '#754424')
    eye(t, 22, 27 + bob, closed, 5, 4); eye(t, 36, 27 + bob, closed, 4, 4)
    if (pose === 'ocioso') t.el(29, 14 + bob, 4, 3, '#f39c12').rect(29, 10 + bob, 2, 2, '#4ea832')
  },
  'arara-azul'(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(26, 54 + bob, 15, 11, '#1e78d6').el(31, 54 + bob, 7, 9, '#f7c52d')
    t.el(27, 29 + bob, 14, 13, '#1e78d6').el(25, 19 + bob, 10, 4, '#4ea6ff').rect(16, 17 + bob, 6, 3, '#4ea6ff')
    t.el(33, 32 + bob, 8, 9, '#fff3cc').el(30, 27 + bob, 5, 4, '#f7c52d')
    t.rect(37, 24 + bob, 13, 8, '#363847').rect(45, 27 + bob, 7, 10, '#23242e').rect(39, 25 + bob, 8, 2, '#6f738a')
    eye(t, 29, 25 + bob, closed, 4, 4)
  },
  'onca-pintada'(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(28, 54 + bob, 16, 11, '#e8a832').el(32, 55 + bob, 8, 8, '#f7ebd2')
    t.el(18, 16 + bob, 5, 5, '#e8a832').rect(17, 15 + bob, 3, 3, '#2e1a12')
    t.el(39, 16 + bob, 5, 5, '#e8a832').rect(38, 15 + bob, 3, 3, '#2e1a12')
    t.el(29, 30 + bob, 16, 14, '#e8a832').el(29, 22 + bob, 12, 5, '#f7c95c')
    for (const [sx, sy] of [[17, 25], [22, 20], [34, 20], [16, 33], [21, 37], [17, 48], [39, 49]]) t.rect(sx, sy + bob, 3, 3, '#2e1a12')
    t.el(35, 35 + bob, 9, 7, '#f7ebd2').rect(37, 32 + bob, 5, 3, '#c95f5b').rect(35, 38 + bob, 8, 1, INK)
    if (closed) { t.rect(24, 28 + bob, 5, 1, INK); t.rect(37, 28 + bob, 4, 1, INK) }
    else {
      t.rect(24, 26 + bob, 5, 4, '#5ec46d').rect(26, 26 + bob, 2, 4, INK).set(25, 26 + bob, '#ffffff')
      t.rect(37, 26 + bob, 4, 4, '#5ec46d').rect(38, 26 + bob, 2, 4, INK).set(37, 26 + bob, '#ffffff')
    }
  },
  tucano(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(24, 54 + bob, 15, 11, '#22212b').el(25, 28 + bob, 14, 14, '#22212b').el(22, 19 + bob, 9, 4, '#3a384a')
    t.el(29, 34 + bob, 10, 12, '#f8eed6').rect(23, 46 + bob, 12, 3, '#cf4436')
    t.rect(34, 21 + bob, 20, 9, '#f7b731').rect(34, 29 + bob, 18, 5, '#e67e22')
    t.rect(50, 22 + bob, 7, 10, '#1b1824').rect(36, 22 + bob, 13, 2, '#ffe58f')
    t.el(29, 25 + bob, 4, 4, '#4aa3df')
    eye(t, 27, 23 + bob, closed, 4, 4)
  },
  tamandua(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(24, 53 + bob, 15, 11, '#635652')
    t.rect(16, 44 + bob, 14, 4, '#e8dfd1').rect(14, 47 + bob, 16, 7, '#262124').rect(15, 54 + bob, 14, 3, '#e8dfd1')
    t.el(20, 22 + bob, 4, 4, '#4a403d')
    t.el(26, 31 + bob, 11, 10, '#635652').el(24, 25 + bob, 8, 4, '#8a7a74')
    t.rect(33, 28 + bob, 14, 8, '#635652').rect(45, 31 + bob, 11, 5, '#4a403d').rect(54, 32 + bob, 4, 3, '#1a1518')
    if (pose === 'trabalhando') t.rect(57, 34 + bob, 4, 2, '#d96b7c')
    eye(t, 29, 27 + bob, closed, 3, 3)
  },
  'tatu-bola'(t, pose) {
    const bob = pose === 'bloqueado' ? 3 : pose === 'ocioso' ? 1 : 0
    const closed = pose === 'ocioso'
    t.el(27, 52 + bob, 17, 12, '#7d6750')
    t.rect(13, 47 + bob, 28, 3, '#c4ab8b').rect(12, 53 + bob, 30, 3, '#c4ab8b').dither(14, 50 + bob, 26, 3, '#7d6750', '#5e4b3c')
    t.rect(19, 14 + bob, 5, 11, '#9c8468').rect(20, 16 + bob, 3, 7, '#d9c2a3')
    t.rect(34, 15 + bob, 5, 10, '#9c8468').rect(35, 17 + bob, 3, 6, '#d9c2a3')
    t.el(29, 32 + bob, 13, 11, '#d9c2a3').rect(24, 21 + bob, 13, 8, '#9c8468')
    t.rect(35, 31 + bob, 12, 8, '#d9c2a3').rect(45, 33 + bob, 4, 4, '#5e4b3c')
    eye(t, 26, 30 + bob, closed, 4, 4); eye(t, 38, 30 + bob, closed, 3, 4)
  },
  coruja(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(31, 53 + bob, 16, 11, '#8c6b4f').el(32, 54 + bob, 10, 9, '#f0e2c8')
    t.el(31, 29 + bob, 16, 14, '#8c6b4f').el(31, 21 + bob, 12, 4, '#ab8665')
    t.rect(19, 22 + bob, 10, 3, '#f0e2c8').rect(34, 22 + bob, 10, 3, '#f0e2c8')
    t.el(24, 29 + bob, 5, 5, '#f5c23b').el(38, 29 + bob, 5, 5, '#f5c23b')
    if (closed) { t.rect(20, 29 + bob, 9, 2, '#594231'); t.rect(34, 29 + bob, 9, 2, '#594231') }
    else {
      t.rect(23, 27 + bob, 4, 4, '#0c0910').rect(24, 27 + bob, 2, 1, '#ffffff')
      t.rect(37, 27 + bob, 4, 4, '#0c0910').rect(38, 27 + bob, 2, 1, '#ffffff')
    }
    t.rect(29, 32 + bob, 5, 5, '#d99632').rect(30, 36 + bob, 3, 3, '#a86b18')
  },
  'mico-leao-dourado'(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(30, 54 + bob, 14, 10, '#f28c28')
    t.el(30, 29 + bob, 18, 17, '#f28c28').el(30, 22 + bob, 14, 7, '#ffc44d')
    t.rect(13, 22 + bob, 5, 14, '#d96b18').rect(43, 22 + bob, 5, 14, '#d96b18')
    t.dither(16, 36 + bob, 28, 6, '#f28c28', '#b84a14')
    t.el(32, 30 + bob, 9, 9, '#4a2b20').el(32, 33 + bob, 6, 5, '#6b4132').rect(30, 35 + bob, 5, 1, INK)
    eye(t, 27, 27 + bob, closed, 3, 3); eye(t, 35, 27 + bob, closed, 3, 3)
  },
  lontra(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(29, 54 + bob, 15, 11, '#5c4338').el(32, 52 + bob, 8, 9, '#f0dec2')
    t.el(16, 26 + bob, 4, 4, '#3d2b24').el(42, 26 + bob, 4, 4, '#3d2b24')
    t.el(29, 30 + bob, 14, 11, '#5c4338').el(28, 24 + bob, 10, 4, '#7d5e50')
    t.el(34, 34 + bob, 9, 6, '#d9c2a3').rect(34, 31 + bob, 6, 4, '#261b17')
    t.rect(17, 34 + bob, 8, 1, '#f0dec2').rect(42, 34 + bob, 7, 1, '#f0dec2')
    eye(t, 24, 27 + bob, closed, 4, 4); eye(t, 37, 27 + bob, closed, 3, 4)
  },
  papagaio(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(26, 54 + bob, 15, 11, '#3da34d').rect(16, 48 + bob, 6, 8, '#d9483b')
    t.el(27, 29 + bob, 14, 13, '#3da34d').el(25, 20 + bob, 10, 4, '#6bd164')
    t.rect(30, 19 + bob, 9, 5, '#3b82d6').el(32, 31 + bob, 8, 7, '#f7d13b')
    t.rect(38, 26 + bob, 10, 7, '#d9c5a0').rect(44, 29 + bob, 6, 8, '#8c7a5b')
    t.el(30, 27 + bob, 3, 3, '#fff6d6')
    eye(t, 29, 25 + bob, closed, 4, 4)
  },
  jabuti(t, pose) {
    const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
    const closed = pose === 'ocioso'
    t.el(24, 48 + bob, 18, 14, '#3d3538')
    t.rect(15, 42 + bob, 8, 6, '#e6a832').rect(26, 42 + bob, 8, 6, '#e6a832').rect(20, 50 + bob, 9, 6, '#e6a832')
    t.rect(29, 37 + bob, 10, 14, '#6e6058').el(38, 31 + bob, 11, 9, '#544945')
    t.rect(33, 24 + bob, 9, 4, '#d95338').rect(38, 28 + bob, 5, 3, '#f28c28').rect(35, 36 + bob, 11, 2, INK)
    eye(t, 35, 29 + bob, closed, 4, 4); eye(t, 44, 29 + bob, closed, 3, 4)
  }
}

// Retrato 64×64 do Maestro (Lobo-Guará) — inspirado no desenho do Gab, usado em avatares e fallback.
function drawMaestroPortrait(t, pose) {
  const bob = pose === 'ocioso' ? 1 : pose === 'esperando' ? -1 : 0
  const closed = pose === 'ocioso'
  t.el(28, 53 + bob, 14, 10, '#ba7738').rect(16, 44 + bob, 9, 14, '#24171c')
  t.el(32, 54 + bob, 7, 7, '#e3b378').dither(26, 51 + bob, 5, 6, '#e3b378', '#ba7738')
  t.rect(18, 12 + bob, 7, 15, '#ba7738').rect(20, 9 + bob, 4, 5, '#ba7738').rect(20, 14 + bob, 4, 11, '#8c5124')
  t.rect(35, 13 + bob, 8, 15, '#ba7738').rect(38, 10 + bob, 4, 5, '#ba7738').rect(38, 15 + bob, 4, 11, '#8c5124')
  t.el(30, 32 + bob, 13, 11, '#ba7738').el(30, 27 + bob, 10, 5, '#d69754').rect(29, 25 + bob, 5, 5, '#8c5124')
  t.rect(26, 33 + bob, 17, 9, '#3d1f0e').rect(30, 35 + bob, 16, 7, '#3d1f0e').rect(32, 34 + bob, 10, 3, '#542d17')
  t.rect(41, 36 + bob, 5, 3, '#171217').rect(32, 41 + bob, 8, 2, '#5a1e1e')
  eye(t, 25, 29 + bob, closed, 5, 4); eye(t, 38, 29 + bob, closed, 4, 4)
}

// Maestro (Lobo-Guará) corpo inteiro 64×80 — parado ou frame de caminhada (0..3).
function drawMaestroBodyFrame(walking, frame) {
  const t = new Tela(64, 80)
  const bob = walking ? (frame % 2 === 1 ? -2 : 0) : 0
  const strides = walking
    ? [
        { bl: -4, blY: 0, br: 3, brY: -2, fl: 4, flY: 0, fr: -3, frY: -2 },
        { bl: -1, blY: -1, br: 0, brY: 0, fl: 1, flY: -1, fr: 0, frY: 0 },
        { bl: 3, blY: -2, br: -4, brY: 0, fl: -3, flY: -2, fr: 4, frY: 0 },
        { bl: 0, blY: 0, br: -1, brY: -1, fl: 0, flY: 0, fr: 1, frY: -1 }
      ][frame % 4]
    : { bl: 0, blY: 0, br: 0, brY: 0, fl: 0, flY: 0, fr: 0, frY: 0 }
  const tailWag = walking ? (frame % 2 === 0 ? -1 : 1) : 0
  t.rect(11, 47 + bob + tailWag, 7, 13, '#ba7738').rect(11, 56 + bob + tailWag, 6, 6, '#f3e5c8')
  t.rect(20 + strides.br, 54 + strides.brY, 4, 22 - strides.brY, '#231a24')
  t.rect(35 + strides.fr, 54 + strides.frY, 4, 22 - strides.frY, '#231a24')
  t.el(28, 48 + bob, 13, 8, '#ba7738').dither(18, 48 + bob, 16, 6, '#ba7738', '#8c5124')
  t.rect(19, 36 + bob, 11, 10, '#24171c').rect(23, 33 + bob, 8, 6, '#24171c').rect(16, 41 + bob, 6, 6, '#24171c')
  t.el(36, 46 + bob, 5, 6, '#e8be84')
  t.rect(17 + strides.bl, 54 + strides.blY, 5, 23 - strides.blY, '#231a24').rect(18 + strides.bl, 55 + strides.blY, 2, 18 - strides.blY, '#362938')
  t.rect(32 + strides.fl, 54 + strides.flY, 5, 23 - strides.flY, '#231a24').rect(33 + strides.fl, 55 + strides.flY, 2, 18 - strides.flY, '#362938')
  const hx = 34, hy = 25 + bob
  t.rect(hx - 9, hy - 16, 6, 12, '#ba7738').rect(hx - 7, hy - 19, 3, 4, '#ba7738').rect(hx - 7, hy - 14, 3, 9, '#8c5124')
  t.rect(hx + 2, hy - 15, 7, 12, '#ba7738').rect(hx + 4, hy - 18, 3, 4, '#ba7738').rect(hx + 4, hy - 13, 3, 9, '#8c5124')
  t.el(hx, hy, 10, 9, '#ba7738').el(hx, hy - 4, 8, 4, '#d69754').rect(hx - 1, hy - 6, 4, 4, '#8c5124')
  t.rect(hx - 2, hy + 1, 15, 7, '#3d1f0e').rect(hx + 2, hy + 2, 13, 6, '#3d1f0e').rect(hx + 3, hy + 1, 8, 2, '#542d17')
  t.rect(hx + 11, hy + 3, 4, 3, '#171217').rect(hx + 3, hy + 7, 6, 1, '#5a1e1e')
  eye(t, hx - 4, hy - 3, false, 4, 4); eye(t, hx + 6, hy - 3, false, 3, 4)
  return t.ink()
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

const POSES = ['trabalhando', 'esperando', 'revisando', 'bloqueado', 'ocioso']

// 11 animais × 5 poses em 64×64
for (const [animal, draw] of Object.entries(bichos)) {
  for (const pose of POSES) {
    const t = new Tela(64, 64)
    draw(t, pose)
    t.ink()
    applyPoseOverlay(t, pose)
    save(pose === 'trabalhando' ? animal : `${animal}-${pose}`, t)
  }
}

// Maestro retrato 64×64 × 5 poses
for (const pose of POSES) {
  const t = new Tela(64, 64)
  drawMaestroPortrait(t, pose)
  t.ink()
  applyPoseOverlay(t, pose)
  save(pose === 'trabalhando' ? 'maestro' : `maestro-${pose}`, t)
}

// Maestro corpo inteiro parado (64×80) + spritesheet andando 4 frames (256×80)
save('maestro-corpo', drawMaestroBodyFrame(false, 0))
const walkSheet = new Tela(256, 80)
for (let f = 0; f < 4; f++) walkSheet.paste(drawMaestroBodyFrame(true, f), f * 64, 0)
save('maestro-andando', walkSheet)

// Mesas (102×48), cadeira (32×48) e cenário estendido (1128×776)
for (let i = 0; i < 6; i++) save(`mesa-${i}`, drawDesk(i))
save('cadeira', drawChair())
save('cenario', drawScenario())
