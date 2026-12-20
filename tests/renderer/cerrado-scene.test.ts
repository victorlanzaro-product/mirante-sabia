import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ANIMALS, POSES, miranteSprite, poseForState, sceneArt, spriteForPose, type AgentPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { flightOffset, isCompactPlate, MIRANTE_FLIGHT_MIN_WIDTH, MIRANTE_HOME, MIRANTE_PERCH_SWAP_MS, OfficeScene, shouldMiranteSortie, SCENE, sceneScale, seatFacing, seatPosition, TWO_LINE_MIN_SCALE, type OfficeSceneProps, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { uiStates, type UiState } from '../../src/renderer/src/ui/state-meta'

const pngDimensions = (file: string) => {
  const buf = readFileSync(file)
  // Assinatura PNG + IHDR (largura em 16..20, altura em 20..24).
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

const pngRenderData = (file: string) => {
  const buf = readFileSync(file)
  if (!buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error(`${file}: assinatura PNG inválida`)
  const chunks = new Map<string, Buffer[]>()
  let offset = 8
  let ended = false
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const end = offset + length + 12
    if (end > buf.length) throw new Error(`${file}: chunk PNG truncado`)
    const values = chunks.get(type) ?? []
    values.push(buf.subarray(offset + 8, offset + 8 + length))
    chunks.set(type, values)
    offset = end
    if (type === 'IEND') { ended = true; break }
  }
  if (!ended || offset !== buf.length) throw new Error(`${file}: PNG sem fim válido`)
  const readChunk = (type: string) => {
    const values = chunks.get(type)
    if (!values) throw new Error(`${file}: chunk ${type} ausente`)
    return Buffer.concat(values)
  }
  const header = readChunk('IHDR')
  if (header[8] !== 8 || header[9] !== 3 || header[12] !== 0) throw new Error(`${file}: formato PNG de sprite inesperado`)
  const width = header.readUInt32BE(0)
  const height = header.readUInt32BE(4)
  const scanlines = inflateSync(readChunk('IDAT'))
  const stride = width + 1
  if (scanlines.length !== stride * height) throw new Error(`${file}: tamanho de pixels PNG inválido`)
  const pixels = Buffer.alloc(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * stride
    if (scanlines[row] !== 0) throw new Error(`${file}: filtro PNG de sprite inesperado`)
    scanlines.copy(pixels, y * width, row + 1, row + stride)
  }
  return {
    header,
    palette: readChunk('PLTE'),
    transparency: readChunk('tRNS'),
    pixels
  }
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

  it('resolve sprites para os 11 animais e o Mirante nas 5 poses, mantendo trabalhando igual ao avatar', () => {
    const characters = ['mirante', ...ANIMALS]
    for (const animal of characters) {
      const urls = POSES.map((pose) => spriteForPose(animal, pose))
      for (const url of urls) expect(url).toBeTruthy()
      expect(new Set(urls).size).toBe(5)
    }
    expect(spriteForPose('mirante', 'trabalhando')).toBe(miranteSprite)
    expect(sceneArt.miranteFlight).toBeTruthy()
  })

  it('OfficeScene aplica a pose correspondente ao UiState de cada mesa e usa Y-sorting (Z = Y)', () => {
    const states: UiState[] = ['running', 'needs_you', 'reviewing', 'blocked', 'idle', 'delivery_ready', 'plan_pending', 'failed', 'no_signal', 'unknown', 'running', 'reviewing']
    const characters = ['mirante', ...ANIMALS]
    const seats: SceneSeat[] = characters.map((animal, seat) => {
      const member: CastMember = {
        agentId: `agent-${seat}`,
        animal,
        sprite: spriteForPose(animal, 'trabalhando'),
        mirante: animal === 'mirante',
        seat
      }
      return { member, name: animal, state: states[seat] }
    })
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    for (let i = 0; i < seats.length; i++) {
      const expectedPose = poseForState[states[i]]
      expect(html).toContain(`data-pose="${expectedPose}"`)
      if (characters[i] === 'mirante') {
        expect(html).toContain(`src="${spriteForPose('mirante', expectedPose)}"`)
        expect(html).toContain(`z-index:${MIRANTE_HOME.y}`)
      } else {
        expect(html).toContain(`src="${spriteForPose(characters[i], expectedPose)}"`)
        expect(html).toContain(`z-index:${seatPosition(i).y}`)
      }
    }
    // O piso não pode herdar a camada legada de placas: ela tem pointer-events: none e travava cliques.
    expect(html).toContain('class="cz-office-floor"')
    expect(html).not.toContain('cz-plates-layer')
    // Colunas da esquerda olham para direita (+1) e colunas da direita olham para esquerda (-1).
    expect(seatFacing(0)).toBe(1)
    expect(seatFacing(1)).toBe(1)
    expect(seatFacing(2)).toBe(-1)
    expect(seatFacing(3)).toBe(-1)
  })

  it('gera o cenário (mesas e cadeira) de forma determinística', () => {
    const dirA = mkdtempSync(join(tmpdir(), 'cerrado-art-a-'))
    const dirB = mkdtempSync(join(tmpdir(), 'cerrado-art-b-'))
    try {
      execFileSync(process.execPath, ['scripts/gerar-arte-cerrado.mjs', dirA])
      execFileSync(process.execPath, ['scripts/gerar-arte-cerrado.mjs', dirB])
      const filesA = readdirSync(dirA).sort()
      expect(filesA).toEqual(readdirSync(dirB).sort())
      for (const file of filesA) expect(readFileSync(join(dirA, file))).toEqual(readFileSync(join(dirB, file)))
      expect(filesA.some((file) => file.startsWith('maestro') || file.startsWith('mirante'))).toBe(false)
      expect(pngDimensions(join(dirA, 'mesa-0.png'))).toEqual({ w: 102, h: 48 })
      expect(pngDimensions(join(dirA, 'cadeira.png'))).toEqual({ w: 32, h: 48 })
    } finally {
      rmSync(dirA, { recursive: true, force: true })
      rmSync(dirB, { recursive: true, force: true })
    }
  }, 30_000)

  it('gera os personagens de forma determinística, iguais em pixels aos PNGs versionados', () => {
    const dirA = mkdtempSync(join(tmpdir(), 'cerrado-elenco-a-'))
    const dirB = mkdtempSync(join(tmpdir(), 'cerrado-elenco-b-'))
    const assets = join(process.cwd(), 'src/renderer/assets/cerrado')
    try {
      execFileSync(process.execPath, ['ferramentas/sprites/gerar-sprites.mjs', dirA])
      execFileSync(process.execPath, ['ferramentas/sprites/gerar-sprites.mjs', dirB])
      const filesA = readdirSync(dirA).sort()
      expect(filesA).toEqual(readdirSync(dirB).sort())
      for (const file of filesA) {
        expect(readFileSync(join(dirA, file))).toEqual(readFileSync(join(dirB, file)))
        // zlib pode gerar IDAT diferente entre plataformas; paleta e índices de pixel devem ser iguais.
        expect(pngRenderData(join(assets, file))).toEqual(pngRenderData(join(dirA, file)))
      }
      const poseFile = (animal: string, pose: AgentPose) => join(dirA, pose === 'trabalhando' ? `${animal}.png` : `${animal}-${pose}.png`)
      for (const animal of ['mirante', ...ANIMALS]) {
        const bytes = new Set<string>()
        for (const pose of POSES) {
          const file = poseFile(animal, pose)
          expect(pngDimensions(file)).toEqual({ w: 64, h: 64 })
          // PNG indexado (tipo de cor 3).
          expect(readFileSync(file)[25]).toBe(3)
          bytes.add(readFileSync(file).toString('base64'))
        }
        expect(bytes.size).toBe(5)
      }
      expect(pngDimensions(join(dirA, 'mirante-voando.png'))).toEqual({ w: 128, h: 64 })
      expect(readdirSync(assets).some((file) => file.startsWith('maestro'))).toBe(false)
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

  it('OfficeScene posiciona o Mirante no corredor central com Y-sort real e pose conforme o estado (sem patrulha sintética)', () => {
    const member: CastMember = { agentId: 'm1', animal: 'mirante', sprite: miranteSprite, mirante: true, seat: 0 }
    const runningHtml = renderToStaticMarkup(createElement(OfficeScene, { seats: [{ member, name: 'Mirante', state: 'running' }], onSelect: () => {} }))
    expect(runningHtml).toContain('class="cz-bg cz-office-backdrop"')
    expect(runningHtml).toContain(`z-index:${MIRANTE_HOME.y}`)
    expect(runningHtml).toContain(`src="${spriteForPose('mirante', 'trabalhando')}"`)
    expect(runningHtml).not.toContain('cz-mirante-walk')

    const idleHtml = renderToStaticMarkup(createElement(OfficeScene, { seats: [{ member, name: 'Mirante', state: 'idle' }], onSelect: () => {} }))
    expect(idleHtml).toContain('data-pose="ocioso"')
    expect(idleHtml).toContain(`src="${spriteForPose('mirante', 'ocioso')}"`)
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
      member: { agentId: `agent-${seat}`, animal: ANIMALS[seat % ANIMALS.length], sprite: spriteForPose(ANIMALS[seat % ANIMALS.length], 'trabalhando'), mirante: false, seat },
      name: `Agente ${seat + 1}`,
      state: seat === 17 ? 'needs_you' : 'running'
    }))
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: () => {} }))
    expect(html).toContain('aria-label="Salas do Escritório"')
    expect(html).toContain('Sala 1')
    expect(html).toContain('Sala 2')
    expect(html).toContain('cz-room-attention')
    expect(html).toContain('cz-chair')
    expect(html).not.toContain('cz-monitor-glow')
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
    const member: CastMember = { agentId: 'a1', animal: 'mico-leao-dourado', sprite: spriteForPose('mico-leao-dourado', 'trabalhando'), mirante: false, seat: 7 }
    const html = renderToStaticMarkup(createElement(OfficeScene, { compact: true, seats: [{ member, name: longName, state: 'needs_you', reason: 'Aguarda revisão' }], onSelect: () => {} }))
    expect(html).toContain(`aria-label="${longName}, Aguardando você, Aguarda revisão, em primeiro plano"`)
    expect(html).not.toContain('<small>')
    const fontMatch = html.match(/font-size:([\d.]+)px/)
    expect(fontMatch).not.toBeNull()
    expect(Number(fontMatch![1])).toBeGreaterThanOrEqual(12)
  })
})

type SceneElement = ReactElement<Record<string, unknown>>

/** Monta a OfficeScene sem DOM, guardando o estado entre renderizações para que o onClick real mude o filtro. */
function mountScene(props: Omit<OfficeSceneProps, 'onSelect'>) {
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const slots: unknown[] = []
  const elements = (): SceneElement[] => {
    const previous = internals.H
    let cursor = 0
    internals.H = {
      useState: (init: unknown) => {
        const slot = cursor++
        if (!(slot in slots)) slots[slot] = typeof init === 'function' ? (init as () => unknown)() : init
        return [slots[slot], (next: unknown) => { slots[slot] = next }]
      },
      useEffect: () => {},
      useLayoutEffect: () => {},
      useMemo: (fn: () => unknown) => fn(),
      useRef: (init: unknown) => {
        const slot = cursor++
        if (!(slot in slots)) slots[slot] = { current: init }
        return slots[slot]
      }
    }
    const collect = (node: ReactNode): SceneElement[] => {
      if (Array.isArray(node)) return node.flatMap(collect)
      if (!isValidElement(node)) return []
      const element = node as SceneElement
      if (typeof element.type === 'function') return collect((element.type as (p: unknown) => ReactNode)(element.props))
      return [element, ...collect(element.props.children as ReactNode)]
    }
    try {
      return collect(createElement(OfficeScene, { ...props, onSelect: () => {} }))
    } finally {
      internals.H = previous
    }
  }
  const classes = (element: SceneElement) => String(element.props.className ?? '').split(' ')
  const filters = () => elements().filter((element) => classes(element).includes('cz-office-filter'))
  return {
    click: (label: string) => {
      const button = filters().find((element) => element.props.children === label)
      expect(button, `filtro ${label}`).toBeDefined()
      ;(button!.props.onClick as () => void)()
    },
    pressed: () => filters().filter((element) => element.props['aria-pressed'] === true).map((element) => element.props.children),
    active: () => filters().filter((element) => classes(element).includes('is-active')).map((element) => element.props.children),
    /** Nomes (início do aria-label) das mesas esmaecidas, incluindo o Mirante. */
    dimmed: () => elements().filter((element) => classes(element).includes('is-dimmed')).map((element) => String(element.props['aria-label']).split(',')[0])
  }
}

// Agentes fictícios: o nome de cada worker é o próprio estado.
const workerSeat = (state: UiState, seat: number): SceneSeat => {
  const animal = ANIMALS[seat % ANIMALS.length]
  return { member: { agentId: `worker-${seat}`, animal, sprite: spriteForPose(animal, 'trabalhando'), mirante: false, seat }, name: state, state }
}
const miranteSeat = (state: UiState): SceneSeat => ({
  member: { agentId: 'maestro', animal: 'mirante', sprite: miranteSprite, mirante: true, seat: 0 }, name: 'Mirante', state
})
const renderScene = (props: Omit<OfficeSceneProps, 'onSelect'>) => renderToStaticMarkup(createElement(OfficeScene, { ...props, onSelect: () => {} }))

describe('HUD e filtros do Escritório', () => {
  const working: UiState[] = ['running', 'reviewing']
  const attention: UiState[] = ['needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed']
  const squad = [miranteSeat('running'), ...uiStates.map((state, index) => workerSeat(state, index + 1))]

  it('conta agentes, ativos e quem precisa de você, incluindo o Mirante', () => {
    const html = renderScene({ seats: squad })
    expect(html).toContain(`<strong>${uiStates.length + 1}</strong> agentes`)
    expect(html).toContain('<strong>3</strong> ativos')
    expect(html).toContain('<span class="cz-office-stat is-attention"><strong>5</strong> precisando de você')
  })

  it('soma as outras salas e o Mirante nas contagens', () => {
    const otherRoom = [workerSeat('running', 16), workerSeat('failed', 17)]
    const html = renderScene({ seats: [miranteSeat('needs_you'), workerSeat('reviewing', 1), ...otherRoom] })
    expect(html).toContain('<strong>4</strong> agentes')
    expect(html).toContain('<strong>2</strong> ativos')
    expect(html).toContain('<strong>2</strong> precisando de você')
  })

  it('não destaca a contagem de atenção quando ninguém precisa de você', () => {
    const html = renderScene({ seats: [miranteSeat('running'), workerSeat('idle', 1)] })
    expect(html).toContain('<span class="cz-office-stat"><strong>0</strong> precisando de você')
  })

  it('não mostra HUD nem filtros no modo compacto', () => {
    const html = renderScene({ seats: squad, compact: true })
    expect(html).not.toContain('cz-office-hud')
    expect(html).not.toContain('cz-office-filter')
  })

  it('no Dividido mostra uma fileira de quatro mesas e deixa o resto para a próxima', () => {
    const seats = [miranteSeat('idle'), ...Array.from({ length: 6 }, (_, index) => {
      const seat = workerSeat('running', index + 1)
      return { ...seat, name: `Agente ${index + 1}`, member: { ...seat.member, agentId: `agent-${index + 1}` } }
    })]
    const html = renderScene({ seats, compact: true })
    expect(html.match(/class="cz-pod /g)).toHaveLength(4)
    expect(html).toContain('aria-label="Fileiras do Escritório"')
    expect(html).toContain('1 de 2')
    expect(html).toContain('>Agente 1<')
    expect(html).not.toContain('>Agente 5<')
    const later = renderScene({ seats, compact: true, selectedAgentId: 'agent-5' })
    expect(later).toContain('2 de 2')
    expect(later).toContain('>Agente 5<')
    expect(later).not.toContain('>Agente 1<')
  })

  it('começa em Todos e cada filtro esmaece somente quem está fora dele', () => {
    const scene = mountScene({ seats: squad })
    expect(scene.pressed()).toEqual(['Todos'])
    expect(scene.active()).toEqual(['Todos'])
    expect(scene.dimmed()).toEqual([])

    scene.click('Trabalhando')
    expect(scene.pressed()).toEqual(['Trabalhando'])
    expect(scene.active()).toEqual(['Trabalhando'])
    expect(scene.dimmed()).toEqual(uiStates.filter((state) => !working.includes(state)))

    scene.click('Precisa de você')
    expect(scene.pressed()).toEqual(['Precisa de você'])
    expect(scene.active()).toEqual(['Precisa de você'])
    expect(scene.dimmed()).toEqual(['Mirante', ...uiStates.filter((state) => !attention.includes(state))])

    scene.click('Todos')
    expect(scene.pressed()).toEqual(['Todos'])
    expect(scene.dimmed()).toEqual([])
  })

  it('o CSS esmaece tanto as mesas quanto o Mirante quando recebem is-dimmed', () => {
    const css = readFileSync('src/renderer/src/cerrado/office-floor.css', 'utf8')
    const dimmedRules = [...css.matchAll(/([^{}]*\.is-dimmed[^{}]*)\{([^}]*)\}/g)].filter((rule) => /opacity:\s*0?\.\d+/.test(rule[2]))
    const selectors = dimmedRules.map((rule) => rule[1]).join(',')
    expect(selectors).toContain('button.cz-pod.is-dimmed')
    expect(selectors).toContain('button.cz-mirante-pod.is-dimmed')
  })
})

describe('escritório que reage ao trabalho', () => {
  it('mostra a frase no balão e o arquivo no monitor, e deixa a tela quieta sem atividade', () => {
    const working = workerSeat('running', 1)
    working.line = 'Priorize o caminho crítico.'
    working.screen = 'calculadora.ts'
    const quiet = workerSeat('running', 2)
    const failed = workerSeat('failed', 3)
    failed.line = 'npm test não passou'
    const html = renderScene({ seats: [working, quiet, failed] })
    expect(html).toContain('Priorize o caminho crítico.')
    expect(html).toContain('class="cz-screen-name"')
    expect(html).toContain('calculadora.ts')
    expect(html).toContain('npm test não passou')
    expect(html).not.toContain('! Revisar')
    expect(html).not.toContain('! Ação')
    const quietHtml = html.slice(html.indexOf('data-agent-id="worker-2"'), html.indexOf('data-agent-id="worker-3"'))
    expect(quietHtml).not.toContain('cz-monitor-glow')
    expect(quietHtml).not.toContain('cz-screen-name')
  })

  it('sem sinal para o movimento, apaga o monitor e diz Sem sinal', () => {
    const seat = workerSeat('no_signal', 1)
    seat.line = 'Sem sinal'
    const html = renderScene({ seats: [seat] })
    expect(html).toContain('data-signal="off"')
    expect(html).toContain('>Sem sinal<')
    expect(html).not.toContain('cz-monitor-glow')
    const css = readFileSync('src/renderer/src/cerrado/office-floor.css', 'utf8')
    expect(css).toMatch(/\[data-signal='off'\][\s\S]*animation:\s*none/)
  })

  it('leva o revisor para a mesa do dev e esvazia a cadeira dele', () => {
    const dev = workerSeat('idle', 1)
    dev.member = { ...dev.member, agentId: 'dev' }
    dev.name = 'Dev'
    const reviewer = workerSeat('reviewing', 2)
    reviewer.member = { ...reviewer.member, agentId: 'rev' }
    reviewer.name = 'Revisor'
    reviewer.line = 'olhando o diff'
    reviewer.screen = 'Lista.tsx'
    reviewer.visitHostId = 'dev'
    reviewer.visitKind = 'review'
    const html = renderScene({ seats: [dev, reviewer] })
    expect(html).toContain('data-visit="review"')
    expect(html).toContain('is-away')
    expect(html).toContain('data-phase="joined"')
    expect(html).toContain('na mesa de Dev')
    expect(html).toContain('com visita de Revisor')
    expect(html).toContain('Lista.tsx')
    expect(html).toContain('olhando o diff')
    const host = html.slice(html.indexOf('data-agent-id="dev"'), html.indexOf('is-away'))
    expect(host).toContain('Lista.tsx')
    expect(host).toContain('olhando o diff')
    expect(host).not.toContain('is-away')
  })

  it('cansa a pose, traz para a frente quem espera há mais tempo e deixa a fila parada ao lado', () => {
    const tired = workerSeat('running', 1)
    tired.fatigue = 'slumped'
    tired.screen = 'app.ts'
    const front = workerSeat('needs_you', 2)
    front.since = '2026-12-18T09:00:00.000Z'
    front.line = 'entrega pronta'
    const later = workerSeat('failed', 3)
    later.since = '2026-12-18T11:00:00.000Z'
    const dev = workerSeat('idle', 4)
    dev.member = { ...dev.member, agentId: 'dev' }
    dev.name = 'Dev'
    const reviewer = workerSeat('reviewing', 5)
    reviewer.member = { ...reviewer.member, agentId: 'rev' }
    reviewer.visitHostId = 'dev'
    reviewer.visitKind = 'review'
    reviewer.visitPhase = 'waiting'
    const html = renderScene({ seats: [tired, front, later, dev, reviewer] })
    expect(html).toContain('data-fatigue="slumped"')
    expect(html).toContain('data-phase="waiting"')
    expect(html).toContain('esperando ao lado de Dev')
    const frontHtml = html.slice(html.indexOf('data-agent-id="worker-2"'), html.indexOf('data-agent-id="worker-3"'))
    expect(frontHtml).toContain('is-forward')
    expect(frontHtml).toContain('em primeiro plano')
    const laterHtml = html.slice(html.indexOf('data-agent-id="worker-3"'), html.indexOf('data-agent-id="dev"'))
    expect(laterHtml).not.toContain('is-forward')
  })
})

describe('voo do Mirante', () => {
  const workers = [workerSeat('running', 1), workerSeat('reviewing', 2)]

  it('faz voos curtos quando há workers ativos e ele não está esperando nem bloqueado', () => {
    for (const state of uiStates.filter((item) => !['esperando', 'bloqueado'].includes(poseForState[item]))) {
      expect(renderScene({ seats: [miranteSeat(state), ...workers] }), state).toContain('class="cz-mirante-zone is-sortie"')
    }
  })

  it('voa também quando espera alguém, e fica parado quando está bloqueado', () => {
    for (const state of ['needs_you', 'delivery_ready', 'plan_pending'] as const) {
      expect(renderScene({ seats: [miranteSeat(state), ...workers] }), state).toContain('class="cz-mirante-zone is-sortie"')
    }
    for (const state of ['blocked', 'failed'] as const) {
      expect(renderScene({ seats: [miranteSeat(state), ...workers] }), state).toContain('class="cz-mirante-zone"')
      expect(renderScene({ seats: [miranteSeat(state), ...workers] }), state).not.toContain('is-sortie')
    }
  })

  it('fica parado sem workers na sala e no modo compacto', () => {
    expect(renderScene({ seats: [miranteSeat('running')] })).toContain('class="cz-mirante-zone"')
    expect(renderScene({ seats: [miranteSeat('running'), ...workers], compact: true })).toContain('class="cz-mirante-zone"')
  })
})

describe('poleiro e voo do sabiá', () => {
  const workers = [workerSeat('running', 1), workerSeat('reviewing', 2)]

  it('pousa no galho de ipê, com sprite pousado, folha de voo e sombra, e marca as mesas para o destino do voo', () => {
    const html = renderScene({ seats: [miranteSeat('running'), ...workers] })
    expect(html).toContain(`class="cz-mirante-perch" src="${sceneArt.perch}"`)
    expect(html).toContain(`class="cz-mirante-perched" src="${spriteForPose('mirante', 'trabalhando')}"`)
    expect(html).toContain('class="cz-mirante-flier"')
    expect(html).toContain(sceneArt.miranteFlight)
    expect(html).toContain('class="cz-mirante-shadow"')
    expect(html).toContain('data-agent-id="maestro"')
    expect(html).not.toContain('is-delegating')
  })

  it('mede o pouso a partir do poleiro, sem usar o deslocamento do arco', () => {
    const perched = flightOffset({ left: 400, top: 200, width: 68, height: 68 }, { left: 180, top: 420 })
    const sameDeskSeenMidArc = flightOffset({ left: 400, top: 200, width: 68, height: 68 }, { left: 180, top: 420 })
    expect(sameDeskSeenMidArc).toEqual(perched)
    expect(perched).toEqual({ dx: 180 + 30 - (400 + 34), dy: 420 + 70 - (200 + 68) })
  })

  it('a regra do voo curto segue a pose, os workers, o balão ocioso e o modo compacto', () => {
    expect(shouldMiranteSortie({ showIdleCta: false, workers: 2, pose: 'trabalhando' })).toBe(true)
    expect(shouldMiranteSortie({ showIdleCta: false, workers: 0, pose: 'trabalhando' })).toBe(false)
    expect(shouldMiranteSortie({ showIdleCta: true, workers: 2, pose: 'ocioso' })).toBe(false)
    expect(shouldMiranteSortie({ compact: true, showIdleCta: false, workers: 2, pose: 'trabalhando' })).toBe(false)
    expect(shouldMiranteSortie({ showIdleCta: false, workers: 2, pose: 'esperando' })).toBe(true)
    expect(shouldMiranteSortie({ showIdleCta: false, workers: 2, pose: 'bloqueado' })).toBe(false)
    expect(MIRANTE_FLIGHT_MIN_WIDTH).toBe(1081)
  })

  it('o CSS pausa o voo no hover, mantém o sabiá voando com movimento reduzido e não voa abaixo de 1080px', () => {
    const css = readFileSync('src/renderer/src/cerrado/office-floor.css', 'utf8')
    expect(css).not.toMatch(/patrol|cz-mirante-corridor/)
    expect(css).toMatch(/\.cz-mirante-pod:hover :is\([^)]*\.cz-mirante-bird[^)]*\)\s*\{\s*animation-play-state: paused;/)
    expect(css).not.toContain('cz-mirante-perch-swap')
    expect(MIRANTE_PERCH_SWAP_MS).toBeGreaterThan(1000)
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((match) => match[1]).join('\n')
    expect(reduced).toContain('cz-mirante-sortie 8s ease-in-out infinite !important')
    expect(css).toContain('z-index: 50')
    expect(css).toContain('pointer-events: none')
    expect(reduced).not.toContain('is-perch-swap')
    const narrow = css.slice(css.lastIndexOf('@media (max-width: 1080px)'))
    expect(narrow).toContain('.cz-mirante-zone.is-sortie :is(.cz-mirante-bird, .cz-mirante-flier, .cz-mirante-shadow)')
    expect(narrow).toContain('animation: none')
  })
})
