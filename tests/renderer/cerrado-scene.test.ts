import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ANIMALS, POSES, maestroSprite, poseForState, spriteForPose, type AgentPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { isCompactPlate, OfficeScene, SCENE, sceneScale, TWO_LINE_MIN_SCALE, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { uiStates, type UiState } from '../../src/renderer/src/ui/state-meta'

const pngDimensions = (file: string) => {
  const buf = readFileSync(file)
  // Assinatura PNG + IHDR (largura em 16..20, altura em 20..24).
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

/** Decodifica PNG RGBA sem filtro (gerado por gerar-arte-cerrado.mjs) e recorta uma região. */
const decodePngCrop = (file: string, x0: number, y0: number, cw: number, ch: number) => {
  const buf = readFileSync(file)
  const w = buf.readUInt32BE(16)
  const h = buf.readUInt32BE(20)
  const idat: Buffer[] = []
  let off = 8
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.subarray(off + 4, off + 8).toString('ascii')
    if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len))
    off += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const out = Buffer.alloc(cw * ch * 4)
  for (let y = 0; y < ch; y++) {
    const srcStart = (y0 + y) * (1 + w * 4) + 1 + x0 * 4
    raw.copy(out, y * cw * 4, srcStart, srcStart + cw * 4)
  }
  return { w, h, rgba: out }
}

/** SHA-256 dos pixels RGBA do cenario.png 528x296 original, antes da extensão de margens. */
const ORIGINAL_CORE_SCENARIO_SHA256 = '70802feb985264e75fb5ab7be4c90ba417818713a3f2cd956d73cfb2767da221'

describe('poses do Escritório', () => {
  it('cobre todos os estados de ui/state-meta.ts em um mapa único', () => {
    expect([...POSES]).toEqual(['trabalhando', 'esperando', 'revisando', 'bloqueado', 'ocioso'])
    expect(Object.keys(poseForState).sort()).toEqual([...uiStates].sort())
    for (const state of uiStates) {
      expect(POSES).toContain(poseForState[state])
    }
    expect(poseForState.running).toBe('trabalhando')
    expect(poseForState.reviewing).toBe('revisando')
    expect(poseForState.needs_you).toBe('esperando')
    expect(poseForState.delivery_ready).toBe('esperando')
    expect(poseForState.plan_pending).toBe('esperando')
    expect(poseForState.blocked).toBe('bloqueado')
    expect(poseForState.failed).toBe('bloqueado')
    expect(poseForState.idle).toBe('ocioso')
    expect(poseForState.no_signal).toBe('ocioso')
    expect(poseForState.unknown).toBe('ocioso')
  })

  it('resolve sprites para os 11 animais e o Maestro nas 5 poses, mantendo trabalhando igual ao avatar', () => {
    const characters = ['maestro', ...ANIMALS]
    for (const animal of characters) {
      const urls = POSES.map((pose) => spriteForPose(animal, pose))
      for (const url of urls) expect(url).toBeTruthy()
      expect(new Set(urls).size).toBe(5)
    }
    expect(spriteForPose('maestro', 'trabalhando')).toBe(maestroSprite)
  })

  it('OfficeScene aplica a pose correspondente ao UiState de cada mesa', () => {
    const states: UiState[] = ['running', 'needs_you', 'reviewing', 'blocked', 'idle', 'delivery_ready', 'plan_pending', 'failed', 'no_signal', 'unknown', 'running', 'reviewing']
    const characters = ['maestro', ...ANIMALS]
    const seats: SceneSeat[] = characters.map((animal, seat) => {
      const member: CastMember = {
        agentId: `agent-${seat}`,
        animal,
        sprite: spriteForPose(animal, 'trabalhando'),
        maestro: animal === 'maestro',
        seat
      }
      return { member, name: animal, state: states[seat] }
    })
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    for (let i = 0; i < seats.length; i++) {
      const expectedPose = poseForState[states[i]]
      expect(html).toContain(`data-pose="${expectedPose}"`)
      expect(html).toContain(`src="${spriteForPose(characters[i], expectedPose)}"`)
    }
  })

  it('gera todas as poses de forma determinística e no tamanho original (50x48 e 62x86)', () => {
    const dirA = mkdtempSync(join(tmpdir(), 'cerrado-art-a-'))
    const dirB = mkdtempSync(join(tmpdir(), 'cerrado-art-b-'))
    try {
      execFileSync(process.execPath, ['scripts/gerar-arte-cerrado.mjs', dirA])
      execFileSync(process.execPath, ['scripts/gerar-arte-cerrado.mjs', dirB])
      const filesA = readdirSync(dirA).sort()
      const filesB = readdirSync(dirB).sort()
      expect(filesA).toEqual(filesB)
      for (const file of filesA) {
        expect(readFileSync(join(dirA, file))).toEqual(readFileSync(join(dirB, file)))
      }
      const poseFile = (animal: string, pose: AgentPose) => join(dirA, pose === 'trabalhando' ? `${animal}.png` : `${animal}-${pose}.png`)
      for (const animal of ANIMALS) {
        const bytes = new Set<string>()
        for (const pose of POSES) {
          const file = poseFile(animal, pose)
          expect(pngDimensions(file)).toEqual({ w: 50, h: 48 })
          bytes.add(readFileSync(file).toString('base64'))
        }
        expect(bytes.size).toBe(5)
      }
      const maestroBytes = new Set<string>()
      for (const pose of POSES) {
        const file = poseFile('maestro', pose)
        expect(pngDimensions(file)).toEqual({ w: 62, h: 86 })
        maestroBytes.add(readFileSync(file).toString('base64'))
      }
      expect(maestroBytes.size).toBe(5)
    } finally {
      rmSync(dirA, { recursive: true, force: true })
      rmSync(dirB, { recursive: true, force: true })
    }
  }, 30_000) // Abre dois processos Node; sob carga passa dos 5 s padrão.
})

describe('escala inteira do pixel físico no Escritório', () => {
  const sizes: Array<[number, number]> = [[1586, 886], [768, 576], [572, 384], [1200, 606]]

  it('devolve sempre múltiplo inteiro do devicePixelRatio sem cortar miolo nem mais de 10% do cenário', () => {
    for (const ratio of [1, 2]) {
      for (const [width, height] of sizes) {
        const scale = sceneScale(width, height, ratio)
        expect(scale).toBeGreaterThan(0)
        expect(Number.isInteger(scale * ratio)).toBe(true)
        expect(scale * SCENE.core).toBeLessThanOrEqual(width)
        const stageHeight = scale * SCENE.h
        const verticalCrop = stageHeight > height ? (stageHeight - height) / stageHeight : 0
        expect(verticalCrop).toBeLessThanOrEqual(0.1 + 1e-9)
      }
    }
  })

  it('mantém escala 3x em 1586x886 (corte mínimo de 2px no topo, sem encolher a cena)', () => {
    expect(sceneScale(1586, 886, 1)).toBe(3)
    expect(sceneScale(1586, 886, 2)).toBe(3)
  })

  it('no Dividido a 1586x992 a coluna direita garante escala 2 com ratio 1 e 2 sem quebrar a coluna central', () => {
    const css = readFileSync('src/renderer/src/cerrado/cerrado.css', 'utf8')
    const match = css.match(/\.cz-work-area\.is-split\s*\{\s*grid-template-columns:\s*(\d+)px\s+minmax\((\d+)px,\s*1fr\)\s+minmax\(\d+px,\s*([\d.]+)vw\)/)
    expect(match).not.toBeNull()
    const leftW = Number(match![1])
    const centerMinW = Number(match![2])
    const rightVw = Number(match![3])
    const rightW = 1586 * (rightVw / 100)
    const centerW = 1586 - leftW - rightW
    // .is-split .cz-right tem padding: 8px (16px) e .cz-live tem border: 1px (2px).
    const sceneW = Math.floor(rightW - 18)
    expect(centerW).toBeGreaterThanOrEqual(centerMinW)
    expect(sceneScale(sceneW, 576, 1)).toBe(2)
    expect(sceneScale(sceneW, 576, 2)).toBe(2)
  })
})

describe('cenário estendido sem faixa lisa', () => {
  it('cenario.png estende piso, paredes e céu mantendo o recorte central 528x296 idêntico pixel a pixel', () => {
    const pad = SCENE.pad
    expect(pad.x).toBeGreaterThan(0)
    expect(pad.top).toBeGreaterThan(0)
    expect(pad.bottom).toBeGreaterThan(0)
    expect(SCENE.bgW).toBe(SCENE.w + pad.x * 2)
    expect(SCENE.bgH).toBe(SCENE.h + pad.top + pad.bottom)

    const { w, h, rgba } = decodePngCrop('src/renderer/assets/cerrado/cenario.png', pad.x, pad.top, SCENE.w, SCENE.h)
    expect({ w, h }).toEqual({ w: SCENE.bgW, h: SCENE.bgH })
    const sha = createHash('sha256').update(rgba).digest('hex')
    expect(sha).toBe(ORIGINAL_CORE_SCENARIO_SHA256)
  })

  it('o fundo estendido cobre todo o quadro em todos os tamanhos testados (sem faixa lisa)', () => {
    const viewports: Array<[number, number]> = [
      [1586, 886], [1440, 794], [1280, 694], // #/office em 1586x992, 1440x900, 1280x800
      [781, 576], [708, 484], [570, 384] // #/dividido em 1586x992, 1440x900, 1280x800
    ]
    for (const ratio of [1, 2]) {
      for (const [width, height] of viewports) {
        const scale = sceneScale(width, height, ratio)
        const top = Math.min(0, Math.round(height - SCENE.h * scale))
        const bgWidth = SCENE.bgW * scale
        const bgTop = top - SCENE.pad.top * scale
        const bgBottom = bgTop + SCENE.bgH * scale
        expect(bgWidth).toBeGreaterThanOrEqual(width)
        expect(bgTop).toBeLessThanOrEqual(0)
        expect(bgBottom).toBeGreaterThanOrEqual(height)
      }
    }
  })

  it('OfficeScene posiciona a imagem de fundo estendida preservando as posições relativas das mesas', () => {
    const member: CastMember = { agentId: 'm1', animal: 'maestro', sprite: maestroSprite, maestro: true, seat: 0 }
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats: [{ member, name: 'Maestro', state: 'running' }], onSelect: () => {} }))
    expect(html).toContain('class="cz-bg"')
    // A mesa 0 continua ancorada nas coordenadas do miolo 528x296 (x=121, y=134 -> left=(121-48)*3=219px, top=(134-84)*3=150px).
    expect(html).toContain('left:219px;top:150px')
  })
})

describe('etiquetas sem sobreposição', () => {
  it('ativa modo compacto automaticamente quando a escala é pequena demais para duas linhas', () => {
    expect(TWO_LINE_MIN_SCALE).toBe(2)
    expect(isCompactPlate(1, false)).toBe(true)
    expect(isCompactPlate(1.5, false)).toBe(true)
    expect(isCompactPlate(2, false)).toBe(false)
    expect(isCompactPlate(2.5, false)).toBe(false)
    expect(isCompactPlate(3, false)).toBe(false)
    expect(isCompactPlate(3, true)).toBe(true)
  })

  it('CSS limita largura da placa dentro da coluna (sem sobreposição horizontal) e trunca com reticências', () => {
    const css = readFileSync('src/renderer/src/cerrado/cerrado.css', 'utf8')
    const plateRule = css.match(/\.cz-plate\s*\{[^}]+\}/)?.[0] ?? ''
    const maxW = plateRule.match(/max-width:\s*([\d.]+)%/)
    expect(maxW).not.toBeNull()
    expect(Number(maxW![1])).toBeLessThanOrEqual(96)
    expect(plateRule).toContain('overflow: hidden')
    expect(css).toMatch(/\.cz-plate\s+strong[^{]*\{[^}]*text-overflow:\s*ellipsis/)
  })

  it('preserva nome completo no aria-label e mantém fonte mínima de 12px', () => {
    const longName = 'Mico-leão-dourado do Cerrado'
    const member: CastMember = { agentId: 'a1', animal: 'mico-leao-dourado', sprite: spriteForPose('mico-leao-dourado', 'trabalhando'), maestro: false, seat: 7 }
    const html = renderToStaticMarkup(createElement(OfficeScene, { compact: true, seats: [{ member, name: longName, state: 'needs_you', reason: 'Aguarda revisão' }], onSelect: () => {} }))
    expect(html).toContain(`aria-label="${longName}, Aguardando você, Aguarda revisão"`)
    expect(html).not.toContain('<small>')
    const fontMatch = html.match(/font-size:([\d.]+)px/)
    expect(fontMatch).not.toBeNull()
    expect(Number(fontMatch![1])).toBeGreaterThanOrEqual(12)
  })
})
