import { DEFAULT_OFFICE_CITY, isOfficeCityId, type OfficeCityId } from './cerrado/office-cities'
import { DEFAULT_LANGUAGE, isLanguage, type Language } from './idiomas/textos'

export type AppThemeId = 'cerrado-night' | 'cerrado-morning' | 'high-contrast'
export type AppFontScale = 'compact' | 'default' | 'comfortable'
export type DefaultWorkView = 'ade' | 'office'
export type AgentConversationMode = 'chat' | 'terminal'
export type TerminalCursorStyle = 'block' | 'bar' | 'underline'
export type NextRequestShortcut = 'F8' | 'Alt+N' | 'Alt+J'

export interface TerminalPreferences {
  fontSize: number
  cursorStyle: TerminalCursorStyle
  cursorBlink: boolean
  scrollback: number
}

export interface AppPreferences {
  theme: AppThemeId
  fontScale: AppFontScale
  defaultView: DefaultWorkView
  conversationMode: AgentConversationMode
  reducedMotion: boolean
  terminalFontSize: number
  terminalCursorStyle: TerminalCursorStyle
  terminalCursorBlink: boolean
  terminalScrollback: number
  nextRequestShortcut: NextRequestShortcut
  /** Cidade escolhida quando o Escritório tinha janela. Sem uso na tela, mas continua guardada. */
  officeCity: OfficeCityId
  language: Language
}

export const APP_PREFERENCES_STORAGE_KEY = 'mirante.preferences.v1'

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  theme: 'cerrado-night',
  fontScale: 'default',
  defaultView: 'ade',
  conversationMode: 'chat',
  reducedMotion: false,
  terminalFontSize: 13,
  terminalCursorStyle: 'block',
  terminalCursorBlink: true,
  terminalScrollback: 5000,
  nextRequestShortcut: 'F8',
  officeCity: DEFAULT_OFFICE_CITY,
  language: DEFAULT_LANGUAGE
}

export const TERMINAL_FONT_SIZES: readonly number[] = [12, 13, 14, 15, 16]
export const TERMINAL_SCROLLBACK_OPTIONS: readonly number[] = [1000, 5000, 10000]
export const TERMINAL_CURSOR_STYLES: ReadonlyArray<{ id: TerminalCursorStyle; label: string }> = [
  { id: 'block', label: 'Bloco' },
  { id: 'bar', label: 'Barra' },
  { id: 'underline', label: 'Sublinhado' }
]
export const NEXT_REQUEST_SHORTCUTS: ReadonlyArray<{ id: NextRequestShortcut; label: string; aria: string }> = [
  { id: 'F8', label: 'F8', aria: 'F8' },
  { id: 'Alt+N', label: 'Alt+N', aria: 'Alt+N' },
  { id: 'Alt+J', label: 'Alt+J', aria: 'Alt+J' }
]

export const APP_THEMES: ReadonlyArray<{ id: AppThemeId; label: string; description: string; swatches: readonly [string, string, string] }> = [
  {
    id: 'cerrado-night',
    label: 'Cerrado ao Entardecer',
    description: 'Tema escuro padrão com superfícies azul-noite, verde só na ação principal e âmbar só para o que espera você.',
    swatches: ['#10182b', '#141d31', '#1f7a4d']
  },
  {
    id: 'cerrado-morning',
    label: 'Cerrado Manhã',
    description: 'Tema claro e limpo para ambientes iluminados, mantendo contraste legível.',
    swatches: ['#f4f6fa', '#ffffff', '#00735e']
  },
  {
    id: 'high-contrast',
    label: 'Alto Contraste',
    description: 'Bordas reforçadas e contraste máximo para leitura prolongada.',
    swatches: ['#090d16', '#141c2e', '#ffd181']
  }
]

export const FONT_SCALE_OPTIONS: ReadonlyArray<{ id: AppFontScale; label: string; hint: string }> = [
  { id: 'compact', label: 'Compacto', hint: 'Mais informação por tela' },
  { id: 'default', label: 'Padrão', hint: 'Equilíbrio recomendado' },
  { id: 'comfortable', label: 'Amplo', hint: 'Texto maior para leitura' }
]

export const DEFAULT_VIEW_OPTIONS: ReadonlyArray<{ id: DefaultWorkView; label: string; hint: string }> = [
  { id: 'ade', label: 'Trabalho', hint: 'Arquivos, agentes, conversa e terminal' },
  { id: 'office', label: 'Escritório', hint: 'Time em pixel art do Cerrado' }
]

export function normalizeAppPreferences(raw: unknown): AppPreferences {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const theme = source.theme === 'cerrado-morning' || source.theme === 'high-contrast' ? source.theme : 'cerrado-night'
  const fontScale = source.fontScale === 'compact' || source.fontScale === 'comfortable' ? source.fontScale : 'default'
  // Vista salva que não existe mais (como a `split`, removida na fase 5) abre na ADE.
  const defaultView = source.defaultView === 'office' ? 'office' : 'ade'
  const conversationMode: AgentConversationMode = source.conversationMode === 'terminal' ? 'terminal' : 'chat'
  const reducedMotion = source.reducedMotion === true
  const rawFont = typeof source.terminalFontSize === 'number' ? Math.round(source.terminalFontSize) : 13
  const terminalFontSize = TERMINAL_FONT_SIZES.includes(rawFont) ? rawFont : 13
  const terminalCursorStyle: TerminalCursorStyle = source.terminalCursorStyle === 'bar' || source.terminalCursorStyle === 'underline' ? source.terminalCursorStyle : 'block'
  const terminalCursorBlink = typeof source.terminalCursorBlink === 'boolean' ? source.terminalCursorBlink : true
  const rawScroll = typeof source.terminalScrollback === 'number' ? source.terminalScrollback : 5000
  const terminalScrollback = TERMINAL_SCROLLBACK_OPTIONS.includes(rawScroll) ? rawScroll : 5000
  const nextRequestShortcut: NextRequestShortcut = source.nextRequestShortcut === 'Alt+N' || source.nextRequestShortcut === 'Alt+J' ? source.nextRequestShortcut : 'F8'
  const officeCity: OfficeCityId = isOfficeCityId(source.officeCity) ? source.officeCity : DEFAULT_OFFICE_CITY
  const language = isLanguage(source.language) ? source.language : DEFAULT_LANGUAGE
  return { theme, fontScale, defaultView, conversationMode, reducedMotion, terminalFontSize, terminalCursorStyle, terminalCursorBlink, terminalScrollback, nextRequestShortcut, officeCity, language }
}

/** "Restaurar padrões" não troca o idioma: a pessoa pode não conseguir ler o caminho de volta. */
export const resetPreferences = (current: AppPreferences): AppPreferences => ({ ...DEFAULT_APP_PREFERENCES, language: current.language })

export function terminalPreferencesFrom(prefs: AppPreferences): TerminalPreferences {
  return {
    fontSize: prefs.terminalFontSize,
    cursorStyle: prefs.terminalCursorStyle,
    cursorBlink: prefs.terminalCursorBlink,
    scrollback: prefs.terminalScrollback
  }
}

export function loadAppPreferences(): AppPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_APP_PREFERENCES }
  try {
    const raw = window.localStorage.getItem(APP_PREFERENCES_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_APP_PREFERENCES }
    return normalizeAppPreferences(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_APP_PREFERENCES }
  }
}

export function saveAppPreferences(prefs: AppPreferences): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(APP_PREFERENCES_STORAGE_KEY, JSON.stringify(prefs))
  } catch { /* modo privado / sem storage */ }
}

export function applyAppPreferences(prefs: AppPreferences): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.lang = prefs.language
  root.dataset.theme = prefs.theme
  root.dataset.fontScale = prefs.fontScale
  if (prefs.reducedMotion) root.dataset.reducedMotion = 'true'
  else delete root.dataset.reducedMotion
}
