import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents, DEMO_NOW } from '../../src/renderer/src/demo-office'
import { adeAgentRows, adeSession, adeStates, adeUiState, usageRows, type AdeState } from '../../src/renderer/src/ade-model'
import { projectAttention } from '../../src/renderer/src/project-attention'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { Workspace, type WorkAgent, type WorkspaceProps } from '../../src/renderer/src/cerrado/Workspace'
import { stateMeta, type UiState } from '../../src/renderer/src/ui/state-meta'
import { readFileSync } from 'node:fs'
import { agentGroups } from '../../src/renderer/src/agent-groups-model'

// Demo fictícia de 12 agentes, a mesma de `?demo=12`.
const events = createDemoOfficeEvents(12)
const state = projectEvents(events)
const projectId = state.project?.id ?? Object.values(state.projects)[0]?.id
const operational = projectOperational(state, { now: Date.parse(DEMO_NOW), projectId })
const byId = new Map(operational.agents.map((item) => [item.id, item]))
const workAgents: WorkAgent[] = castFor(events, Object.values(state.agents), projectId).flatMap((member) => {
  const item = byId.get(member.agentId)
  return item ? [{ id: item.id, name: item.name, state: item.state as UiState, reason: item.reason, member, requests: operational.requests.filter((r) => r.agentId === item.id) }] : []
})
const noop = () => {}

const workspaceProps = (overrides: Partial<WorkspaceProps> = {}): WorkspaceProps => ({
  mode: 'ade', demo: true, agents: workAgents, selectedAgentId: workAgents[0].id,
  onSelectAgent: noop, onOpenSession: noop,
  requests: operational.requests, onOpenRequest: noop, nextRequestControl: null,
  timeline: [], files: [], terminal: null, projection: operational, miranteMessages: [],
  draft: '', onDraft: noop, onSend: noop, canSend: false, busy: false, onMiranteSend: noop, onDrawer: noop,
  usage: usageRows([]), ...overrides
})

/** Expande o Workspace com dispatcher mínimo e devolve elementos intrínsecos junto da tag do ancestral imediato. */
function expandWithParent(props: WorkspaceProps): Array<{ el: ReactElement<Record<string, unknown>>; insideFormWithSubmit: boolean }> {
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const previous = internals.H
  internals.H = {
    useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
    useRef: (init: unknown) => ({ current: init }),
    useMemo: (fn: () => unknown) => fn()
  }
  const walk = (node: ReactNode, inSubmitForm: boolean): Array<{ el: ReactElement<Record<string, unknown>>; insideFormWithSubmit: boolean }> => {
    if (Array.isArray(node)) return node.flatMap((child) => walk(child, inSubmitForm))
    if (!isValidElement(node)) return []
    const element = node as ReactElement<Record<string, unknown>>
    if (typeof element.type === 'function') return walk((element.type as (p: unknown) => ReactNode)(element.props), inSubmitForm)
    const nextInSubmitForm = element.type === 'form' ? typeof element.props.onSubmit === 'function' : inSubmitForm
    const children = walk(element.props.children as ReactNode, nextInSubmitForm)
    return typeof element.type === 'string' ? [{ el: element, insideFormWithSubmit: nextInSubmitForm }, ...children] : children
  }
  try {
    return walk(createElement(Workspace, props), false)
  } finally {
    internals.H = previous
  }
}

describe('casca do Workspace: regiões, teclado, ações, estados e uso', () => {
  const markup = renderToStaticMarkup(createElement(Workspace, workspaceProps()))

  it('tem os marcos de região principais na ordem esquerda → centro → direita, sem rodapé', () => {
    const landmarks = [...markup.matchAll(/<(nav|section|aside|footer)[^>]*aria-label="([^"]+)"/g)].map((match) => `${match[1]}:${match[2]}`)
    const main = landmarks.filter((item) => ['nav:Arquivos e agentes', 'section:Sessão do agente', 'aside:Pedidos, quadro e Mirante'].includes(item))
    expect(main).toEqual(['nav:Arquivos e agentes', 'section:Sessão do agente', 'aside:Pedidos, quadro e Mirante'])
    expect(markup).not.toMatch(/<footer|cz-footer|cz-queue/)
  })

  it('a lista de pedidos não depende da altura da janela', () => {
    const css = readFileSync('src/renderer/src/cerrado/cerrado.css', 'utf8')
    const rules = css.match(/[^{}]*\.cz-after[^{}]*\{[^}]*\}/g) ?? []
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) expect(rule).not.toMatch(/\d+vh/)
  })

  it('não muda a ordem natural de foco com tabindex positivo', () => {
    expect(markup).not.toMatch(/tabindex="[1-9]/i)
  })

  it('todo botão tem ação (onClick ou submit dentro de form com onSubmit) e nenhum modal abre por padrão', () => {
    for (const mode of ['ade', 'office'] as const) {
      const elements = expandWithParent(workspaceProps({ mode }))
      const buttons = elements.filter((item) => item.el.type === 'button')
      expect(buttons.length).toBeGreaterThan(3)
      const deadButtons = buttons.filter(({ el, insideFormWithSubmit }) => {
        const hasClick = typeof el.props.onClick === 'function'
        const isFormSubmit = el.props.type === 'submit' && insideFormWithSubmit
        return !hasClick && !isFormSubmit
      })
      expect(deadButtons).toEqual([])
      const html = renderToStaticMarkup(createElement(Workspace, workspaceProps({ mode })))
      expect(html).not.toMatch(/role="dialog"|aria-modal|<dialog/)
    }
  })

  it('cada agente na lista, o cabeçalho da sessão e o painel do Mirante mostram o estado em texto, não só cor', () => {
    const nonMirante = workAgents.find((item) => !item.member.mirante)!
    const withMirantePanel = renderToStaticMarkup(createElement(Workspace, workspaceProps({ selectedAgentId: nonMirante.id })))
    const states = [...withMirantePanel.matchAll(/<span class="cz-state ui-state--([a-z-]+)"><svg[^>]*>[\s\S]*?<\/svg><span>([^<]+)<\/span><\/span>/g)]
    // Um selo por agente na lista, um no cabeçalho da sessão e um no cabeçalho da sessão do Mirante.
    expect(states).toHaveLength(workAgents.length + 2)
    const validLabels = new Set(Object.values(stateMeta).map((meta) => `${meta.tone}:${meta.label}`))
    for (const [, tone, label] of states) expect(validLabels.has(`${tone}:${label}`)).toBe(true)
    const listPart = withMirantePanel.slice(withMirantePanel.indexOf('class="cz-agents"'), withMirantePanel.indexOf('<section class="cz-center"'))
    const listLabels = [...listPart.matchAll(/<span class="cz-state ui-state--[a-z-]+"><svg[^>]*>[\s\S]*?<\/svg><span>([^<]+)<\/span><\/span>/g)].map((m) => m[1])
    // A lista vem por grupo: Esperando você, Trabalhando, Revisando, Parados.
    const grouped = agentGroups(workAgents).flatMap((group) => group.agentIds.map((id) => workAgents.find((item) => item.id === id)!))
    expect(listLabels).toEqual(grouped.map((item) => stateMeta[item.state].label))
    expect(withMirantePanel).not.toMatch(/style="color:/)
  })

  it('a barra "Uso" mostra "sem dado" por provider quando não há uso registrado', () => {
    expect(markup).toContain('<b>Codex</b> entrada sem dado · saída sem dado · custo sem dado')
    expect(markup).toContain('<b>Claude</b> entrada sem dado · saída sem dado · custo sem dado')
  })
})

describe('cores da ADE vêm dos tokens medidos (item 13)', () => {
  const css = readFileSync('src/renderer/src/ade.css', 'utf8')
  it('a folha da ADE não tem cor solta fora dos tokens', () => {
    expect(css.replace(/#ffffff0d/g, '').match(/#[0-9a-f]{3,8}\b/gi)).toBeNull()
  })
})

it('mantém a atividade Claude ao receber um evento atrasado do agente Codex', () => {
  const adeRows = adeAgentRows(Object.values(state.agents), projectAttention(events))
  const a = adeRows.find(row => row.runtime === 'codex-cli')!
  const b = adeRows.find(row => row.runtime === 'claude-code')!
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
