import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { projectAttention } from '../../src/renderer/src/project-attention'
import { adeAgentRows, adeSession, adeStates, adeUiState, boardFor, usageRows, type AdeState } from '../../src/renderer/src/ade-model'
import { stateMeta } from '../../src/renderer/src/ui/state-meta'
import { AdeShell, type AdeShellProps } from '../../src/renderer/src/AdeShell'
import { readFileSync } from 'node:fs'
import { BOARD_TITLE_MAX_CHARS, EixoScene, eixoLabelRect, fitLabel, NAME_MAX_CHARS, pageOf, rectsOverlap, type EixoSceneProps } from '../../src/renderer/src/EixoScene'

// Demo fictícia de 12 agentes, a mesma de `?demo=12`.
const events = createDemoOfficeEvents(12)
const state = projectEvents(events)
const rows = adeAgentRows(Object.values(state.agents), projectAttention(events))
const board = boardFor(Object.values(state.tasks))
const noop = () => {}

const shellProps = (overrides: Partial<AdeShellProps> = {}): AdeShellProps => ({
  projects: Object.values(state.projects), activeProjectId: 'project-demo-office',
  rows, selectedAgentId: rows[0].id, onSelectAgent: noop, session: adeSession(rows[0], events, Object.values(state.messages)),
  board, onSelectTask: noop, usage: usageRows([]), leftCollapsed: false, rightCollapsed: false,
  onToggleLeft: noop, onToggleRight: noop, onOpenOffice: noop, ...overrides
})
const sceneProps = (overrides: Partial<EixoSceneProps> = {}): EixoSceneProps => ({
  projectName: 'Projeto fictício', rows, board, agentNames: {}, selectedAgentId: rows[1].id, page: 0, paused: false, demo: true,
  onOpenSession: noop, onPage: noop, onTogglePause: noop, onBack: noop, ...overrides
})

/** Expande componentes sem hooks e devolve os elementos HTML/SVG com suas props reais (handlers incluídos). */
function intrinsicElements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(intrinsicElements)
  if (!isValidElement(node)) return []
  const element = node as ReactElement<Record<string, unknown>>
  if (typeof element.type === 'function') return intrinsicElements((element.type as (props: unknown) => ReactNode)(element.props))
  const children = intrinsicElements(element.props.children as ReactNode)
  return typeof element.type === 'string' ? [element, ...children] : children
}

describe('casca da ADE: regiões e teclado (itens 2 e 10)', () => {
  const markup = renderToStaticMarkup(createElement(AdeShell, shellProps()))

  it('tem marcos de região nomeados na ordem esquerda → centro → direita → barra', () => {
    const landmarks = [...markup.matchAll(/<(nav|section|aside|footer)[^>]*aria-label="([^"]+)"/g)].map((match) => `${match[1]}:${match[2]}`)
    const main = landmarks.filter((item) => ['nav:Projetos e agentes', 'section:Sessão do agente', 'aside:Tarefas do projeto', 'footer:Uso'].includes(item))
    expect(main).toEqual(['nav:Projetos e agentes', 'section:Sessão do agente', 'aside:Tarefas do projeto', 'footer:Uso'])
  })

  it('não muda a ordem natural de foco com tabindex positivo', () => {
    expect(markup).not.toMatch(/tabindex="[1-9]/i)
  })

  it('o primeiro botão do centro vem depois do último da esquerda e antes do primeiro da direita', () => {
    const position = (text: string) => markup.indexOf(text)
    expect(position('Specialist 1</strong>')).toBeLessThan(position('>Ver no escritório<'))
    expect(position('>Ver no escritório<')).toBeLessThan(position('>Recolher tarefas<'))
    expect(position('>Recolher tarefas<')).toBeLessThan(position('aria-label="Uso"'))
  })

  it('abre já mostrando o projeto ativo e quem precisa de você, com o motivo no topo da sessão', () => {
    expect(markup).toContain('<li aria-current="true"><strong>Demonstração fictícia · Squad 12</strong>')
    expect(markup).toContain('<section class="ade-needs-you" aria-labelledby="ade-request-title"><h3 id="ade-request-title" class="ade-request-title" tabindex="-1">Precisa de você</h3><p>aprovação de entrega pendente</p></section>')
  })

  it('marca o agente selecionado com aria-current e classe visível, não só cor', () => {
    expect(markup.match(/class="ade-agent is-selected" aria-current="true"/g)).toHaveLength(1)
  })

  it('mostra "Mudanças" e "Arquivos" como texto "em breve", não como botão', () => {
    expect(markup).toContain('<h3>Mudanças</h3><p class="ade-soon">em breve</p><h3>Arquivos</h3><p class="ade-soon">em breve</p>')
    expect(markup).not.toMatch(/<button[^>]*>[^<]*em breve/)
  })

  it('a barra "Uso" mostra "sem dado" por provider quando não há uso registrado', () => {
    expect(markup).toContain('<b>Codex</b> entrada sem dado · saída sem dado · custo sem dado')
    expect(markup).toContain('<b>Claude</b> entrada sem dado · saída sem dado · custo sem dado')
  })

  it('recolher as laterais mantém o botão de reabrir e a ordem das regiões', () => {
    const collapsed = renderToStaticMarkup(createElement(AdeShell, shellProps({ leftCollapsed: true, rightCollapsed: true })))
    expect(collapsed).toContain('aria-expanded="false">Mostrar projetos</button>')
    expect(collapsed).toContain('aria-expanded="false">Mostrar tarefas</button>')
    expect(collapsed).not.toContain('Specialist 1</strong>')
  })
})

describe('nenhum modal e nenhum botão morto (itens 9 e 11)', () => {
  const surfaces = {
    ade: createElement(AdeShell, shellProps({ needsYouActions: undefined })),
    escritório: createElement(EixoScene, sceneProps())
  }
  for (const [name, element] of Object.entries(surfaces)) {
    it(`${name}: todo botão tem ação`, () => {
      const buttons = intrinsicElements(element).filter((item) => item.type === 'button')
      expect(buttons.length).toBeGreaterThan(3)
      expect(buttons.filter((button) => typeof button.props.onClick !== 'function')).toEqual([])
    })
    it(`${name}: não abre janela modal`, () => {
      const markup = renderToStaticMarkup(element)
      expect(markup).not.toMatch(/role="dialog"|aria-modal|<dialog/)
    })
  }

  it('não mostra paginação sem destino', () => {
    const four = renderToStaticMarkup(createElement(EixoScene, sceneProps({ rows: rows.slice(0, 4) })))
    expect(four).not.toContain('Próximos agentes')
    expect(four).not.toContain('Agentes anteriores')
    const lastPage = renderToStaticMarkup(createElement(EixoScene, sceneProps({ page: 2 })))
    expect(lastPage).toContain('Agentes anteriores')
    expect(lastPage).not.toContain('Próximos agentes')
  })
})

describe('cena Lobinhos do Eixo (itens 6, 12 e 14)', () => {
  it('mostra quatro agentes na página, com estado em texto, e marca a seleção', () => {
    const markup = renderToStaticMarkup(createElement(EixoScene, sceneProps()))
    const hits = [...markup.matchAll(/aria-label="([^"]+)\. Abrir sessão"/g)].map((match) => match[1])
    expect(hits).toEqual(['Reviewer 4, Aguardando você', 'Maestro, Aguardando você', 'Specialist 6, Aguardando você', 'Reviewer 7, Aguardando você'])
    expect(markup.match(/eixo-hit is-selected/g)).toHaveLength(1)
    expect(markup).toContain('Abrir sessão de Maestro →')
    expect(markup).toContain('DEMO · DADOS FICTÍCIOS')
  })

  it('rótulos de agentes com o mesmo estado, lado a lado, não se sobrepõem', () => {
    const rects = [0, 1, 2, 3].map(eixoLabelRect)
    expect(rects).toEqual([
      { x: 66, y: 482, width: 266, height: 76 }, { x: 360, y: 482, width: 266, height: 76 },
      { x: 654, y: 482, width: 266, height: 76 }, { x: 948, y: 482, width: 266, height: 76 }
    ])
    for (let a = 0; a < rects.length; a += 1) for (let b = a + 1; b < rects.length; b += 1) expect(rectsOverlap(rects[a], rects[b])).toBe(false)
    expect(rects[3].x + rects[3].width).toBeLessThanOrEqual(1280 - 32)
  })

  it('nome longo é cortado para caber no cartão (20px × 18 caracteres < 266px)', () => {
    expect(fitLabel('Especialista de Integração Contínua', NAME_MAX_CHARS)).toBe('Especialista de I…')
    expect(fitLabel('Lina', NAME_MAX_CHARS)).toBe('Lina')
  })

  it('título da nota do quadro é cortado antes de invadir a coluna vizinha', () => {
    expect(fitLabel('Consolidar evidências', BOARD_TITLE_MAX_CHARS)).toBe('Consolidar…')
    expect(fitLabel('Documentar API', BOARD_TITLE_MAX_CHARS)).toBe('Documentar…')
  })

  it('pausar gestos para as animações e o texto do botão diz isso', () => {
    const paused = renderToStaticMarkup(createElement(EixoScene, sceneProps({ paused: true })))
    expect(paused).toContain('class="eixo is-still"')
    expect(paused).toContain('aria-pressed="true">Retomar gestos</button>')
  })

  it('volta para a página onde está o agente selecionado', () => {
    expect(pageOf(rows, 'demo-agent-4')).toBe(0)
    expect(pageOf(rows, 'demo-agent-1')).toBe(1)
    expect(pageOf(rows, 'demo-agent-11')).toBe(2)
    expect(pageOf(rows, 'nao-existe')).toBe(0)
  })
})

describe('cores da ADE vêm dos tokens medidos (item 13)', () => {
  const css = readFileSync('src/renderer/src/ade.css', 'utf8')
  it('nome do agente no topo da sessão e títulos de seção usam --ade-text, acima do tema claro', () => {
    expect(css).toContain('.ade-session-head h2, .ade > * > h3, .ade-column > h3, .eixo-toolbar { color: var(--ade-text) !important; }')
  })
  it('a folha da ADE não tem cor solta fora dos tokens', () => {
    expect(css.replace(/#ffffff0d/g, '').match(/#[0-9a-f]{3,8}\b/gi)).toBeNull()
  })
})

describe('Identidade da sessão na ADE', () => {
  it.each([['codex-cli', 'Codex'], ['claude-code', 'Claude Code']] as const)('associa %s ao agente ativo', (runtime, label) => {
    const row = rows.find(agent => agent.runtime === runtime)!
    const session = adeSession(row, events, Object.values(state.messages))
    const html = renderToStaticMarkup(createElement(AdeShell, shellProps({ selectedAgentId: row.id, session })))
    const head = html.split('class="ade-session-head"')[1].split('</header>')[0]
    expect(head).toContain(row.name)
    expect(head).toContain(label)
    expect(head).not.toContain(runtime === 'codex-cli' ? 'Claude Code' : 'Codex')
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
  const markup = renderToStaticMarkup(createElement(AdeShell, shellProps()))

  it('cada agente da lista mostra ícone + texto, com o rótulo como nome acessível e a classe do tom', () => {
    const badges = [...markup.matchAll(/<span class="ui-state-badge ui-state--([a-z-]+) ade-state" data-state="([a-z_]+)" role="img" aria-label="([^"]+)"><svg class="ui-state-icon"/g)]
    // Uma por agente na lista e uma no topo da sessão.
    expect(badges).toHaveLength(rows.length + 1)
    for (const [, tone, state, label] of badges) {
      expect(stateMeta[state as keyof typeof stateMeta]).toMatchObject({ tone, label })
    }
    expect(new Set(badges.map(([, , state]) => state))).toEqual(new Set(rows.map((row) => adeUiState[row.state])))
    expect(markup).not.toMatch(/style="color:/)
  })

  it('rótulo e marca de adeStates (cena) vêm de stateMeta, sem mudar a projeção', () => {
    for (const state of Object.keys(adeStates) as AdeState[]) {
      const meta = stateMeta[adeUiState[state]]
      expect(adeStates[state]).toMatchObject({ label: meta.label, mark: meta.glyph })
    }
    expect(adeUiState).toEqual({ working: 'running', needs_you: 'needs_you', blocked: 'blocked', idle: 'idle', unknown: 'unknown' })
  })
})
