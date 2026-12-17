import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ANIMALS, POSES, maestroSprite, poseForState, sceneArt, spriteForPose, type AgentPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { isCompactPlate, MAESTRO_HOME, OfficeScene, SCENE, sceneScale, seatFacing, seatPosition, TWO_LINE_MIN_SCALE, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { uiStates, type UiState } from '../../src/renderer/src/ui/state-meta'

const pngDimensions = (file: string) => {
  const buf = readFileSync(file)
  // Assinatura PNG + IHDR (largura em 16..20, altura em 20..24).
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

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
    expect(sceneArt.maestroBody).toBeTruthy()
    expect(sceneArt.maestroWalk).toBeTruthy()
  })

  it('OfficeScene aplica a pose correspondente ao UiState de cada mesa e usa Y-sorting (Z = Y)', () => {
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
      if (characters[i] === 'maestro') {
        expect(html).toContain(`src="${spriteForPose('maestro', expectedPose)}"`)
        expect(html).toContain(`z-index:${MAESTRO_HOME.y}`)
      } else {
        expect(html).toContain(`src="${spriteForPose(characters[i], expectedPose)}"`)
        expect(html).toContain(`z-index:${seatPosition(i).y}`)
      }
    }
    // Placas organizadas em camada limpa sem sobreposição.
    expect(html).toContain('cz-plates-layer')
    // Colunas da esquerda olham para direita (+1) e colunas da direita olham para esquerda (-1).
    expect(seatFacing(0)).toBe(1)
    expect(seatFacing(1)).toBe(1)
    expect(seatFacing(2)).toBe(-1)
    expect(seatFacing(3)).toBe(-1)
  })

  it('gera todas as poses de forma determinística no grid travado (64x64, Maestro corpo 64x80 e andando 256x80)', () => {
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
      for (const animal of ['maestro', ...ANIMALS]) {
        const bytes = new Set<string>()
        for (const pose of POSES) {
          const file = poseFile(animal, pose)
          expect(pngDimensions(file)).toEqual({ w: 64, h: 64 })
          bytes.add(readFileSync(file).toString('base64'))
        }
        expect(bytes.size).toBe(5)
      }
      expect(pngDimensions(join(dirA, 'maestro-corpo.png'))).toEqual({ w: 64, h: 80 })
      expect(pngDimensions(join(dirA, 'maestro-andando.png'))).toEqual({ w: 256, h: 80 })
      expect(pngDimensions(join(dirA, 'mesa-0.png'))).toEqual({ w: 102, h: 48 })
      expect(pngDimensions(join(dirA, 'cadeira.png'))).toEqual({ w: 32, h: 48 })
    } finally {
      rmSync(dirA, { recursive: true, force: true })
      rmSync(dirB, { recursive: true, force: true })
    }
  }, 30_000)
})

describe('escala inteira do pixel físico no Escritório', () => {
  const sizes: Array<[number, number]> = [[1586, 886], [1280, 694], [781, 576], [768, 576]]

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

  it('mantém escala 2x em 1586x886 e 1x em 781x576 (resolução nativa 768x452)', () => {
    expect(sceneScale(1586, 886, 1)).toBe(2)
    expect(sceneScale(1586, 886, 2)).toBe(2)
    expect(sceneScale(781, 576, 1)).toBe(1)
    expect(sceneScale(781, 576, 2)).toBe(1)
  })
})

describe('cenário estendido sem faixa lisa', () => {
  it('cenario.png tem resolução nativa 768x452 com margens estendidas (1448x876)', () => {
    const pad = SCENE.pad
    expect(SCENE.w).toBe(768)
    expect(SCENE.h).toBe(452)
    expect(pad.x).toBeGreaterThan(0)
    expect(pad.top).toBeGreaterThan(0)
    expect(pad.bottom).toBeGreaterThan(0)
    expect(SCENE.bgW).toBe(SCENE.w + pad.x * 2)
    expect(SCENE.bgH).toBe(SCENE.h + pad.top + pad.bottom)
    expect(pngDimensions('src/renderer/assets/cerrado/cenario.png')).toEqual({ w: SCENE.bgW, h: SCENE.bgH })
  })

  it('o fundo estendido cobre todo o quadro em todos os tamanhos testados (sem faixa lisa)', () => {
    const viewports: Array<[number, number]> = [
      [1586, 886], [1440, 794], [1280, 694],
      [781, 576], [768, 484], [570, 384]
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

  it('OfficeScene posiciona o Maestro no corredor central com Y-sort real e pose conforme o estado (sem patrulha sintética)', () => {
    const member: CastMember = { agentId: 'm1', animal: 'maestro', sprite: maestroSprite, maestro: true, seat: 0 }
    const runningHtml = renderToStaticMarkup(createElement(OfficeScene, { seats: [{ member, name: 'Maestro', state: 'running' }], onSelect: () => {} }))
    expect(runningHtml).toContain('class="cz-bg cz-office-backdrop"')
    expect(runningHtml).toContain(`z-index:${MAESTRO_HOME.y}`)
    expect(runningHtml).toContain(`src="${spriteForPose('maestro', 'trabalhando')}"`)
    expect(runningHtml).not.toContain('cz-maestro-walk')

    const idleHtml = renderToStaticMarkup(createElement(OfficeScene, { seats: [{ member, name: 'Maestro', state: 'idle' }], onSelect: () => {} }))
    expect(idleHtml).toContain('data-pose="ocioso"')
    expect(idleHtml).toContain(`src="${spriteForPose('maestro', 'ocioso')}"`)
  })
})

describe('etiquetas sem sobreposição', () => {
  it('ativa modo compacto automaticamente quando a escala é menor que 1x ou compact=true', () => {
    expect(TWO_LINE_MIN_SCALE).toBe(1)
    expect(isCompactPlate(0.5, false)).toBe(true)
    expect(isCompactPlate(1, false)).toBe(false)
    expect(isCompactPlate(2, false)).toBe(false)
    expect(isCompactPlate(2, true)).toBe(true)
  })

  it('espaçamento vertical entre fileiras impede que a placa de cima cubra a cabeça do animal abaixo', () => {
    const [row0, row1, row2, row3] = SCENE.labelTops
    // Cada animal começa em y - 78; a placa fica em y + 2 com ~34px de altura nativa.
    expect(row1 - 78).toBeGreaterThanOrEqual(row0 + 38)
    expect(row2 - 78).toBeGreaterThanOrEqual(row1 + 38)
    expect(row3 - 78).toBeGreaterThanOrEqual(row2 + 38)
  })

  it('com mais de 16 agentes cria seletor de salas com indicadores de trabalho e atenção e renderiza cadeiras', () => {
    const seats: SceneSeat[] = Array.from({ length: 18 }, (_, seat) => ({
      member: { agentId: `agent-${seat}`, animal: ANIMALS[seat % ANIMALS.length], sprite: spriteForPose(ANIMALS[seat % ANIMALS.length], 'trabalhando'), maestro: false, seat },
      name: `Agente ${seat + 1}`,
      state: seat === 17 ? 'needs_you' : 'running'
    }))
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(html).toContain('aria-label="Salas do Escritório"')
    expect(html).toContain('Sala 1')
    expect(html).toContain('Sala 2')
    expect(html).toContain('cz-room-attention')
    expect(html).toContain('cz-chair')
    expect(html).toContain('cz-monitor-glow')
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
