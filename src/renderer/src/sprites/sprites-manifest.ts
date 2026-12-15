// Tipos e carregador puro do manifesto de sprites (sprites.json).
// Não faz I/O: recebe o JSON já lido e devolve o manifesto tipado ou lança ErroManifesto.

export const POSES = ['working', 'waiting', 'reviewing', 'blocked', 'idle'] as const
export type Pose = (typeof POSES)[number]

export const ANIMAIS_OBRIGATORIOS = [
  'maestro', 'capivara', 'arara-azul', 'onca-pintada', 'tucano', 'tamandua',
  'tatu-bola', 'coruja', 'mico-leao-dourado', 'lontra', 'papagaio', 'jabuti',
] as const

export const PALETA_BASE = ['#10182B', '#19233A', '#293750', '#86E5CC', '#FFD181', '#FF9DB4', '#B89CFF', '#F5F7FC'] as const

export interface Tamanho { w: number; h: number }
export interface Recorte extends Tamanho { x: number; y: number }
export interface PoseSprite { linha: number; quadros: number }

export interface SpriteAnimal {
  id: string
  nome: string
  especie: string
  arquivo: string
  celula: Tamanho
  colunas: number
  poses: Record<Pose, PoseSprite>
  avatarCrop: Recorte
  corDominante: string
  provisional: boolean
}

export interface TilesetSprites {
  arquivo: string
  tile: Tamanho
  tiles: { id: string; coluna: number }[]
  provisional: boolean
}

export interface ManifestoSprites {
  versao: 1
  paleta: { base: string[]; tons: string[] }
  poses: Pose[]
  sprites: SpriteAnimal[]
  tileset: TilesetSprites
}

export class ErroManifesto extends Error {
  constructor(public readonly problemas: string[]) {
    super(`Manifesto de sprites inválido:\n- ${problemas.join('\n- ')}`)
    this.name = 'ErroManifesto'
  }
}

const HEX = /^#[0-9A-F]{6}$/
const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const ehInteiro = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min

/** Dimensões em pixels que o PNG de um sprite deve ter. */
export function dimensoesEsperadas(s: Pick<SpriteAnimal, 'celula' | 'colunas'>): Tamanho {
  return { w: s.celula.w * s.colunas, h: s.celula.h * POSES.length }
}

/** Dimensões em pixels que o PNG do tileset deve ter. */
export function dimensoesTileset(t: Pick<TilesetSprites, 'tile' | 'tiles'>): Tamanho {
  return { w: t.tile.w * t.tiles.length, h: t.tile.h }
}

export function carregarManifesto(bruto: unknown): ManifestoSprites {
  const erros: string[] = []
  if (!ehObjeto(bruto)) throw new ErroManifesto(['raiz não é um objeto'])
  if (bruto.versao !== 1) erros.push('versao deve ser 1')

  const paleta = bruto.paleta
  const hexes = (v: unknown, nome: string): string[] => {
    if (!Array.isArray(v)) { erros.push(`${nome} deve ser lista`); return [] }
    for (const h of v) if (typeof h !== 'string' || !HEX.test(h)) erros.push(`${nome}: cor inválida ${String(h)}`)
    return v.filter((h): h is string => typeof h === 'string')
  }
  const base = ehObjeto(paleta) ? hexes(paleta.base, 'paleta.base') : (erros.push('paleta ausente'), [])
  const tons = ehObjeto(paleta) ? hexes(paleta.tons, 'paleta.tons') : []
  for (const cor of PALETA_BASE) if (!base.includes(cor)) erros.push(`paleta.base não contém ${cor}`)
  const permitidas = new Set([...base, ...tons])

  const poses = bruto.poses
  if (!Array.isArray(poses) || poses.length !== POSES.length || POSES.some((p, i) => poses[i] !== p)) {
    erros.push(`poses deve ser exatamente ${POSES.join(', ')}`)
  }

  const sprites = Array.isArray(bruto.sprites) ? bruto.sprites : (erros.push('sprites deve ser lista'), [])
  const ids = new Set<string>()
  sprites.forEach((s: unknown, i: number) => {
    const rot = `sprites[${i}]`
    if (!ehObjeto(s)) { erros.push(`${rot} não é objeto`); return }
    const id = typeof s.id === 'string' && s.id ? s.id : (erros.push(`${rot}.id ausente`), rot)
    if (ids.has(id)) erros.push(`${id}: id duplicado`)
    ids.add(id)
    for (const campo of ['nome', 'especie', 'arquivo']) if (typeof s[campo] !== 'string' || !s[campo]) erros.push(`${id}.${campo} ausente`)
    if (s.provisional !== true && s.provisional !== false) erros.push(`${id}.provisional deve ser booleano`)
    if (typeof s.corDominante !== 'string' || !permitidas.has(s.corDominante)) erros.push(`${id}.corDominante fora da paleta`)

    const cel = s.celula
    const celOk = ehObjeto(cel) && ehInteiro(cel.w, 1) && ehInteiro(cel.h, 1)
    if (!celOk) erros.push(`${id}.celula inválida`)
    if (!ehInteiro(s.colunas, 1)) erros.push(`${id}.colunas inválido`)

    const poses = s.poses
    if (!ehObjeto(poses)) { erros.push(`${id}.poses ausente`) } else {
      const usadas = new Set<number>()
      for (const pose of POSES) {
        const p = poses[pose]
        if (!ehObjeto(p) || !ehInteiro(p.linha, 0) || !ehInteiro(p.quadros, 1)) { erros.push(`${id}.poses.${pose} ausente ou inválida`); continue }
        if (p.linha >= POSES.length) erros.push(`${id}.poses.${pose}.linha fora da folha`)
        if (usadas.has(p.linha)) erros.push(`${id}.poses.${pose}.linha repetida`)
        usadas.add(p.linha)
        if (ehInteiro(s.colunas, 1) && p.quadros > s.colunas) erros.push(`${id}.poses.${pose}.quadros excede colunas`)
      }
    }

    const c = s.avatarCrop
    if (!ehObjeto(c) || !ehInteiro(c.x, 0) || !ehInteiro(c.y, 0) || !ehInteiro(c.w, 1) || !ehInteiro(c.h, 1)) erros.push(`${id}.avatarCrop inválido`)
    else if (celOk && (c.x + c.w > (cel as Record<string, number>).w || c.y + c.h > (cel as Record<string, number>).h)) erros.push(`${id}.avatarCrop fora da célula`)
  })
  for (const id of ANIMAIS_OBRIGATORIOS) if (!ids.has(id)) erros.push(`animal obrigatório ausente: ${id}`)

  const t = bruto.tileset
  if (!ehObjeto(t)) erros.push('tileset ausente')
  else {
    if (typeof t.arquivo !== 'string' || !t.arquivo) erros.push('tileset.arquivo ausente')
    if (!ehObjeto(t.tile) || !ehInteiro(t.tile.w, 1) || !ehInteiro(t.tile.h, 1)) erros.push('tileset.tile inválido')
    if (!Array.isArray(t.tiles) || t.tiles.length === 0) erros.push('tileset.tiles vazio')
    else t.tiles.forEach((x: unknown, i: number) => {
      if (!ehObjeto(x) || typeof x.id !== 'string' || x.coluna !== i) erros.push(`tileset.tiles[${i}] inválido (coluna deve ser ${i})`)
    })
    if (typeof t.provisional !== 'boolean') erros.push('tileset.provisional deve ser booleano')
  }

  if (erros.length) throw new ErroManifesto(erros)
  return bruto as unknown as ManifestoSprites
}
