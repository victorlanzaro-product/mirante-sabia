import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MOTION_PERIOD_S, motionDelay, motionFor, motionProps } from '../../src/renderer/src/agent-motion'
import { watchWindowVisibility } from '../../src/renderer/src/window-visibility'
import { Avatar } from '../../src/renderer/src/cerrado/Workspace'
import { uiStates } from '../../src/renderer/src/ui'

const still = uiStates.filter((state) => state !== 'running' && state !== 'reviewing')

describe('movimento do bicho', () => {
  it('só trabalhar e revisar se mexem', () => {
    expect(motionFor('running')).toBe('work')
    expect(motionFor('reviewing')).toBe('read')
    expect(still).toHaveLength(uiStates.length - 2)
    for (const state of still) expect(motionFor(state), state).toBeUndefined()
  })

  it('a defasagem é estável por agente, cabe no período e separa os bichos', () => {
    const ids = Array.from({ length: 16 }, (_, index) => `agente-${index}`)
    for (const motion of ['work', 'read'] as const) {
      const delays = ids.map((id) => motionDelay(id, motion))
      expect(delays).toEqual(ids.map((id) => motionDelay(id, motion)))
      for (const delay of delays) {
        expect(delay).toMatch(/^-\d+\.\d{3}s$/)
        const seconds = Number.parseFloat(delay)
        expect(seconds).toBeLessThanOrEqual(0)
        expect(seconds).toBeGreaterThan(-MOTION_PERIOD_S[motion])
      }
      expect(new Set(delays).size).toBeGreaterThan(12)
    }
  })

  it('estado parado não recebe atributo nem atraso', () => {
    for (const state of still) expect(motionProps('dev', state), state).toEqual({})
    expect(motionProps('dev', 'running')).toEqual({ 'data-motion': 'work', style: { '--cz-delay': motionDelay('dev', 'work') } })
  })
})

describe('Avatar', () => {
  const render = (props: Partial<Parameters<typeof Avatar>[0]>) => renderToStaticMarkup(createElement(Avatar, { src: 'x.png', size: 'md', ...props }))

  it('marca o movimento só em running e reviewing', () => {
    expect(render({ agentId: 'dev', state: 'running' })).toContain('data-motion="work"')
    expect(render({ agentId: 'dev', state: 'running' })).toContain(`--cz-delay:${motionDelay('dev', 'work')}`)
    expect(render({ agentId: 'dev', state: 'reviewing' })).toContain('data-motion="read"')
    for (const state of still) expect(render({ agentId: 'dev', state }), state).toBe(render({}))
  })

  it('sem estado, como nas mensagens antigas, fica parado', () => {
    expect(render({})).not.toMatch(/data-motion|--cz-delay/)
  })
})

describe('janela escondida', () => {
  function fakeDocument(visibilityState: 'visible' | 'hidden') {
    const attributes = new Set<string>()
    const listeners = new Set<() => void>()
    const doc = {
      visibilityState,
      documentElement: { toggleAttribute: (name: string, on: boolean) => { if (on) attributes.add(name); else attributes.delete(name); return on } },
      addEventListener: (type: string, fn: () => void) => { if (type === 'visibilitychange') listeners.add(fn) },
      removeEventListener: (type: string, fn: () => void) => { if (type === 'visibilitychange') listeners.delete(fn) }
    }
    const change = (next: 'visible' | 'hidden') => { doc.visibilityState = next; for (const fn of listeners) fn() }
    return { doc: doc as unknown as Document, attributes, listeners, change }
  }

  it('põe e tira o aviso conforme a janela', () => {
    const { doc, attributes, listeners, change } = fakeDocument('visible')
    const stop = watchWindowVisibility(doc)
    expect(attributes.has('data-window-hidden')).toBe(false)
    change('hidden')
    expect(attributes.has('data-window-hidden')).toBe(true)
    change('visible')
    expect(attributes.has('data-window-hidden')).toBe(false)
    stop()
    expect(listeners.size).toBe(0)
  })

  it('já começa marcado quando o app abre escondido', () => {
    const { doc, attributes } = fakeDocument('hidden')
    watchWindowVisibility(doc)
    expect(attributes.has('data-window-hidden')).toBe(true)
  })

  it('o app liga o aviso ao abrir', () => {
    expect(readFileSync('src/renderer/src/main.tsx', 'utf8')).toContain('watchWindowVisibility()')
  })
})

it('nenhum timer de JavaScript move o bicho', () => {
  for (const file of ['agent-motion.ts', 'window-visibility.ts']) {
    expect(readFileSync(`src/renderer/src/${file}`, 'utf8'), file).not.toMatch(/setInterval|setTimeout|requestAnimationFrame/)
  }
})

describe('estilo do movimento', () => {
  const motion = readFileSync('src/renderer/src/agent-motion.css', 'utf8')
  const floor = readFileSync('src/renderer/src/cerrado/office-floor.css', 'utf8')
  const keyframes = (css: string) => Object.fromEntries([...css.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?)\n\}/g)].map((m) => [m[1], m[2]]))

  it('o app carrega a folha do movimento', () => {
    expect(readFileSync('src/renderer/src/main.tsx', 'utf8')).toContain("import './agent-motion.css'")
  })

  it('work e read animam pelo data-motion, com o mesmo período do código, em degraus e só com transform', () => {
    expect(motion).toMatch(/\[data-motion='work'\] \{ animation-name: cz-motion-work; animation-duration: 0\.72s; \}/)
    expect(motion).toMatch(/\[data-motion='read'\] \{ animation-name: cz-motion-read; animation-duration: 2\.8s; \}/)
    expect(motion).toContain(`animation-duration: ${MOTION_PERIOD_S.work}s`)
    expect(motion).toContain(`animation-duration: ${MOTION_PERIOD_S.read}s`)
    expect(motion).toMatch(/\[data-motion\] \{[^}]*animation-timing-function: step-end;[^}]*animation-delay: var\(--cz-delay/)
    const frames = keyframes(motion)
    expect(Object.keys(frames).sort()).toEqual(['cz-motion-read', 'cz-motion-work'])
    for (const body of Object.values(frames)) {
      expect(body).not.toMatch(/\b(top|left|margin|opacity|filter)\s*:/)
      expect(body).not.toMatch(/\d\.\d+px/)
    }
    expect(frames['cz-motion-read']).not.toMatch(/translate\([^;]*,\s*calc\(-/)
  })

  it('pausa com a janela escondida e para com movimento reduzido', () => {
    expect(motion).toMatch(/html\[data-window-hidden\] \[data-motion\] \{ animation-play-state: paused; \}/)
    expect(motion).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\[data-motion\] \{ animation: none; \}/)
  })

  it('as animações antigas de pose e o voo de passeio saíram; o cenário e a delegação ficam', () => {
    for (const gone of ['cz-pod-typing', 'cz-pod-review', 'cz-pod-wait', 'cz-pod-breathe', 'cz-pod-bob', 'cz-mirante-wait', 'cz-mirante-breathe', 'is-sortie', 'cz-mirante-sortie', "data-pose='"]) {
      expect(floor, gone).not.toContain(gone)
    }
    for (const kept of ['cz-cloud-drift', 'cz-sun-pulse', 'cz-petal-fall', 'cz-steam-rise', 'cz-waves-slide', 'cz-farol-blink', 'cz-mirante-delegate', 'cz-mirante-flap']) {
      expect(floor, kept).toContain(`@keyframes ${kept}`)
    }
  })
})
