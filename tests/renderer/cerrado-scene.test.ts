import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ANIMALS, POSES, maestroSprite, poseForState, spriteForPose, type AgentPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { OfficeScene, SCENE, sceneScale, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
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
  })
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
})
