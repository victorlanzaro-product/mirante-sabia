import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { Operations } from '../../src/renderer/src/Operations'

// 5c · Cartões de Operações: corpo em IBM Plex Sans, sem caixa alta, status em português e ação de lote no Button.
const state = projectEvents(createDemoOfficeEvents(12))
vi.mock('../../src/renderer/src/store', () => ({
  useAppStore: () => ({
    tasks: Object.values(state.tasks), executions: Object.values(state.executions), approvals: Object.values(state.approvals),
    contexts: Object.values(state.contexts), messages: Object.values(state.messages), policy: Object.values(state.policies).at(-1)
  })
}))
const html = renderToStaticMarkup(createElement(Operations, { onSelectTask: () => {}, onDispatchBatch: () => {}, busy: false, workspaceReady: false, awaitingYou: 0 }))
const styles = readFileSync('src/renderer/src/styles.css', 'utf8')
const rule = (selector: string) => styles.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''

describe('5c · cartões de Operações', () => {
  it('status do cartão em português (o mesmo texto do quadro da ADE), não o enum cru', () => {
    expect(html).toContain('<small>em execução</small>')
    expect(html).toContain('<small>na fila</small>')
    expect(html).not.toMatch(/<small>(in progress|queued|awaiting human|completed)<\/small>/)
  })

  it('despachar a fila usa o Button e, sem workspace, fica desabilitado de forma legível', () => {
    expect(html).toContain('<button type="button" class="ui-button ui-button--secondary ui-button--sm" disabled="">Mirante: despachar fila</button>')
  })

  it('corpo do cartão sem mono e sem caixa alta; cantos da escala', () => {
    expect(rule('.operations-lane button')).toMatch(/font-family:var\(--font-ui\);/)
    expect(rule('.operations-lane button')).toMatch(/border-radius:var\(--radius-md\);/)
    for (const selector of ['.operations-lane button > small', '.operations-lane > header span', '.operations-summary span', '.operations-lane button strong'])
      expect(rule(selector), selector).not.toMatch(/uppercase|font-mono/)
    expect(readFileSync('src/renderer/src/styles.css', 'utf8')).not.toMatch(/\.operations-batch-action \{[^}]*uppercase/)
  })
})
