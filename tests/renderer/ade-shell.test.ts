import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { projectAttention } from '../../src/renderer/src/project-attention'
import { adeAgentRows, adeSession, adeStates, adeUiState, type AdeState } from '../../src/renderer/src/ade-model'
import { stateMeta } from '../../src/renderer/src/ui/state-meta'
import { readFileSync } from 'node:fs'

// Demo fictícia de 12 agentes, a mesma de `?demo=12`.
const events = createDemoOfficeEvents(12)
const state = projectEvents(events)
const rows = adeAgentRows(Object.values(state.agents), projectAttention(events))

describe('cores da ADE vêm dos tokens medidos (item 13)', () => {
  const css = readFileSync('src/renderer/src/ade.css', 'utf8')
  it('nome do agente no topo da sessão e títulos de seção usam --ade-text, acima do tema claro', () => {
    expect(css).toContain('.ade-session-head h2, .ade > * > h3, .ade-column > h3, .eixo-toolbar { color: var(--ade-text) !important; }')
  })
  it('a folha da ADE não tem cor solta fora dos tokens', () => {
    expect(css.replace(/#ffffff0d/g, '').match(/#[0-9a-f]{3,8}\b/gi)).toBeNull()
  })
})

it('mantém a atividade Claude ao receber um evento atrasado do agente Codex', () => {
  const a = rows.find(row => row.runtime === 'codex-cli')!
  const b = rows.find(row => row.runtime === 'claude-code')!
  const activity = (id: string, agentId: string, at: string) => ({
    ...events[0], id, type: 'execution.activity' as const, occurredAt: at,
    payload: { agentId, kind: 'tool_started', tool: 'read', target: id }
  })
  const recent = activity('B', b.id, '2026-01-01T12:01:00Z')
  const delayed = activity('A', a.id, '2026-01-01T12:00:00Z')
  expect(adeSession(b, [recent, delayed], [])?.activity.map(item => item.id)).toEqual(['B'])
})

describe('5c · selo de estado da ADE usa o primitivo e o mapa único', () => {
  it('rótulo e marca de adeStates (cena) vêm de stateMeta, sem mudar a projeção', () => {
    for (const state of Object.keys(adeStates) as AdeState[]) {
      const meta = stateMeta[adeUiState[state]]
      expect(adeStates[state]).toMatchObject({ label: meta.label, mark: meta.glyph })
    }
    expect(adeUiState).toEqual({ working: 'running', needs_you: 'needs_you', blocked: 'blocked', idle: 'idle', unknown: 'unknown' })
  })
})
