#!/usr/bin/env node
// Gerador determinístico de sprites provisórios do Mirante (sem dependências).
// Uso: node scripts/gerar-sprites-provisorios.mjs [--saida <pasta>] [--manifesto]
//   --saida <pasta>  onde escrever os PNG (padrão: src/renderer/assets/sprites)
//   --manifesto      reescreve também src/renderer/src/sprites/sprites.json
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const iSaida = args.indexOf('--saida')
const pastaSaida = iSaida >= 0 ? resolve(args[iSaida + 1]) : join(raiz, 'src/renderer/assets/sprites')
const caminhoManifesto = join(raiz, 'src/renderer/src/sprites/sprites.json')

const BASE = ['#10182B', '#19233A', '#293750', '#86E5CC', '#FFD181', '#FF9DB4', '#B89CFF', '#F5F7FC']
const [ESC, , , MENTA, OURO, ROSA, LILAS, CLARO] = BASE
const POSES = ['working', 'waiting', 'reviewing', 'blocked', 'idle']
const QUADROS = { working: 2, waiting: 2, reviewing: 1, blocked: 1, idle: 1 }
const COLUNAS = 2
const CORES_POSE = { working: MENTA, waiting: OURO, reviewing: LILAS, blocked: ROSA, idle: null }

// ---------- raster ----------
const rgba = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

class Folha {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Uint8Array(w * h * 4) }
  rect(x, y, w, h, hex, ox = 0, oy = 0, lim = null) {
    const [r, g, b] = rgba(hex)
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (lim && (i < 0 || j < 0 || i >= lim.w || j >= lim.h)) continue
      const X = i + ox, Y = j + oy
      if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue
      this.px.set([r, g, b, 255], (Y * this.w + X) * 4)
    }
  }
  celula(ox, oy, w, h) {
    return { w, h, rect: (x, y, rw, rh, hex) => this.rect(x, y, rw, rh, hex, ox, oy, { w, h }) }
  }
}

const crcTab = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTab[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function bloco(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii'), len = Buffer.alloc(4), crc = Buffer.alloc(4)
  len.writeUInt32BE(dados.length); crc.writeUInt32BE(crc32(Buffer.concat([t, dados])))
  return Buffer.concat([len, t, dados, crc])
}
function png(folha) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(folha.w, 0); ihdr.writeUInt32BE(folha.h, 4); ihdr.set([8, 6, 0, 0, 0], 8)
  const linhas = Buffer.alloc((folha.w * 4 + 1) * folha.h)
  for (let y = 0; y < folha.h; y++) {
    const o = y * (folha.w * 4 + 1)
    linhas[o] = 0
    Buffer.from(folha.px.buffer, y * folha.w * 4, folha.w * 4).copy(linhas, o + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr), bloco('IDAT', deflateSync(linhas, { level: 9 })), bloco('IEND', Buffer.alloc(0)),
  ])
}

// ---------- quadrúpedes (voltados para a direita, célula 32x32) ----------
function poseQuad(pose, f) {
  switch (pose) {
    case 'working': return { bodyDy: 0, headDy: f ? 1 : 0, tailDy: 0 }
    case 'waiting': return { bodyDy: 0, headDy: 0, tailDy: f ? 1 : -2 }
    case 'reviewing': return { bodyDy: 0, headDy: -2, tailDy: 0 }
    case 'blocked': return { bodyDy: 0, headDy: 1, tailDy: 1 }
    default: return { bodyDy: 2, headDy: 1, tailDy: 1, fechado: true }
  }
}
function quad(c, q, p) {
  const bx = 5, by = 30 - q.legH - q.bodyH + p.bodyDy, bw = q.bodyW
  c.rect(bx - q.tail.len, by + 1 + p.tailDy, q.tail.len, q.tail.h, q.tail.cor)
  const pernas = [bx + 1, bx + 4, bx + bw - 7, bx + bw - 4]
  for (const x of pernas) {
    c.rect(x, by + q.bodyH, 3, 30 - by - q.bodyH, q.pernas)
    if (q.meias) c.rect(x, 28, 3, 2, q.meias)
  }
  c.rect(bx, by, bw, q.bodyH, q.corpo)
  if (q.barriga) c.rect(bx + 2, by + q.bodyH - 3, bw - 4, 3, q.barriga)
  const hx = bx + bw - 2, hy = by - 3 + p.headDy
  if (q.deco) q.deco(c, { bx, by, bw, bodyH: q.bodyH, hx, hy, headW: q.headW })
  if (q.orelha.h) for (const ex of [hx + 1, hx + q.headW - q.orelha.w - 1]) c.rect(ex, hy - q.orelha.h, q.orelha.w, q.orelha.h, q.orelha.cor)
  c.rect(hx, hy, q.headW, q.headH, q.cabeca ?? q.corpo)
  c.rect(hx + q.headW, hy + q.headH - 3, q.focinho.len, 3, q.focinho.cor)
  c.rect(hx + q.headW + q.focinho.len - 1, hy + q.headH - 3, 1, 1, ESC)
  if (p.fechado) c.rect(hx + q.headW - 4, hy + 3, 2, 1, ESC)
  else c.rect(hx + q.headW - 3, hy + 2, 1, 2, ESC)
}
const manchas = (c, { bx, by, bw }) => { for (const [x, y] of [[2, 2], [6, 5], [9, 2], [12, 6], [4, 7], [13, 3]]) if (x < bw - 1) c.rect(bx + x, by + y, 2, 2, ESC) }
const casco = (cor, linha, passo) => (c, { bx, by, bw, bodyH }) => {
  c.rect(bx, by - 3, bw, bodyH + 3, cor)
  for (let x = bx + 2; x < bx + bw - 1; x += passo) c.rect(x, by - 3, 1, bodyH + 3, linha)
  c.rect(bx, by + 2, bw, 1, linha)
}

const QUADS = [
  { id: 'capivara', nome: 'Capivara', dom: '#8B6B4A', q: { corpo: '#8B6B4A', pernas: '#6B4F34', barriga: '#A68762', legH: 5, bodyH: 10, bodyW: 17, headW: 8, headH: 8, orelha: { w: 2, h: 1, cor: '#6B4F34' }, focinho: { len: 3, cor: '#6B4F34' }, tail: { len: 1, h: 2, cor: '#6B4F34' } } },
  { id: 'onca-pintada', nome: 'Onça-pintada', dom: '#E3A93B', q: { corpo: '#E3A93B', pernas: '#E3A93B', barriga: CLARO, legH: 6, bodyH: 9, bodyW: 17, headW: 8, headH: 8, orelha: { w: 2, h: 2, cor: '#E3A93B' }, focinho: { len: 2, cor: CLARO }, tail: { len: 5, h: 2, cor: '#E3A93B' }, deco: manchas } },
  { id: 'tamandua', nome: 'Tamanduá-bandeira', dom: '#9A8F7F', q: { corpo: '#9A8F7F', pernas: '#6E6558', legH: 6, bodyH: 8, bodyW: 14, headW: 5, headH: 5, orelha: { w: 1, h: 1, cor: '#6E6558' }, focinho: { len: 8, cor: '#6E6558' }, tail: { len: 5, h: 7, cor: '#6E6558' }, deco: (c, { bx, by }) => { for (let i = 0; i < 6; i++) c.rect(bx + 4 + i, by + 5 - i, 2, 1, ESC) } } },
  { id: 'tatu-bola', nome: 'Tatu-bola', dom: '#A9A9B8', q: { corpo: '#A9A9B8', pernas: '#6B6B80', legH: 3, bodyH: 9, bodyW: 15, headW: 6, headH: 6, orelha: { w: 2, h: 2, cor: '#6B6B80' }, focinho: { len: 3, cor: '#6B6B80' }, tail: { len: 3, h: 2, cor: '#6B6B80' }, deco: casco('#A9A9B8', '#6B6B80', 3) } },
  { id: 'mico-leao-dourado', nome: 'Mico-leão-dourado', dom: '#F2A21E', q: { corpo: '#F2A21E', pernas: '#F2A21E', legH: 5, bodyH: 7, bodyW: 13, headW: 7, headH: 7, cabeca: '#7A4A12', orelha: { w: 2, h: 3, cor: '#F2A21E' }, focinho: { len: 2, cor: '#7A4A12' }, tail: { len: 5, h: 2, cor: '#F2A21E' }, deco: (c, { hx, hy, headW }) => c.rect(hx - 1, hy - 1, headW + 2, 3, '#F2A21E') } },
  { id: 'lontra', nome: 'Lontra', dom: '#7A5A44', q: { corpo: '#7A5A44', pernas: '#5B4130', barriga: '#B59373', legH: 4, bodyH: 8, bodyW: 18, headW: 7, headH: 7, orelha: { w: 1, h: 1, cor: '#5B4130' }, focinho: { len: 2, cor: '#B59373' }, tail: { len: 6, h: 4, cor: '#5B4130' } } },
  { id: 'jabuti', nome: 'Jabuti', dom: '#6E8B3D', q: { corpo: '#B8A66A', pernas: '#B8A66A', legH: 3, bodyH: 7, bodyW: 16, headW: 5, headH: 5, orelha: { w: 1, h: 0, cor: '#B8A66A' }, focinho: { len: 2, cor: '#B8A66A' }, tail: { len: 2, h: 2, cor: '#B8A66A' }, deco: casco('#6E8B3D', '#4A5E26', 4) } },
]

// ---------- aves (célula 32x32) ----------
function poseAve(pose, f) {
  switch (pose) {
    case 'working': return { bodyDy: 0, headDy: 0, headDx: 0, asaDy: f ? -2 : 0 }
    case 'waiting': return { bodyDy: 0, headDy: 0, headDx: f ? 1 : 0, asaDy: 0 }
    case 'reviewing': return { bodyDy: 0, headDy: -2, headDx: 0, asaDy: 0 }
    case 'blocked': return { bodyDy: 0, headDy: 1, headDx: 0, asaDy: 1 }
    default: return { bodyDy: 1, headDy: 1, headDx: 0, asaDy: 0, fechado: true }
  }
}
function ave(c, a, p) {
  const by = 11 + p.bodyDy, hy = 3 + p.headDy + p.bodyDy, hx = 10 + p.headDx
  c.rect(7, by + 8, 4, a.cauda.len, a.cauda.cor)
  c.rect(12, 25 + p.bodyDy, 2, 5 - p.bodyDy, ESC); c.rect(17, 25 + p.bodyDy, 2, 5 - p.bodyDy, ESC)
  c.rect(9, by, 12, 14, a.corpo)
  if (a.barriga) c.rect(15, by + 2, 6, 11, a.barriga)
  c.rect(8, by + 2 + p.asaDy, 5, 9, a.asa)
  if (a.tufos) for (const tx of [hx, hx + 8]) c.rect(tx, hy - 2, 2, 3, a.corpo)
  c.rect(hx, hy, 10, 9, a.cabeca ?? a.corpo)
  if (a.face) c.rect(hx + 4, hy + 2, 6, 6, a.face)
  c.rect(hx + 10, hy + 3, a.bico.w, a.bico.h, a.bico.cor)
  if (a.bico.ponta) c.rect(hx + 10 + a.bico.w - 2, hy + 3 + a.bico.h - 1, 2, 1, a.bico.ponta)
  if (p.fechado) c.rect(hx + 6, hy + 4, 2, 1, ESC)
  else c.rect(hx + 7, hy + 3, 1, 2, ESC)
}
const AVES = [
  { id: 'arara-azul', nome: 'Arara-azul', dom: '#2F6FD0', a: { corpo: '#2F6FD0', asa: '#1F4FA0', barriga: '#2F6FD0', face: CLARO, bico: { w: 4, h: 5, cor: ESC }, cauda: { len: 11, cor: '#1F4FA0' } } },
  { id: 'tucano', nome: 'Tucano', dom: ESC, a: { corpo: ESC, asa: '#19233A', barriga: CLARO, face: CLARO, bico: { w: 10, h: 6, cor: '#FF9A2E', ponta: ESC }, cauda: { len: 7, cor: ESC } } },
  { id: 'coruja', nome: 'Coruja', dom: '#B58B5A', a: { corpo: '#B58B5A', asa: '#8A6840', barriga: '#E3CBA4', face: CLARO, tufos: true, bico: { w: 2, h: 3, cor: OURO }, cauda: { len: 5, cor: '#8A6840' } } },
  { id: 'papagaio', nome: 'Papagaio', dom: '#4CB04F', a: { corpo: '#4CB04F', asa: '#2F7D33', barriga: '#4CB04F', face: '#E04B4B', bico: { w: 4, h: 4, cor: OURO }, cauda: { len: 10, cor: '#2F7D33' } } },
]

// ---------- Maestro (lobo-guará em pé, célula 32x48) ----------
const LOBO = '#D9772B', LOBO_ESC = '#A9551B'
function poseMaestro(pose, f) {
  switch (pose) {
    case 'working': return { bracoE: f ? 0 : -2, bracoD: f ? -2 : 0 }
    case 'waiting': return { bracoE: 0, bracoD: f ? -6 : -3 }
    case 'reviewing': return { bracoE: 0, bracoD: -9 }
    case 'blocked': return { bracoE: 0, bracoD: 0, cruzado: true }
    default: return { bracoE: 0, bracoD: 0, fechado: true }
  }
}
function maestro(c, p) {
  c.rect(9, 0, 5, 9, LOBO); c.rect(18, 0, 5, 9, LOBO) // orelhas grandes
  c.rect(11, 2, 2, 6, ESC); c.rect(19, 2, 2, 6, ESC)
  c.rect(10, 7, 12, 10, LOBO) // cabeça
  c.rect(13, 12, 6, 5, CLARO); c.rect(15, 12, 2, 1, ESC) // focinho claro + nariz
  if (p.fechado) { c.rect(12, 10, 2, 1, ESC); c.rect(18, 10, 2, 1, ESC) }
  else { c.rect(12, 9, 2, 2, ESC); c.rect(18, 9, 2, 2, ESC) }
  c.rect(12, 17, 8, 4, ESC) // crina negra
  c.rect(10, 21, 12, 14, LOBO); c.rect(14, 21, 4, 8, OURO) // torso com gravata
  c.rect(6, 22 + p.bracoE, 4, 11, LOBO); c.rect(22, 22 + p.bracoD, 4, 11, LOBO)
  c.rect(6, 31 + p.bracoE, 4, 2, ESC); c.rect(22, 31 + p.bracoD, 4, 2, ESC) // patas pretas
  if (p.cruzado) c.rect(11, 27, 10, 3, LOBO_ESC)
  c.rect(11, 35, 4, 13, LOBO); c.rect(17, 35, 4, 13, LOBO) // pernas
  c.rect(11, 42, 4, 6, ESC); c.rect(17, 42, 4, 6, ESC) // meias pretas
}

// ---------- tileset 16x16 ----------
const MAD = '#8A5A3A', MAD_ESC = '#6B4328', VERDE = '#6E8B3D'
const TILES = [
  ['piso-taco', (c) => { c.rect(0, 0, 16, 16, MAD); for (const y of [0, 8]) c.rect(0, y, 16, 1, MAD_ESC); for (const [x, y] of [[4, 0], [12, 0], [8, 8], [0, 8]]) c.rect(x, y, 1, 8, MAD_ESC) }],
  ['mesa', (c) => { c.rect(0, 3, 16, 4, MAD); c.rect(0, 7, 16, 1, MAD_ESC); c.rect(1, 8, 2, 8, MAD_ESC); c.rect(13, 8, 2, 8, MAD_ESC) }],
  ['monitor', (c) => { c.rect(2, 1, 12, 9, ESC); c.rect(3, 2, 10, 7, MENTA); c.rect(4, 3, 4, 1, CLARO); c.rect(7, 10, 2, 3, '#293750'); c.rect(4, 13, 8, 2, '#293750') }],
  ['luminaria', (c) => { c.rect(5, 2, 7, 3, OURO); c.rect(7, 5, 1, 7, '#293750'); c.rect(8, 4, 1, 1, '#293750'); c.rect(4, 12, 7, 2, '#293750') }],
  ['cadeira', (c) => { c.rect(4, 1, 8, 6, LILAS); c.rect(3, 7, 10, 3, LILAS); c.rect(7, 10, 2, 3, '#293750'); c.rect(3, 13, 10, 2, '#293750') }],
  ['cobogo', (c) => { c.rect(0, 0, 16, 16, '#293750'); for (const y of [2, 9]) for (const x of [2, 9]) { c.rect(x, y, 5, 5, ESC); c.rect(x + 1, y + 1, 3, 3, '#19233A') } }],
  ['planta', (c) => { c.rect(5, 10, 6, 5, MAD); c.rect(5, 10, 6, 1, MAD_ESC); c.rect(7, 4, 2, 6, VERDE); c.rect(3, 3, 4, 3, VERDE); c.rect(9, 2, 4, 3, VERDE); c.rect(4, 7, 3, 2, VERDE) }],
  ['janela', (c) => { c.rect(0, 0, 16, 16, '#19233A'); c.rect(2, 2, 12, 12, '#293750'); c.rect(3, 3, 4, 4, MENTA); c.rect(9, 3, 4, 4, MENTA); c.rect(3, 9, 4, 4, MENTA); c.rect(9, 9, 4, 4, MENTA); c.rect(4, 4, 1, 1, CLARO) }],
]

// ---------- montagem ----------
const saidas = new Map() // arquivo -> Buffer
const usadas = new Set()
const sprites = []
const coletar = (folha) => {
  for (let i = 0; i < folha.px.length; i += 4) {
    if (folha.px[i + 3]) usadas.add('#' + [...folha.px.slice(i, i + 3)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase())
  }
}

function montar(id, nome, dom, cw, ch, desenhar, crop, especie) {
  const folha = new Folha(COLUNAS * cw, POSES.length * ch)
  POSES.forEach((pose, linha) => {
    for (let f = 0; f < QUADROS[pose]; f++) {
      const c = folha.celula(f * cw, linha * ch, cw, ch)
      desenhar(c, pose, f)
      if (CORES_POSE[pose]) { c.rect(26, 1, 5, 5, ESC); c.rect(27, 2, 3, 3, CORES_POSE[pose]) }
    }
  })
  coletar(folha)
  const arquivo = `${id}.png`
  saidas.set(arquivo, png(folha))
  sprites.push({
    id, nome, especie, arquivo, celula: { w: cw, h: ch }, colunas: COLUNAS,
    poses: Object.fromEntries(POSES.map((p, i) => [p, { linha: i, quadros: QUADROS[p] }])),
    avatarCrop: crop, corDominante: dom.toUpperCase(), provisional: true,
  })
}

montar('maestro', 'Maestro', LOBO, 32, 48, (c, pose, f) => maestro(c, poseMaestro(pose, f)), { x: 6, y: 0, w: 20, h: 20 }, 'lobo-guará')
for (const e of QUADS) montar(e.id, e.nome, e.dom, 32, 32, (c, pose, f) => quad(c, e.q, poseQuad(pose, f)), { x: 16, y: 4, w: 16, h: 18 }, e.nome)
for (const e of AVES) montar(e.id, e.nome, e.dom, 32, 32, (c, pose, f) => ave(c, e.a, poseAve(pose, f)), { x: 8, y: 0, w: 22, h: 14 }, e.nome)

const tiles = new Folha(TILES.length * 16, 16)
TILES.forEach(([, desenhar], i) => desenhar(tiles.celula(i * 16, 0, 16, 16)))
coletar(tiles)
saidas.set('tileset-provisorio.png', png(tiles))

const manifesto = {
  versao: 1,
  paleta: { base: BASE, tons: [...usadas].filter((h) => !BASE.includes(h)).sort() },
  poses: POSES,
  sprites,
  tileset: { arquivo: 'tileset-provisorio.png', tile: { w: 16, h: 16 }, tiles: TILES.map(([id], coluna) => ({ id, coluna })), provisional: true },
}

mkdirSync(pastaSaida, { recursive: true })
for (const [arquivo, dados] of [...saidas].sort(([a], [b]) => a.localeCompare(b))) writeFileSync(join(pastaSaida, arquivo), dados)
if (args.includes('--manifesto')) writeFileSync(caminhoManifesto, JSON.stringify(manifesto, null, 2) + '\n')
console.log(`${saidas.size} PNG em ${pastaSaida}${args.includes('--manifesto') ? ' + manifesto' : ''}`)
