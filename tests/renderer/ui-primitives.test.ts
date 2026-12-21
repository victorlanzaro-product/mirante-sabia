import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, semanticColors, usedPairs } from '../../src/renderer/src/palette'
import {
  Button, EmptyState, Field, nextTabForKey, Notice, Panel, PanelHeader, StateBadge, stateMeta, Tabs, uiStates, type UiState
} from '../../src/renderer/src/ui'

// 5c · Primitivos. Renderização estática (ambiente node, sem DOM): conferimos papel ARIA, rótulo e classe.
const html = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element)
const uiCss = readFileSync('src/renderer/src/ui/ui.css', 'utf8')
const noop = () => {}

describe('stateMeta e StateBadge', () => {
  it('cobre todos os estados do plano, cada um com rótulo, ícone e cor', () => {
    expect(uiStates).toEqual(['running', 'reviewing', 'needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed', 'no_signal', 'idle', 'unknown'])
    for (const state of uiStates) {
      expect(stateMeta[state].label).not.toBe('')
      expect(stateMeta[state].glyph).not.toBe('')
    }
  })

  it.each([
    ['running', 'Trabalhando', 'play', 'running', '▶'],
    ['reviewing', 'Revisando', 'diamond', 'review', '◆'],
    ['needs_you', 'Esperando você', 'clock', 'needs-you', '◷'],
    ['delivery_ready', 'Entrega pronta', 'clock', 'needs-you', '◷'],
    ['plan_pending', 'Plano pendente', 'clock', 'needs-you', '◷'],
    ['blocked', 'Bloqueado', 'blocked', 'blocked', '⊘'],
    ['failed', 'Falhou', 'failed', 'blocked', '×'],
    ['no_signal', 'Sem sinal', 'signal-off', 'idle', '◌'],
    ['idle', 'Ocioso', 'idle', 'idle', '○'],
    ['unknown', 'desconhecido', 'dash', 'idle', '–']
  ] as const)('%s → "%s", ícone %s, tom %s', (state, label, icon, tone, glyph) => {
    expect(stateMeta[state]).toMatchObject({ label, icon, tone, glyph })
    const markup = html(createElement(StateBadge, { state }))
    expect(markup).toContain(`class="ui-state-badge ui-state--${tone}"`)
    expect(markup).toContain(`role="img" aria-label="${label}"`)
    expect(markup).toMatch(/<svg class="ui-state-icon"[^>]*aria-hidden="true"/)
    expect(markup).toContain(`<span class="ui-state-label">${label}</span>`)
  })

  it('o violeta de "em revisão" é a cor de revisão e o âmbar fica para quem espera você', () => {
    expect(semanticColors[stateMeta.reviewing.token]).toBe('#b89cff')
    for (const state of ['needs_you', 'delivery_ready', 'plan_pending'] as const) expect(semanticColors[stateMeta[state].token]).toBe('#ffc65c')
    expect(semanticColors[stateMeta.running.token]).toBe('#8ec5ff')
    expect(semanticColors[stateMeta.blocked.token]).toBe('#ff9db4')
    const amberTokens = Object.entries(semanticColors).filter(([, value]) => value === semanticColors.stateNeedsYou).map(([token]) => token)
    expect(amberTokens).toEqual(['stateNeedsYou', 'stateNeedsYouBorder'])
  })

  it('estados de cor diferente nunca compartilham ícone (forma distingue sem cor)', () => {
    const iconTone = new Map<string, string>()
    for (const state of uiStates) {
      const { icon, tone } = stateMeta[state]
      expect(iconTone.get(icon) ?? tone, icon).toBe(tone)
      iconTone.set(icon, tone)
    }
  })

  it('cada classe de tom tem regra de cor em ui.css apontando para --color-state-*', () => {
    for (const tone of new Set(uiStates.map((state) => stateMeta[state].tone)))
      expect(uiCss).toContain(`.ui-state--${tone} { color: var(--color-state-${tone}); }`)
  })

  it('acrescenta a classe de contexto sem perder a do primitivo', () => {
    expect(html(createElement(StateBadge, { state: 'running' as UiState, className: 'ade-state' }))).toContain('class="ui-state-badge ui-state--running ade-state"')
  })
})

describe('Panel e PanelHeader', () => {
  it('section nomeada pelo título, com cabeçalho, meta e ações', () => {
    const markup = html(createElement(Panel, { labelledBy: 'p-title' },
      createElement(PanelHeader, { id: 'p-title', title: 'Quadro', meta: '4', actions: createElement(Button, { variant: 'text', size: 'sm' }, 'Ver tudo') })))
    expect(markup).toMatch(/^<section class="ui-panel" aria-labelledby="p-title">/)
    expect(markup).toContain('<h2 id="p-title" class="ui-panel-title">Quadro</h2>')
    expect(markup).toContain('<span class="ui-panel-meta">4</span>')
    expect(markup).toContain('<div class="ui-panel-actions"><button type="button" class="ui-button ui-button--text ui-button--sm is-quiet">Ver tudo</button></div>')
  })

  it('aceita rótulo direto, elevado e nível de título', () => {
    const markup = html(createElement(Panel, { label: 'Sessão', as: 'div', tone: 'raised' }, createElement(PanelHeader, { title: 'Mirante', level: 3 })))
    expect(markup).toContain('<div class="ui-panel ui-panel--raised" aria-label="Sessão">')
    expect(markup).toContain('<h3 class="ui-panel-title">Mirante</h3>')
  })
})

describe('Button', () => {
  it.each(['primary', 'secondary', 'text'] as const)('variante %s vira classe e type="button" por padrão', (variant) => {
    const role = variant === 'primary' ? ' is-primary' : variant === 'text' ? ' is-quiet' : ''
    expect(html(createElement(Button, { variant }, 'Ok'))).toBe(`<button type="button" class="ui-button ui-button--${variant} ui-button--md${role}">Ok</button>`)
  })

  it('ícone decorativo fica aria-hidden e desabilitado é nativo', () => {
    const markup = html(createElement(Button, { variant: 'primary', size: 'sm', disabled: true, icon: '✓' }, 'Revisar entrega'))
    expect(markup).toContain('disabled=""')
    expect(markup).toContain('<span class="ui-button-icon" aria-hidden="true">✓</span>Revisar entrega')
  })

  it('desabilitado não usa opacidade: texto secundário (4,5:1) e borda forte (3:1) sobre o elevado', () => {
    expect(uiCss).toMatch(/button\.ui-button:disabled \{ opacity: 1; border-color: var\(--color-border-strong\); background: var\(--color-surface-raised\); color: var\(--color-text-muted\);/)
    expect(contrastRatio(semanticColors.textMuted, semanticColors.surfaceRaised)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(semanticColors.borderStrong, semanticColors.surfaceRaised)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(semanticColors.borderStrong, semanticColors.bg)).toBeGreaterThanOrEqual(3)
  })
})

describe('Field', () => {
  it('liga rótulo, dica e erro ao controle', () => {
    const markup = html(createElement(Field, { id: 'goal', label: 'Objetivo', hint: 'Uma frase.', error: 'Obrigatório.' }))
    expect(markup).toContain('<label class="ui-field-label" for="goal">Objetivo</label>')
    expect(markup).toMatch(/<input id="goal" aria-describedby="goal-hint goal-error" aria-invalid="true" class="ui-field-control"\/>/)
    expect(markup).toContain('<p id="goal-hint" class="ui-field-hint">Uma frase.</p>')
    expect(markup).toContain('<p id="goal-error" class="ui-field-error"><span aria-hidden="true">⊘</span> Obrigatório.</p>')
    expect(markup).toContain('class="ui-field has-error"')
  })

  it('sem dica nem erro não declara aria-describedby; select e textarea usam o mesmo contrato', () => {
    const select = html(createElement(Field, { id: 'runtime', label: 'Runtime', control: 'select', children: createElement('option', null, 'Codex') }))
    expect(select).toContain('<select id="runtime" class="ui-field-control"><option>Codex</option></select>')
    const textarea = html(createElement(Field, { id: 'brief', label: 'Instrução', control: 'textarea', hint: 'Fica no Event Log.' }))
    expect(textarea).toContain('<textarea id="brief" aria-describedby="brief-hint" class="ui-field-control"></textarea>')
  })
})

describe('Notice e EmptyState', () => {
  it.each([
    ['info', 'status', 'i', 'Informação'],
    ['warning', 'status', '!', 'Atenção'],
    ['error', 'alert', '⊘', 'Erro']
  ] as const)('%s: papel %s, ícone e tipo escrito', (tone, role, glyph, label) => {
    const markup = html(createElement(Notice, { tone, title: 'Título' }, 'Corpo'))
    expect(markup).toContain(`<div class="ui-notice ui-notice--${tone}" role="${role}">`)
    expect(markup).toContain(`<span class="ui-notice-icon" aria-hidden="true">${glyph}</span>`)
    expect(markup).toContain(`<span class="ui-visually-hidden">${label}: </span>Título`)
    expect(markup).toContain('<div class="ui-notice-text">Corpo</div>')
  })

  it('EmptyState explica e oferece a próxima ação', () => {
    const markup = html(createElement(EmptyState, { title: 'Nada aqui.', action: createElement(Button, null, 'Nova tarefa') }, 'Crie a primeira tarefa.'))
    expect(markup).toBe('<div class="ui-empty"><p class="ui-empty-title">Nada aqui.</p><p class="ui-empty-text">Crie a primeira tarefa.</p>'
      + '<div class="ui-empty-action"><button type="button" class="ui-button ui-button--secondary ui-button--md">Nova tarefa</button></div></div>')
  })
})

describe('Tabs', () => {
  const items = [{ id: 'trabalho', label: 'Trabalho' }, { id: 'escritorio', label: 'Escritório' }, { id: 'atividade', label: 'Atividade' }] as const
  const tabs = (selected?: (typeof items)[number]['id']) => html(createElement(Tabs<(typeof items)[number]['id']>, {
    items, selected, onSelect: noop, label: 'Modos', tabId: (id) => `tab-${id}`, panelId: 'painel'
  }))

  it('tablist nomeada, tabs com aria-selected, aria-controls e roving tabindex', () => {
    const markup = tabs('escritorio')
    expect(markup).toContain('<div class="ui-tabs" role="tablist" aria-label="Modos">')
    expect(markup).toContain('<button id="tab-trabalho" type="button" role="tab" aria-selected="false" aria-controls="painel" tabindex="-1" class="ui-tab">Trabalho</button>')
    expect(markup).toContain('<button id="tab-escritorio" type="button" role="tab" aria-selected="true" aria-controls="painel" tabindex="0" class="ui-tab is-selected">Escritório</button>')
  })

  it('sem aba marcada, a primeira recebe o foco de Tab', () => {
    expect(tabs().match(/tabindex="0"/g)).toHaveLength(1)
    expect(tabs()).toContain('id="tab-trabalho" type="button" role="tab" aria-selected="false" aria-controls="painel" tabindex="0"')
  })

  it('setas, Home e End em ciclo', () => {
    expect(nextTabForKey(items, 'atividade', 'ArrowRight')).toBe('trabalho')
    expect(nextTabForKey(items, 'trabalho', 'ArrowLeft')).toBe('atividade')
    expect(nextTabForKey(items, 'escritorio', 'Home')).toBe('trabalho')
    expect(nextTabForKey(items, 'trabalho', 'End')).toBe('atividade')
    expect(nextTabForKey(items, 'trabalho', 'Enter')).toBeUndefined()
  })

  it('um só marcador: o sublinhado menta da aba ativa', () => {
    expect(uiCss).toMatch(/button\.ui-tab\.is-selected::after \{[^}]*background: var\(--color-action-text\);/)
    expect(uiCss).not.toMatch(/ui-tab[^{]*\{[^}]*(text-decoration|box-shadow: inset)/)
  })
})

describe('ui.css e contraste dos pares novos', () => {
  it('não usa !important nem cor literal', () => {
    const css = uiCss.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(/!important/)
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
  })

  it('os raios do primitivo vêm da escala 6/8/10', () => {
    const radii = [...uiCss.matchAll(/border-radius: ([^;]+);/g)].map(([, value]) => value)
    for (const value of radii) expect(value, value).toMatch(/^(var\(--radius-(sm|md|lg)\)( |$))+|^50%$|^2px$|^var\(--radius-sm\) var\(--radius-sm\) 0 0$/)
  })

  it('os pares dos primitivos estão em usedPairs', () => {
    const has = (fg: string, bg: string, kind: string) => usedPairs.some((pair) => pair.fg === fg && pair.bg === bg && pair.kind === kind)
    expect(has('textMuted', 'surfaceRaised', 'text')).toBe(true)
    expect(has('borderStrong', 'surfaceRaised', 'ui')).toBe(true)
    expect(has('actionText', 'surface', 'ui')).toBe(true)
    expect(has('stateNeedsYou', 'stateNeedsYouBg', 'text')).toBe(true)
    expect(has('stateBlocked', 'stateBlockedBg', 'text')).toBe(true)
    expect(has('textMuted', 'stateBlockedBg', 'text')).toBe(true)
    expect(has('stateReview', 'surfaceRaised', 'text')).toBe(true)
  })
})
