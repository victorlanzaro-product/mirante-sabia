import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEXTS, type Language } from '../../src/renderer/src/idiomas/textos'
import type { PrivacyActions, SettingsSessionData } from '../../src/renderer/src/operator-session'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'
import { settingsData } from './support/settings-session'

let doc: MiniDocument
let container: MiniElement
let root: Root
let openWindow: ReturnType<typeof vi.fn>
let fetchSpy: ReturnType<typeof vi.fn>
let PrivacySection: typeof import('../../src/renderer/src/PrivacySection')['PrivacySection']
let LanguageContext: typeof import('../../src/renderer/src/idiomas/useTexts')['LanguageContext']
const onConnectTool = vi.fn()

const actions = () => ({
  pendingDeliveries: 0,
  deleteHistory: vi.fn<PrivacyActions['deleteHistory']>(async () => ({ ok: true, oldCopies: [] })),
  oldCopies: vi.fn<PrivacyActions['oldCopies']>(async () => []),
  openDataFolder: vi.fn<PrivacyActions['openDataFolder']>(async () => {}),
  openRules: vi.fn<PrivacyActions['openRules']>(async () => {}),
  prepareReport: vi.fn<PrivacyActions['prepareReport']>(async ({ text }) => ({ id: 'relato-1', text: `[Problema] ${text}\n\nMirante 0.1.0 · macOS 26.1`, maskedCount: 0 })),
  openReport: vi.fn<PrivacyActions['openReport']>(async () => ({ textIncluded: true }))
})
const calls = (value: ReturnType<typeof actions>) => Object.values(value).flatMap((item) => typeof item === 'function' ? item.mock.calls : [])

const mount = (overrides: Partial<SettingsSessionData> = {}, language: Language = 'pt-BR') => act(() => root.render(
  createElement(LanguageContext.Provider, { value: language }, createElement(PrivacySection, { data: settingsData(overrides), onConnectTool }))
))
const button = (label: string) => {
  const found = container.querySelectorAll('button').find((item) => item.textContent.trim() === label)
  expect(found, label).toBeDefined()
  return found!
}
const click = (element: MiniElement) => act(async () => { element.dispatchEvent(new MiniEvent('click', { button: 0 })) })
const textarea = () => container.querySelector('textarea')!
const type = (value: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(textarea()), 'value')!.set!.call(textarea(), value)
  textarea().dispatchEvent(new MiniEvent('input'))
})
const submit = () => act(async () => { container.querySelector('form')!.dispatchEvent(new MiniEvent('submit')) })
const openFeedback = (language: Language = 'pt-BR') => click(button(TEXTS[language].privacy.tabs.feedback))

const pt = TEXTS['pt-BR'].privacy

beforeEach(async () => {
  doc = new MiniDocument()
  openWindow = vi.fn()
  fetchSpy = vi.fn()
  const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {}, open: openWindow }
  doc.defaultView = view
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('fetch', fetchSpy)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.resetModules() // o rascunho do relato vive no módulo
  const { createRoot } = await import('react-dom/client')
  ;({ PrivacySection } = await import('../../src/renderer/src/PrivacySection'))
  ;({ LanguageContext } = await import('../../src/renderer/src/idiomas/useTexts'))
  container = doc.createElement('div')
  doc.body.appendChild(container)
  root = createRoot(container as unknown as Element)
})
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); onConnectTool.mockClear() })

describe('Privacidade', () => {
  it.each<[Language, RegExp[]]>([
    ['pt-BR', [/não coleta nada/, /trechos vão para a IA que você conectou/, /O que você escreve vai para a IA que você conectou/, /confere sozinho o andamento desse PR até ele ser fechado/]],
    ['en', [/collect/, /AI you connected/, /GitHub/, /on its own/]]
  ])('diz para onde vai cada coisa e não faz nada ao abrir (%s)', (language, expected) => {
    const privacy = actions()
    mount({ privacy }, language)
    for (const pattern of expected) expect(container.textContent).toMatch(pattern)
    expect(calls(privacy)).toEqual([])
    expect(openWindow).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('lista só as IAs prontas, com a empresa e as regras de cada uma', async () => {
    const privacy = actions()
    mount({ privacy })
    expect(container.textContent).toContain('OpenAI')
    expect(container.textContent).toContain('Anthropic')
    expect(container.textContent).not.toContain('Cursor')
    privacy.openRules.mockRejectedValueOnce(new Error('sem navegador'))
    await click(container.querySelectorAll('.privacy-link').find((item) => item.textContent.includes('Anthropic'))!)
    expect(privacy.openRules).toHaveBeenCalledExactlyOnceWith('claude-code')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('https://www.anthropic.com/legal/privacy')
  })

  it('só afirma que nada sai quando a conferência respondeu que não há IA', async () => {
    const privacy = actions()
    mount({ privacy, toolDetections: undefined })
    expect(container.textContent).toContain(pt.ai.loading)
    expect(container.textContent).not.toContain(pt.ai.noneText)
    const onRecheckTools = vi.fn()
    mount({ privacy, toolDetections: undefined, toolsError: 'falhou', onRecheckTools })
    expect(container.textContent).toContain(pt.ai.errorTitle)
    expect(container.textContent).not.toContain(pt.ai.noneText)
    await click(button(pt.retry))
    expect(onRecheckTools).toHaveBeenCalledTimes(1)
    mount({ privacy, toolDetections: [] })
    expect(container.textContent).toContain(pt.ai.noneText)
    await click(button(pt.ai.noneAction))
    expect(onConnectTool).toHaveBeenCalledTimes(1)
  })
})

describe('Apagar histórico', () => {
  it('pede confirmação com o foco em Manter, e Manter não apaga', async () => {
    const privacy = { ...actions(), pendingDeliveries: 2 }
    mount({ privacy })
    await click(button(pt.data.delete))
    expect(container.textContent).toContain(pt.data.confirmTitle('Projeto Fictício'))
    expect(container.textContent).toContain(pt.data.confirmPending(2))
    expect(doc.activeElement).toBe(button(pt.data.confirmNo))
    await click(button(pt.data.confirmNo))
    expect(privacy.deleteHistory).not.toHaveBeenCalled()
    expect(doc.activeElement).toBe(button(pt.data.delete))
  })

  it('apaga uma vez e confirma, sem prender o foco depois', async () => {
    const privacy = actions()
    mount({ privacy })
    await click(button(pt.data.delete))
    await click(button(pt.data.confirmYes))
    expect(privacy.deleteHistory).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain(pt.data.deleted)
    const folder = button(pt.data.openFolder)
    act(() => folder.focus())
    mount({ privacy })
    expect(doc.activeElement).toBe(button(pt.data.openFolder))
  })

  it.each<Language>(['pt-BR', 'en'])('avisa da cópia antiga antes e depois, com o caminho da pasta, e não diz que apagou tudo (%s)', async (language) => {
    const texts = TEXTS[language].privacy.data
    const copy = 'mirante-sabia.db.corrupt-1766600000000'
    const privacy = actions()
    privacy.oldCopies.mockResolvedValue([copy])
    privacy.deleteHistory.mockResolvedValue({ ok: true, oldCopies: [copy] })
    mount({ privacy }, language)
    await click(button(texts.delete))
    for (const text of [texts.oldCopiesTitle, texts.oldCopiesBefore, copy]) expect(container.textContent).toContain(text)
    await click(button(texts.openFolder))
    expect(privacy.deleteHistory).not.toHaveBeenCalled()
    await click(button(texts.confirmYes))
    for (const text of [texts.oldCopiesTitle, texts.oldCopiesAfter, copy]) expect(container.textContent).toContain(text)
    expect(container.textContent).not.toContain(texts.deleted)
    await click(button(texts.openFolder))
    expect(privacy.openDataFolder).toHaveBeenCalledTimes(2)
  })

  it('sem cópia antiga não assusta; sem conseguir conferir, avisa que pode haver', async () => {
    const privacy = actions()
    mount({ privacy })
    await click(button(pt.data.delete))
    expect(container.textContent).not.toContain(pt.data.oldCopiesTitle)
    await click(button(pt.data.confirmNo))
    privacy.oldCopies.mockRejectedValueOnce(new Error('sem permissão'))
    await click(button(pt.data.delete))
    expect(container.textContent).toContain(pt.data.oldCopiesTitle)
  })

  it.each([['busy', pt.data.busyTitle, /Nada foi apagado/], ['error', pt.data.errorTitle, /continua inteiro/]] as const)('quando não apaga (%s), avisa que o histórico continua', async (reason, title, text) => {
    const privacy = actions()
    if (reason === 'busy') privacy.deleteHistory.mockResolvedValueOnce({ ok: false, reason })
    else privacy.deleteHistory.mockRejectedValueOnce(new Error('disco'))
    mount({ privacy })
    await click(button(pt.data.delete))
    await click(button(pt.data.confirmYes))
    expect(container.textContent).toContain(title)
    expect(container.textContent).toMatch(text)
    expect(container.textContent).not.toContain(pt.data.deleted)
    await click(button(pt.retry))
    await click(button(pt.data.confirmYes))
    expect(container.textContent).toContain(pt.data.deleted)
  })

  it('fica travado com agente trabalhando e na demonstração, e some sem projeto', () => {
    mount({ privacy: actions(), activeAgentIds: ['dev'] })
    expect(button(pt.data.delete).hasAttribute('disabled')).toBe(true)
    expect(container.textContent).toContain(pt.data.deleteBlocked)
    mount()
    expect(button(pt.data.delete).hasAttribute('disabled')).toBe(true)
    expect(container.textContent).toContain(pt.demoOnly)
    mount({ privacy: actions(), project: undefined })
    expect(container.textContent).not.toContain(pt.data.title)
  })
})

describe('Feedback', () => {
  it.each<Language>(['pt-BR', 'en'])('mostra o texto exato e só abre o GitHub no clique (%s)', async (language) => {
    const texts = TEXTS[language].privacy
    const privacy = actions()
    mount({ privacy }, language)
    await openFeedback(language)
    type('A tela <b>parou</b>')
    expect(calls(privacy)).toEqual([])
    await submit()
    expect(privacy.prepareReport).toHaveBeenCalledExactlyOnceWith({ kind: 'problem', text: 'A tela <b>parou</b>', includeVersions: true, language })
    expect(container.textContent).toContain(texts.review.publicText)
    const { text } = await privacy.prepareReport.mock.results[0].value
    expect(container.querySelector('pre')!.textContent).toBe(text)
    expect(privacy.openReport).not.toHaveBeenCalled()
    await click(button(texts.review.open))
    expect(privacy.openReport).toHaveBeenCalledExactlyOnceWith('relato-1')
    expect(container.textContent).toContain(texts.sent.title)
    expect(openWindow).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('texto vazio não segue: explica e leva o foco ao campo', async () => {
    const privacy = actions()
    mount({ privacy })
    await openFeedback()
    await submit()
    expect(container.textContent).toContain(pt.feedback.empty)
    expect(doc.activeElement).toBe(textarea())
    expect(calls(privacy)).toEqual([])
  })

  it('o rascunho sobrevive à troca de aba e ao voltar da revisão', async () => {
    mount({ privacy: actions() })
    await openFeedback()
    type('Rascunho fictício')
    await click(button(pt.tabs.privacy))
    await openFeedback()
    expect(textarea().value).toBe('Rascunho fictício')
    await submit()
    await click(button(pt.review.back))
    expect(textarea().value).toBe('Rascunho fictício')
  })

  it('avisa sobre trecho escondido, texto copiado e navegador que não abriu', async () => {
    const privacy = actions()
    privacy.prepareReport.mockResolvedValue({ id: 'relato-1', text: '[Problema] [trecho escondido]', maskedCount: 1 })
    privacy.openReport.mockRejectedValueOnce(new Error('sem navegador')).mockResolvedValueOnce({ textIncluded: false })
    mount({ privacy })
    await openFeedback()
    type('API_KEY=ficticio')
    await submit()
    expect(container.textContent).toContain(pt.review.masked(1))
    await click(button(pt.review.open))
    expect(container.textContent).toContain(pt.openError.text)
    expect(container.querySelector('pre')!.textContent).toBe('[Problema] [trecho escondido]')
    await click(button(pt.retry))
    expect(container.textContent).toContain(pt.sent.pasteText)
  })

  it('na demonstração não envia', async () => {
    mount()
    await openFeedback()
    expect(button(pt.feedback.next).hasAttribute('disabled')).toBe(true)
    expect(container.textContent).toContain(pt.demoOnly)
  })
})
