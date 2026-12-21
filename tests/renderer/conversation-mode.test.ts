import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_PREFERENCES_STORAGE_KEY, DEFAULT_APP_PREFERENCES, loadAppPreferences, normalizeAppPreferences, saveAppPreferences } from '../../src/renderer/src/app-preferences'
import { conversationTabForSelection, warnsBeforeSending } from '../../src/renderer/src/conversation-mode'

describe('preferência de conversa com agentes', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('abre Chat para uma pessoa agente e Terminal quando essa preferência está salva', () => {
    expect(conversationTabForSelection('chat', false)).toBe('chat')
    expect(conversationTabForSelection('terminal', false)).toBe('terminal')
  })

  it('mantém a conversa do Mirante no Chat em qualquer preferência', () => {
    expect(conversationTabForSelection('chat', true)).toBe('chat')
    expect(conversationTabForSelection('terminal', true)).toBe('chat')
  })

  it('usa Chat para instalações antigas sem essa preferência', () => {
    const { conversationMode: _conversationMode, ...legacy } = DEFAULT_APP_PREFERENCES
    expect(normalizeAppPreferences(legacy).conversationMode).toBe('chat')
  })

  it('persiste e restaura a preferência sem depender da sessão atual', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value)
    } })
    const preferences = { ...DEFAULT_APP_PREFERENCES, conversationMode: 'terminal' as const }
    saveAppPreferences(preferences)
    expect(values.get(APP_PREFERENCES_STORAGE_KEY)).toContain('"conversationMode":"terminal"')
    expect(loadAppPreferences().conversationMode).toBe('terminal')
  })

  it('mostra o aviso antes de enviar no Chat enquanto o agente trabalha', () => {
    expect(warnsBeforeSending(false, true)).toBe(true)
    expect(warnsBeforeSending(false, false)).toBe(false)
    expect(warnsBeforeSending(true, true)).toBe(false)
  })
})
