import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Onboarding, type OnboardingProps } from '../../src/renderer/src/cerrado/Onboarding'
import type { OnboardingStep } from '../../src/renderer/src/onboarding-model'
import { TEXTS } from '../../src/renderer/src/idiomas/textos'
import { LanguageContext } from '../../src/renderer/src/idiomas/useTexts'
import { buildWelcome } from '../../src/renderer/src/welcome-model'

const nothing = () => undefined
const model = (state: 'ready' | 'missing') => buildWelcome({ detections: [{ provider: 'claude-code', state, checkedAt: '2026-12-24T10:00:00.000Z', nextAction: 'Ação fictícia.' }], checking: false, hasProject: false, desktop: true })
const props = (step: OnboardingStep, extra: Partial<OnboardingProps> = {}): OnboardingProps => ({
  kind: 'first', step, onContinue: nothing, onSkip: nothing,
  tools: { model: model('ready'), checking: false, onRecheck: nothing, demoHref: '?demo=ipe' },
  project: { ready: false, busy: false, onChoose: nothing },
  prepare: { draft: { provider: 'claude-code', model: '', verificationCommand: 'npm test', autonomy: 'approval' }, readyTools: ['claude-code'], hasTestSuggestion: true, busy: false, onChange: nothing, onSubmit: nothing, done: false, reviewPreference: 'as-needed', onReviewPreference: nothing },
  request: { text: '', busy: false, onChange: nothing, onSend: nothing },
  ...extra
})
const render = (value: OnboardingProps) => renderToStaticMarkup(createElement(Onboarding, value))
const primaries = (html: string) => html.match(/<button[^>]*ui-button--primary[^>]*>[^<]*/g) ?? []
const STEPS: OnboardingStep[] = ['tool', 'project', 'team', 'request']

describe('tela do onboarding', () => {
  it('tem uma ação principal, uma etapa atual e como pular em toda etapa', () => {
    for (const step of STEPS) {
      const html = render(props(step))
      expect(primaries(html), step).toHaveLength(1)
      expect(html.match(/aria-current="step"/g), step).toHaveLength(1)
      expect(html, step).toContain('Pular por enquanto')
      expect(html, step).toContain(`Etapa ${STEPS.indexOf(step) + 1} de 4`)
    }
  })

  it('sem ferramenta, mostra o comando, conferir de novo e a demonstração', () => {
    const html = render(props('tool', { tools: { model: model('missing'), checking: false, onRecheck: nothing, demoHref: '?demo=ipe' } }))
    expect(html).toContain('<code>curl -fsSL https://claude.ai/install.sh | bash</code>')
    expect(primaries(html)[0]).toContain('Conferir de novo')
    expect(html).toContain('href="?demo=ipe"')
    expect(html).toContain('Não quer usar o terminal? Conectar com uma chave de API')
    expect(html).not.toContain('Salvar API Key')
  })

  it('com chave de API salva e sem CLI, a etapa Ferramenta fica pronta', () => {
    const html = render(props('tool', { tools: { model: model('missing'), checking: false, onRecheck: nothing, apiKeyConfigured: true } }))
    expect(html).toContain('Achei uma chave de API neste computador.')
    expect(primaries(html)[0]).toContain('Continuar')
  })

  it('sem o Git no computador, pede para instalar e conferir, em vez de outra pasta', () => {
    for (const [language, text] of [['pt-BR', 'Falta o Git neste computador'], ['en', 'Git is missing on this computer']] as const) {
      const step = createElement(Onboarding, props('project', { project: { ready: false, issue: 'git_missing', onGitFound: nothing, busy: false, onChoose: nothing } }))
      const html = renderToStaticMarkup(createElement(LanguageContext.Provider, { value: language }, step))
      expect(html).toMatch(new RegExp(`role="alert"[^>]*>${text}`))
      expect(html).toContain('<code>xcode-select --install</code>')
      expect(primaries(html)).toHaveLength(1)
      expect(primaries(html)[0]).toContain(language === 'en' ? 'Check again' : 'Conferir de novo')
    }
  })

  it('pasta sem Git explica e pede outra', () => {
    const html = render(props('project', { project: { ready: false, issue: 'not_git', busy: false, onChoose: nothing } }))
    expect(html).toMatch(/role="alert"[^>]*>Essa pasta não usa Git/)
    expect(primaries(html)[0]).toContain('Escolher outra pasta')
  })

  it('o time mostra ferramenta e modelo; os ajustes ficam fechados', () => {
    const html = render(props('team'))
    expect(html.match(/Claude Code · modelo padrão do Claude Code/g)).toHaveLength(2)
    expect(html).toContain('<code>npm test</code>')
    expect(html).toMatch(/<details class="ob-more"><summary>Ajustar/)
  })

  it('o aviso de projeto sem teste aparece fora dos ajustes', () => {
    const base = props('team')
    const html = render({ ...base, prepare: { ...base.prepare, draft: { ...base.prepare.draft, verificationCommand: '' } } })
    expect(html.indexOf('Sem um comando de teste')).toBeGreaterThan(0)
    expect(html.indexOf('Sem um comando de teste')).toBeLessThan(html.indexOf('<details'))
  })

  it('o primeiro pedido oferece as três ideias e só envia com texto', () => {
    const html = render(props('request'))
    for (const idea of TEXTS['pt-BR'].onboarding.request.ideas) expect(html).toContain(idea)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Enviar/)
    expect(html).toContain('ob-cheer')
  })

  it('projeto novo de quem já usa: duas etapas e sem comemoração', () => {
    const html = render(props('request', { kind: 'project' }))
    expect(html).toContain('Etapa 2 de 2')
    expect(html).not.toContain('ob-cheer')
  })
})

describe('movimento do onboarding', () => {
  const css = readFileSync('src/renderer/src/cerrado/onboarding.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  it('voo até 0,9 s, comemoração até 1,2 s e nada em repetição infinita', () => {
    const seconds = [...css.matchAll(/(?:animation|transition):([^;]+);/g)].flatMap((rule) => [...rule[1].matchAll(/(\d*\.?\d+)s\b/g)].map((time) => Number(time[1])))
    expect(Math.max(...seconds)).toBeLessThanOrEqual(1.2)
    expect(css).not.toContain('infinite')
  })

  it('só anima transform, opacity e o quadro do sprite', () => {
    const frames = [...css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})+)/g)].map((match) => match[1]).join(' ')
    const used = new Set([...frames.matchAll(/([a-z-]+):/g)].map((match) => match[1]))
    expect([...used].sort()).toEqual(['background-position', 'opacity', 'transform'])
  })

  it('todo elemento animado para com movimento reduzido', () => {
    const [moving, reduced] = css.split('@media (prefers-reduced-motion: reduce)')
    for (const match of moving.matchAll(/(?:^|\n)(\.[^{\n]+) \{[^}]*\banimation:/g)) expect(reduced, match[1]).toContain(match[1].trim())
    expect(reduced).toContain('.ob-bird { transition: none; }')
  })
})
