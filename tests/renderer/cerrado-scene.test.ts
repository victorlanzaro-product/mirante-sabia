import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANIMALS, POSES, miranteSprite, poseForState, sceneArt, spriteForPose, type AgentPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { flightOffset, measureCardSpot, MIRANTE_PERCH_SWAP_MS, OfficeScene, seatPosition, type OfficeSceneProps, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import { estiloDaCaixa, posicoesDaFloresta } from '../../src/renderer/src/cerrado/floresta-posicoes'
import { deskFatigue } from '../../src/renderer/src/cerrado/office-desk'
import { LanguageContext } from '../../src/renderer/src/idiomas/useTexts'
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

  it('OfficeScene aplica a pose correspondente ao UiState de cada agente, clareira por clareira', () => {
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
    // Escolher o agente 9 abre a segunda clareira.
    const pagesHtml = ['agent-1', 'agent-9'].map((selectedAgentId) => renderToStaticMarkup(createElement(OfficeScene, { seats, selectedAgentId, onSelect: () => {} })))
    const html = pagesHtml[0]
    for (let i = 0; i < seats.length; i++) {
      const html = pagesHtml[seatPosition(i).page]
      const expectedPose = poseForState[states[i]]
      expect(html).toContain(`data-pose="${expectedPose}"`)
      expect(html).toContain(`src="${spriteForPose(characters[i], expectedPose)}"`)
    }
    // O piso não pode herdar a camada legada de placas: ela tem pointer-events: none e travava cliques.
    expect(html).toContain('class="cz-office-floor"')
    expect(html).not.toContain('cz-plates-layer')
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

// Agentes fictícios: o nome de cada worker é o próprio estado.
const workerSeat = (state: UiState, seat: number): SceneSeat => {
  const animal = ANIMALS[seat % ANIMALS.length]
  return { member: { agentId: `worker-${seat}`, animal, sprite: spriteForPose(animal, 'trabalhando'), mirante: false, seat }, name: state, state }
}
const miranteSeat = (state: UiState): SceneSeat => ({
  member: { agentId: 'maestro', animal: 'mirante', sprite: miranteSprite, mirante: true, seat: 0 }, name: 'Mirante', state
})
const renderScene = (props: Omit<OfficeSceneProps, 'onSelect'>) => renderToStaticMarkup(createElement(OfficeScene, { ...props, onSelect: () => {} }))

const team = (count: number): SceneSeat[] => [miranteSeat('running'), ...Array.from({ length: count }, (_, index) => ({ ...workerSeat('running', index + 1), name: `Agente ${index + 1}` }))]
const labels = (html: string) => [...html.matchAll(/<button[^>]*data-agent-id[^>]*aria-label="([^",]*)/g)].map((match) => match[1])

describe('clareiras do Escritório', () => {
  it.each([[0, 1], [1, 1], [8, 1], [9, 2], [12, 2], [16, 2], [17, 3]])('com %i agentes abre %i clareira(s), sempre com o Mirante e oito lugares', (count, pages) => {
    const seats = team(count)
    for (let page = 0; page < pages; page++) {
      const first = page * 8 + 1
      const here = Math.min(8, count - page * 8)
      const html = renderScene({ seats, selectedAgentId: count ? `worker-${first}` : undefined, onCreateAgentAtSeat: () => {} })
      expect(labels(html)).toEqual(['Mirante', ...Array.from({ length: here }, (_, index) => `Agente ${first + index}`)])
      expect(html.match(/aria-label="Criar agente neste lugar livre"/g) ?? []).toHaveLength(8 - here)
      if (here < 8) expect(html).toContain(`<strong>+${8 - here}</strong> ${here === 7 ? 'lugar livre' : 'lugares livres'}`)
      else expect(html).not.toContain('lugares livres')
      for (const { x, y } of posicoesDaFloresta(0, 0).clareiras) expect(html).toContain(`left:${x}px;top:${y}px`)
      const pager = [...html.matchAll(/<span>Clareira (\d)<\/span><small>(\d+)<\/small>/g)].map((match) => [Number(match[1]), Number(match[2])])
      // O número da clareira conta só os agentes dela, sem o Mirante.
      expect(pager).toEqual(pages === 1 ? [] : Array.from({ length: pages }, (_, index) => [index + 1, Math.min(8, count - index * 8)]))
    }
  })

  it('em inglês não sobra texto do Escritório em português', () => {
    const html = renderToStaticMarkup(createElement(LanguageContext.Provider, { value: 'en' }, createElement(OfficeScene, { seats: team(9), onSelect: () => {}, onCreateAgentAtSeat: () => {} })))
    expect(html).toContain('Clearing 2')
    expect(html).toContain('aria-label="Office clearings"')
    expect(html).toContain('>Waiting for you<')
    expect(html).not.toMatch(/Clareira|Lugar livre|Criar agente|agentes|cz-office-filter[^>]*>(?:Trabalhando|Esperando você)</)
  })

  it('avisa trabalho e atenção de cada clareira', () => {
    const seats = team(10)
    seats[10] = { ...seats[10], state: 'needs_you' }
    const html = renderScene({ seats })
    expect(html).toContain('aria-label="Clareiras do Escritório"')
    expect(html).toContain('cz-room-attention')
    expect(html).toContain('cz-room-working')
  })

  it('o Mirante fica no lugar dele, com pose conforme o estado e sem passeio', () => {
    const html = renderScene({ seats: [miranteSeat('idle')] })
    const { left, top } = estiloDaCaixa(posicoesDaFloresta(0, 0).mirante)
    expect(html).toContain(`class="cz-mirante-zone" style="left:${left}px;top:${top}px`)
    expect(html).toContain('data-pose="ocioso"')
    expect(html).not.toMatch(/cz-office-backdrop|cz-chair|cz-mirante-walk/)
  })
})

describe('cartão do agente e planta', () => {
  const taken = team(8).map((seat) => seat.member)
  const card = { offsetWidth: 380, offsetHeight: 420 }
  const spot = (clientWidth: number, clientHeight: number, open?: boolean, id = 'worker-5') => measureCardSpot({ clientWidth, clientHeight }, card, taken, id, open)

  it('em janela pequena espera a pessoa abrir; em janela larga abre sozinho', () => {
    for (const [w, h] of [[980, 541], [1024, 561]]) {
      expect(spot(w, h)).toEqual({ side: 'hidden' })
      expect(spot(w, h, true)).toEqual({ side: 'panel' })
    }
    expect(spot(1440, 761).side).not.toBe('hidden')
  })

  it('não abre depois de fechado nem quando o agente está em outra clareira', () => {
    expect(spot(1440, 761, false)).toEqual({ side: 'hidden' })
    expect(spot(1440, 761, true, 'worker-9')).toEqual({ side: 'hidden' })
  })
})

describe('etiquetas sem sobreposição', () => {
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
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats: [{ member, name: longName, state: 'needs_you', reason: 'Aguarda revisão' }], onSelect: () => {} }))
    expect(html).toContain(`aria-label="${longName}, Esperando você, Aguarda revisão, espera você há mais tempo"`)
    const fontMatch = html.match(/font-size:([\d.]+)px/)
    expect(fontMatch).not.toBeNull()
    expect(Number(fontMatch![1])).toBeGreaterThanOrEqual(12)
  })
})

type SceneElement = ReactElement<Record<string, unknown>>

/** Monta a OfficeScene sem DOM, guardando o estado entre renderizações para que o onClick real mude o filtro. */
function mountScene(initial: Omit<OfficeSceneProps, 'onSelect'>) {
  let props = initial
  let effects: Array<() => unknown> = []
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const slots: unknown[] = []
  const elements = (): SceneElement[] => {
    const previous = internals.H
    let cursor = 0
    effects = []
    internals.H = {
      useState: (init: unknown) => {
        const slot = cursor++
        if (!(slot in slots)) slots[slot] = typeof init === 'function' ? (init as () => unknown)() : init
        return [slots[slot], (next: unknown) => { slots[slot] = next }]
      },
      useContext: (context: { _currentValue: unknown }) => context._currentValue,
      useCallback: (fn: unknown) => fn,
      useEffect: (effect: () => unknown) => { effects.push(effect) },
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
    /** Troca as propriedades, liga as refs a elementos de mentira e roda os efeitos, como o React faria. */
    update: (next: Omit<OfficeSceneProps, 'onSelect'>, refs: Record<string, unknown>) => {
      props = next
      for (const element of elements()) {
        const ref = element.props.ref as { current: unknown } | undefined
        const name = classes(element).find((item) => item in refs)
        if (ref && name) ref.current = refs[name]
      }
      for (const effect of effects) effect()
    },
    birdClass: () => String(elements().find((element) => classes(element).includes('cz-mirante-bird'))?.props.className),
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

describe('HUD e filtros do Escritório', () => {
  const working: UiState[] = ['running', 'reviewing']
  // Mesma regra da tela Trabalho: bloqueado e falhou ficam em "Parados", não em "Esperando você".
  const attention: UiState[] = ['needs_you', 'delivery_ready', 'plan_pending']
  const squad = [miranteSeat('running'), ...uiStates.map((state, index) => workerSeat(state, index + 1))]
  // O filtro esmaece quem está na clareira aberta: os oito primeiros.
  const onScreen = uiStates.slice(0, 8)

  it('conta agentes, ativos e quem precisa de você, incluindo o Mirante', () => {
    const html = renderScene({ seats: squad })
    expect(html).toContain(`<strong>${uiStates.length + 1}</strong> agentes`)
    expect(html).toContain('<strong>3</strong> ativos')
    expect(html).toContain('<span class="cz-office-stat is-attention"><strong>3</strong> esperando você')
  })

  it('soma as outras clareiras e o Mirante nas contagens', () => {
    const otherRoom = [workerSeat('running', 16), workerSeat('failed', 17)]
    const html = renderScene({ seats: [miranteSeat('needs_you'), workerSeat('reviewing', 1), ...otherRoom] })
    expect(html).toContain('<strong>4</strong> agentes')
    expect(html).toContain('<strong>2</strong> ativos')
    expect(html).toContain('<strong>1</strong> esperando você')
  })

  it('não destaca a contagem de atenção quando ninguém precisa de você', () => {
    const html = renderScene({ seats: [miranteSeat('running'), workerSeat('idle', 1)] })
    expect(html).toContain('<span class="cz-office-stat"><strong>0</strong> esperando você')
  })

  it('começa em Todos e cada filtro esmaece somente quem está fora dele', () => {
    const scene = mountScene({ seats: squad })
    expect(scene.pressed()).toEqual(['Todos'])
    expect(scene.active()).toEqual(['Todos'])
    expect(scene.dimmed()).toEqual([])

    scene.click('Trabalhando')
    expect(scene.pressed()).toEqual(['Trabalhando'])
    expect(scene.active()).toEqual(['Trabalhando'])
    expect(scene.dimmed()).toEqual(onScreen.filter((state) => !working.includes(state)))

    scene.click('Esperando você')
    expect(scene.pressed()).toEqual(['Esperando você'])
    expect(scene.active()).toEqual(['Esperando você'])
    expect(scene.dimmed()).toEqual(['Mirante', ...onScreen.filter((state) => !attention.includes(state))])

    scene.click('Todos')
    expect(scene.pressed()).toEqual(['Todos'])
    expect(scene.dimmed()).toEqual([])
  })

  it('o CSS esmaece tanto as mesas quanto o Mirante quando recebem is-dimmed, sem apagar a placa', () => {
    const css = readFileSync('src/renderer/src/cerrado/floresta.css', 'utf8')
    const dimmedRules = [...css.matchAll(/([^{}]*\.is-dimmed[^{}]*)\{([^}]*)\}/g)].filter((rule) => /opacity:\s*0?\.\d+/.test(rule[2]))
    const selectors = dimmedRules.map((rule) => rule[1]).join(',')
    expect(selectors).toContain('.cz-workstation')
    expect(selectors).toContain('.cz-mirante-stage')
    expect(selectors).not.toContain('.cz-pod-plate')
  })
})

/** Cor da tela acesa do notebook. */
const SCREEN_ON = '#1d4a44'

describe('escritório que reage ao trabalho', () => {
  it('mostra a frase no balão, acende o notebook de quem trabalha e deixa apagado o de quem está quieto', () => {
    const working = workerSeat('running', 1)
    working.line = 'Priorize o caminho crítico.'
    working.screen = 'calculadora.ts'
    const quiet = workerSeat('running', 2)
    const failed = workerSeat('failed', 3)
    failed.line = 'npm test não passou'
    const html = renderScene({ seats: [working, quiet, failed] })
    expect(html).toContain('Priorize o caminho crítico.')
    expect(html.match(new RegExp(SCREEN_ON, 'g'))).toHaveLength(1)
    expect(html).toContain('npm test não passou')
    expect(html).not.toContain('! Revisar')
    expect(html).not.toContain('! Ação')
    const quietHtml = html.slice(html.indexOf('data-agent-id="worker-2"'), html.indexOf('data-agent-id="worker-3"'))
    expect(quietHtml).not.toContain(SCREEN_ON)
  })

  it('sem sinal para o movimento, apaga o notebook e diz Sem sinal', () => {
    const seat = workerSeat('no_signal', 1)
    seat.line = 'Sem sinal'
    seat.screen = 'app.ts'
    const html = renderScene({ seats: [seat] })
    expect(html).toContain('data-signal="off"')
    expect(html).toContain('>Sem sinal<')
    expect(html).not.toContain(SCREEN_ON)
    expect(html).not.toContain('data-motion')
  })

  it('leva o revisor para a mesa do dev e esvazia o lugar dele', () => {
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
    expect(html).toContain('olhando o diff')
    const host = html.slice(html.indexOf('data-agent-id="dev"'), html.indexOf('is-away'))
    expect(host).toContain(SCREEN_ON)
    expect(host).toContain('olhando o diff')
    expect(host).not.toContain('is-away')
  })

  it('cansa a pose, avisa quem espera há mais tempo e deixa a fila parada ao lado', () => {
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
    expect(frontHtml).toContain('espera você há mais tempo')
    const laterHtml = html.slice(html.indexOf('data-agent-id="worker-3"'), html.indexOf('data-agent-id="dev"'))
    expect(laterHtml).not.toContain('espera você há mais tempo')
  })
})

describe('movimento no Escritório', () => {
  const workers = [workerSeat('running', 1), workerSeat('reviewing', 2)]
  const actorTag = (html: string, className: string) => html.match(new RegExp(`<img class="${className}"[^>]*>`))?.[0] ?? ''

  it('o Mirante não passeia mais pela sala, em nenhum estado', () => {
    for (const state of uiStates) {
      expect(renderScene({ seats: [miranteSeat(state), ...workers] }), state).toContain('class="cz-mirante-zone"')
    }
  })

  it('o Mirante e os agentes só se mexem quando trabalham ou revisam', () => {
    const expected: Partial<Record<UiState, string>> = { running: 'data-motion="work"', reviewing: 'data-motion="read"' }
    for (const state of uiStates) {
      const tags = [
        actorTag(renderScene({ seats: [miranteSeat(state)] }), 'cz-mirante-perched'),
        actorTag(renderScene({ seats: [workerSeat(state, 1)] }), 'cz-workstation-actor')
      ]
      for (const tag of tags) {
        expect(tag, state).not.toBe('')
        if (expected[state]) expect(tag, state).toContain(expected[state])
        else expect(tag, state).not.toMatch(/data-motion|--cz-delay/)
      }
    }
  })

  it('quem espera ao lado da mesa fica parado, e quem entrou na revisão se mexe', () => {
    const visitor = (visitPhase: 'waiting' | 'joined'): SceneSeat => ({ ...workerSeat('reviewing', 2), visitHostId: workerSeat('idle', 1).member.agentId, visitKind: 'review', visitPhase })
    expect(renderScene({ seats: [workerSeat('idle', 1), visitor('waiting')] })).not.toContain('data-motion')
    expect(renderScene({ seats: [workerSeat('idle', 1), visitor('joined')] }).match(/data-motion="read"/g)).toHaveLength(1)
  })
})

describe('voo do Mirante até a mesa', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  const setup = () => {
    class FakeElement {
      offsetLeft = 4; offsetTop = 4; offsetWidth = 68; offsetHeight = 68
      constructor(readonly parentElement: FakeElement | null = null) {}
      getBoundingClientRect() { return { left: 100, top: 100, right: 200, bottom: 200 } }
      closest() { return null }
    }
    const targets: string[] = []
    const takeoffs = { count: 0 }
    const root = { querySelector: (selector: string) => { if (selector !== '.cz-office-floor') targets.push(selector); return new FakeElement() } }
    vi.stubGlobal('HTMLElement', FakeElement)
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: (callback: () => void) => { takeoffs.count += 1; callback(); return 1 },
      cancelAnimationFrame: () => {}
    })
    const refs = { 'cz-office-canvas': root, 'cz-mirante-bird': new FakeElement(new FakeElement()) }
    const calm = [miranteSeat('idle'), workerSeat('running', 1), workerSeat('running', 2)]
    const scene = mountScene({ seats: calm })
    scene.update({ seats: calm }, refs)
    return { scene, refs, targets, takeoffs, calm }
  }

  it('não voa quando alguém passa a precisar da pessoa', () => {
    for (const state of ['needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed'] as const) {
      const { scene, refs, targets } = setup()
      scene.update({ seats: [miranteSeat('idle'), { ...workerSeat(state, 1), since: '2026-12-18T09:00:00.000Z' }, workerSeat('running', 2)] }, refs)
      expect(targets, state).toEqual([])
      expect(scene.birdClass(), state).toBe('cz-mirante-bird')
    }
  })

  it('não voa quando alguém fica calado', () => {
    for (const fatigue of ['tiring', 'slumped'] as const) {
      const { scene, refs, targets } = setup()
      scene.update({ seats: [miranteSeat('idle'), { ...workerSeat('running', 1), fatigue }, workerSeat('running', 2)] }, refs)
      expect(targets, fatigue).toEqual([])
      expect(scene.birdClass(), fatigue).toBe('cz-mirante-bird')
    }
  })

  it('voa até a mesa de quem recebeu a delegação, mesmo com outra mesa esperando a pessoa', () => {
    const { scene, refs, targets, takeoffs } = setup()
    const next = { seats: [miranteSeat('running'), workerSeat('needs_you', 1), workerSeat('running', 2)], delegation: { id: 'd1', agentId: 'worker-2' } }
    scene.update(next, refs)
    expect([...new Set(targets)]).toEqual(['[data-agent-id="worker-2"] .cz-workstation'])
    expect(takeoffs.count).toBe(1)
    expect(scene.birdClass()).toContain('is-delegate-flight')
    // A mesma delegação não repete o voo.
    scene.update(next, refs)
    expect(takeoffs.count).toBe(1)
  })
})

describe('tempo sem novidade na placa', () => {
  const start = Date.parse('2026-12-18T10:00:00.000Z')
  const render = (state: UiState, seconds: number) => renderScene({
    seats: [{ ...workerSeat(state, 1), reason: 'motivo', fatigue: deskFatigue({ state, lastSignalAt: new Date(start).toISOString(), now: start + seconds * 1000 }) }]
  })
  const plate = (html: string) => html.slice(html.indexOf('class="cz-pod-plate"'))
  const label = (html: string) => html.match(/<button[^>]*data-agent-id="worker-1"[^>]*aria-label="([^"]*)"/)?.[1] ?? ''

  it('aparece na placa e no nome acessível aos 40 s e muda para 1 min, sem trocar o motivo nem o ícone', () => {
    const icon = (html: string) => plate(html).match(/<svg[\s\S]*?<\/svg>/)?.[0]
    for (const state of ['running', 'reviewing'] as const) {
      const before = render(state, 39)
      expect(before).not.toContain('sem novidade')
      for (const [seconds, text] of [[40, 'sem novidade há 40 s'], [80, 'sem novidade há 1 min']] as const) {
        const html = render(state, seconds)
        expect(plate(html)).toContain(`<small>motivo</small><small>${text}</small>`)
        expect(label(html)).toContain(`motivo, ${text}`)
        expect(icon(html)).toBeTruthy()
        expect(icon(html)).toBe(icon(before))
      }
    }
  })

  it('some quando chega novidade e quando a mesa passa a sem sinal', () => {
    expect(render('running', 0)).not.toContain('sem novidade')
    expect(render('no_signal', 130)).not.toContain('sem novidade')
  })

  it('não vira anúncio automático do leitor de tela', () => {
    expect(render('running', 80)).not.toMatch(/aria-live|role="(status|alert|log)"/)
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
    expect(perched).toEqual({ dx: 180 + 8 - (400 + 34), dy: 420 + 104 - (200 + 68) })
  })

  it('o CSS pausa o voo no hover, mantém a delegação com movimento reduzido e não tem mais voo de passeio', () => {
    const css = readFileSync('src/renderer/src/cerrado/office-floor.css', 'utf8')
    expect(css).not.toMatch(/patrol|cz-mirante-corridor/)
    expect(css).toMatch(/\.cz-mirante-pod:hover :is\([^)]*\.cz-mirante-bird[^)]*\)\s*\{\s*animation-play-state: paused;/)
    expect(css).not.toContain('cz-mirante-perch-swap')
    expect(MIRANTE_PERCH_SWAP_MS).toBeGreaterThan(1000)
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((match) => match[1]).join('\n')
    expect(reduced).toContain('cz-mirante-delegate 5.2s ease-in-out 1 both !important')
    expect(css).toContain('z-index: 50')
    expect(css).toContain('pointer-events: none')
    expect(reduced).not.toContain('is-perch-swap')
    expect(css).not.toContain('is-sortie')
  })
})
