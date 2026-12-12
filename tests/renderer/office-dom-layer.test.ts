import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { Office } from '../../src/renderer/src/Office'

const events = createDemoOfficeEvents(6)
const projected = projectEvents(events)

// O desenho em si (Pixi) não roda em Node; o teste olha só a camada HTML.
vi.mock('@pixi/react', () => ({ Application: () => null, extend: () => {}, useTick: () => {} }))

vi.mock('../../src/renderer/src/store', () => ({
  useAppStore: () => ({
    agents: Object.values(projected.agents),
    tasks: Object.values(projected.tasks),
    executions: Object.values(projected.executions),
    connections: [],
    approvals: Object.values(projected.approvals),
    messages: [],
    policy: undefined
  })
}))

describe('camada HTML sobre o desenho do escritório', () => {
  it('informa o estado no nome acessível sem escrever uma segunda cópia por cima do desenho', () => {
    const markup = renderToStaticMarkup(createElement(Office, {
      selectedAgentId: 'maestro', events, now: '2026-08-28T10:01:10.000Z', onSelectAgent: () => {}, onSelectTask: () => {}
    }))
    const maestro = markup.match(/<button id="office-agent-\d+"[^>]*aria-label="Maestro, [^"]*"[^>]*>.*?<\/button>/)?.[0] ?? ''
    const [, accessibleName = '', state = ''] = maestro.match(/aria-label="(Maestro, ([^"]+))"/) ?? []
    const visibleText = maestro.replace(/<[^>]+>/g, ' ')

    expect(accessibleName).toMatch(/Maestro, .+, (agora|há .+|sem horário)/)
    expect(visibleText).toContain('Maestro')
    expect(visibleText).not.toContain(state.split(', ')[0])
  })
})
