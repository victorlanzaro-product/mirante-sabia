import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/src/App'
import { APP_PREFERENCES_STORAGE_KEY, applyAppPreferences, DEFAULT_APP_PREFERENCES, loadAppPreferences, normalizeAppPreferences, resetPreferences, saveAppPreferences } from '../../src/renderer/src/app-preferences'
import { Onboarding, type OnboardingProps } from '../../src/renderer/src/cerrado/Onboarding'
import { LANGUAGES, TEXTS, type Language } from '../../src/renderer/src/idiomas/textos'
import { LanguageContext } from '../../src/renderer/src/idiomas/useTexts'
import type { OnboardingStep } from '../../src/renderer/src/onboarding-model'
import { filterSettingsSections } from '../../src/renderer/src/settings-model'
import { buildWelcome } from '../../src/renderer/src/welcome-model'
import { renderSettings, settingsSession } from './support/settings-session'

const noop = () => undefined
afterEach(() => vi.unstubAllGlobals())

const storage = (values = new Map<string, string>()) => ({ getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } })

/** Caminho e valor de cada texto; funções entram com argumentos de exemplo. */
const leaves = (value: unknown, path = ''): Array<[string, string]> =>
  typeof value === 'string' ? [[path, value]]
    : typeof value === 'function' ? [[path, String(value(...Array.from({ length: value.length }, () => 2)))]]
      : Object.entries(value as object).flatMap(([key, item]) => leaves(item, `${path}.${key}`))

describe('idioma salvo', () => {
  it('sem escolha ou com valor desconhecido, abre em português', () => {
    expect(normalizeAppPreferences({}).language).toBe('pt-BR')
    expect(normalizeAppPreferences({ language: 'xx' }).language).toBe('pt-BR')
  })

  it('a escolha volta ao reabrir', () => {
    vi.stubGlobal('window', { localStorage: storage() })
    saveAppPreferences({ ...DEFAULT_APP_PREFERENCES, language: 'en' })
    expect(loadAppPreferences().language).toBe('en')
  })

  it('restaurar padrões muda o resto e mantém o idioma', () => {
    expect(resetPreferences({ ...DEFAULT_APP_PREFERENCES, language: 'en', theme: 'high-contrast' })).toEqual({ ...DEFAULT_APP_PREFERENCES, language: 'en' })
  })

  it('a página avisa o idioma ao leitor de tela', () => {
    const root = { dataset: {} as Record<string, string>, lang: 'pt-BR' }
    vi.stubGlobal('document', { documentElement: root })
    applyAppPreferences({ ...DEFAULT_APP_PREFERENCES, language: 'en' })
    expect(root.lang).toBe('en')
  })
})

describe('textos', () => {
  it('todo idioma tem as mesmas chaves, sem texto vazio nem travessão', () => {
    const keys = leaves(TEXTS['pt-BR']).map(([key]) => key)
    for (const { id } of LANGUAGES) {
      const all = leaves(TEXTS[id])
      expect(all.map(([key]) => key), id).toEqual(keys)
      for (const [key, text] of all) {
        expect(text.trim(), `${id}${key}`).not.toBe('')
        expect(text, `${id}${key}`).not.toContain('—')
      }
    }
  })
})

describe('telas de prova', () => {
  const app = (language?: Language) => {
    vi.stubGlobal('window', { location: { search: '?demo=ipe', hash: '' }, localStorage: storage(new Map(language ? [[APP_PREFERENCES_STORAGE_KEY, JSON.stringify({ language })]] : [])) })
    const html = renderToStaticMarkup(createElement(App))
    return html.slice(html.indexOf('<header'), html.indexOf('</header>'))
  }

  it('o topo do app segue o idioma salvo', () => {
    expect(app()).toContain('>Trabalho<')
    const english = app('en')
    for (const text of ['>Work<', '>Office<', 'Sample data', 'aria-label="Activity"', 'aria-label="Settings"']) expect(english).toContain(text)
    expect(english).not.toMatch(/>Trabalho<|>Escritório<|Atividade|Configurações|Dados fictícios|próximo pedido/)
  })

  const onboarding = (step: OnboardingStep, language: Language) => {
    const props: OnboardingProps = {
      kind: 'first', step, onContinue: noop, onSkip: noop, onLanguage: noop,
      tools: { model: buildWelcome({ detections: [{ provider: 'claude-code', state: 'ready', checkedAt: '2026-12-24T10:00:00.000Z', nextAction: 'Ação fictícia.' }], checking: false, hasProject: false, desktop: true }), checking: false, onRecheck: noop },
      project: { ready: false, busy: false, onChoose: noop },
      prepare: { draft: { provider: 'claude-code', model: '', verificationCommand: 'npm test', autonomy: 'approval' }, readyTools: ['claude-code'], hasTestSuggestion: true, busy: false, onChange: noop, onSubmit: noop, done: true, reviewPreference: 'as-needed', onReviewPreference: noop },
      request: { text: '', busy: false, onChange: noop, onSend: noop }
    }
    return renderToStaticMarkup(createElement(LanguageContext.Provider, { value: language }, createElement(Onboarding, props)))
  }

  it('cada etapa da apresentação aparece em inglês', () => {
    for (const step of ['tool', 'project', 'team', 'request'] as const) {
      const html = onboarding(step, 'en')
      expect(html).toContain(TEXTS.en.onboarding.titles[step])
      expect(html).toContain('Skip for now')
      expect(html, step).not.toContain(TEXTS['pt-BR'].onboarding.titles[step])
    }
    expect(onboarding('team', 'en')).toContain('Claude Code · Claude Code default model')
  })

  it('a apresentação oferece o outro idioma pelo nome dele', () => {
    expect(onboarding('tool', 'pt-BR')).toMatch(/<button[^>]*lang="en"[^>]*>English</)
    expect(onboarding('tool', 'en')).toMatch(/<button[^>]*lang="pt-BR"[^>]*>Português</)
  })

  it('Configurações marca o idioma atual e a busca acha nos dois idiomas', () => {
    const html = renderSettings(settingsSession({}, { appPreferences: { ...DEFAULT_APP_PREFERENCES, language: 'en' } }), 'appearance')
    expect(html).toMatch(/lang="en"[^>]*aria-pressed="true"/)
    expect(html).toMatch(/lang="pt-BR"[^>]*aria-pressed="false"/)
    for (const word of ['idioma', 'inglês', 'language', 'english']) expect(filterSettingsSections(word).map(({ id }) => id)).toEqual(['appearance'])
  })
})
