import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import {
  ANIMAIS_OBRIGATORIOS, POSES, carregarManifesto, dimensoesEsperadas, dimensoesTileset, ErroManifesto,
} from '../../src/renderer/src/sprites/sprites-manifest'

const raiz = resolve(__dirname, '../..')
const pastaPng = join(raiz, 'src/renderer/assets/sprites')
const bruto = JSON.parse(readFileSync(join(raiz, 'src/renderer/src/sprites/sprites.json'), 'utf8')) as unknown
const manifesto = carregarManifesto(bruto)
const permitidas = new Set([...manifesto.paleta.base, ...manifesto.paleta.tons].map((h) => h.toUpperCase()))

interface Png { w: number; h: number; rgba: Uint8Array }

/** Decodificador mínimo: RGBA 8 bits, sem entrelaçamento, todos os filtros PNG. */
function lerPng(buf: Buffer): Png {
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR')
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20)
  expect([buf[24], buf[25], buf[28]]).toEqual([8, 6, 0]) // 8 bits, RGBA, sem entrelaçamento
  const idat: Buffer[] = []
  for (let o = 8; o < buf.length;) {
    const len = buf.readUInt32BE(o), tipo = buf.subarray(o + 4, o + 8).toString('ascii')
    if (tipo === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len))
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = w * 4
  const out = new Uint8Array(stride * h)
  for (let y = 0; y < h; y++) {
    const filtro = raw[y * (stride + 1)], lin = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[y * stride + x - 4] : 0
      const b = y > 0 ? out[(y - 1) * stride + x] : 0
      const c = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0
      let pred = 0
      if (filtro === 1) pred = a
      else if (filtro === 2) pred = b
      else if (filtro === 3) pred = (a + b) >> 1
      else if (filtro === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[y * stride + x] = (lin[x] + pred) & 0xff
    }
  }
  return { w, h, rgba: out }
}

const hex = (p: Png, i: number) => '#' + [0, 1, 2].map((k) => p.rgba[i * 4 + k].toString(16).padStart(2, '0')).join('').toUpperCase()
function coresOpacas(p: Png): Set<string> {
  const s = new Set<string>()
  for (let i = 0; i < p.w * p.h; i++) {
    const a = p.rgba[i * 4 + 3]
    if (a === 0) continue
    expect(a, 'pixel deve ser opaco ou transparente').toBe(255)
    s.add(hex(p, i))
  }
  return s
}
function temPixelOpaco(p: Png, x0: number, y0: number, w: number, h: number): boolean {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] === 255) return true
  return false
}

describe('manifesto de sprites', () => {
  it('declara a paleta base fechada e os 12 animais provisórios', () => {
    expect(manifesto.paleta.base).toEqual(['#10182B', '#19233A', '#293750', '#86E5CC', '#FFD181', '#FF9DB4', '#B89CFF', '#F5F7FC'])
    expect(manifesto.sprites.map((s) => s.id).sort()).toEqual([...ANIMAIS_OBRIGATORIOS].sort())
    expect(manifesto.sprites.every((s) => s.provisional)).toBe(true)
    expect(manifesto.sprites.find((s) => s.id === 'maestro')!.celula).toEqual({ w: 32, h: 48 })
    for (const s of manifesto.sprites.filter((x) => x.id !== 'maestro')) expect(s.celula).toEqual({ w: 32, h: 32 })
  })

  it('rejeita manifestos quebrados com mensagens claras', () => {
    const m = structuredClone(bruto) as { sprites: { id: string; avatarCrop: { w: number }; poses: Record<string, unknown> }[] }
    m.sprites = m.sprites.filter((s) => s.id !== 'jabuti')
    m.sprites[0].avatarCrop.w = 99
    delete m.sprites[1].poses.blocked
    const erro = (() => { try { carregarManifesto(m) } catch (e) { return e } })()
    expect(erro).toBeInstanceOf(ErroManifesto)
    const msg = (erro as ErroManifesto).message
    expect(msg).toContain('animal obrigatório ausente: jabuti')
    expect(msg).toContain('avatarCrop fora da célula')
    expect(msg).toContain('poses.blocked ausente')
    expect(() => carregarManifesto(null)).toThrow(ErroManifesto)
  })
})

describe('PNG dos sprites provisórios', () => {
  for (const s of manifesto.sprites) {
    it(`${s.id}: dimensões, quadros, recorte e paleta`, () => {
      const p = lerPng(readFileSync(join(pastaPng, s.arquivo)))
      const esp = dimensoesEsperadas(s)
      expect({ w: p.w, h: p.h }).toEqual(esp)
      expect(p.w % s.celula.w).toBe(0)
      expect(p.h % s.celula.h).toBe(0)
      for (const pose of POSES) {
        const { linha, quadros } = s.poses[pose]
        for (let q = 0; q < s.colunas; q++) {
          const cheio = temPixelOpaco(p, q * s.celula.w, linha * s.celula.h, s.celula.w, s.celula.h)
          expect(cheio, `${s.id} ${pose} quadro ${q}`).toBe(q < quadros)
        }
      }
      const c = s.avatarCrop
      expect(c.x + c.w).toBeLessThanOrEqual(s.celula.w)
      expect(c.y + c.h).toBeLessThanOrEqual(s.celula.h)
      expect(temPixelOpaco(p, c.x, c.y, c.w, c.h), 'avatarCrop não pode ser vazio').toBe(true)
      for (const cor of coresOpacas(p)) expect(permitidas.has(cor), `${s.id}: cor ${cor} fora da paleta`).toBe(true)
    })
  }

  it('tileset: múltiplo de 16x16 e cores dentro da paleta', () => {
    const t = manifesto.tileset
    const p = lerPng(readFileSync(join(pastaPng, t.arquivo)))
    expect({ w: p.w, h: p.h }).toEqual(dimensoesTileset(t))
    expect(p.w % t.tile.w).toBe(0)
    expect(p.h % t.tile.h).toBe(0)
    expect(t.tiles.map((x) => x.id)).toEqual(['piso-taco', 'mesa', 'monitor', 'luminaria', 'cadeira', 'cobogo', 'planta', 'janela'])
    for (const cor of coresOpacas(p)) expect(permitidas.has(cor), `tileset: cor ${cor}`).toBe(true)
  })

  it('não há PNG órfão nem faltando na pasta', () => {
    const esperados = [...manifesto.sprites.map((s) => s.arquivo), manifesto.tileset.arquivo].sort()
    expect(readdirSync(pastaPng).filter((f) => f.endsWith('.png')).sort()).toEqual(esperados)
  })
})

describe('gerador de sprites provisórios', () => {
  it('é determinístico e reproduz os PNG versionados', () => {
    const gerar = () => {
      const pasta = mkdtempSync(join(tmpdir(), 'sprites-'))
      execFileSync('node', [join(raiz, 'scripts/gerar-sprites-provisorios.mjs'), '--saida', pasta])
      return pasta
    }
    const a = gerar(), b = gerar()
    const arquivos = readdirSync(a).sort()
    expect(arquivos).toEqual(readdirSync(b).sort())
    for (const f of arquivos) {
      expect(readFileSync(join(a, f)).equals(readFileSync(join(b, f))), `${f} difere entre execuções`).toBe(true)
      const gerado = lerPng(readFileSync(join(a, f))), versionado = lerPng(readFileSync(join(pastaPng, f)))
      expect(gerado.w).toBe(versionado.w)
      expect(Buffer.from(gerado.rgba).equals(Buffer.from(versionado.rgba)), `${f} difere do versionado`).toBe(true)
    }
  })
})
