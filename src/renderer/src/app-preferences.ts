export type AppThemeId = 'cerrado-night' | 'cerrado-morning' | 'high-contrast'
export type AppFontScale = 'compact' | 'default' | 'comfortable'
export type DefaultWorkView = 'ade' | 'office' | 'split'

export interface AppPreferences {
  theme: AppThemeId
  fontScale: AppFontScale
  defaultView: DefaultWorkView
  reducedMotion: boolean
}

export const APP_PREFERENCES_STORAGE_KEY = 'mirante.preferences.v1'

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  theme: 'cerrado-night',
  fontScale: 'default',
  defaultView: 'ade',
  reducedMotion: false
}

export const APP_THEMES: ReadonlyArray<{ id: AppThemeId; label: string; description: string; swatches: readonly [string, string, string] }> = [
  {
    id: 'cerrado-night',
    label: 'Cerrado ao Entardecer',
    description: 'Tema escuro padrão com superfícies azul-noite e acentos menta e âmbar.',
    swatches: ['#10182b', '#19233a', '#86e5cc']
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
  { id: 'office', label: 'Escritório', hint: 'Squad em pixel art do Cerrado' },
  { id: 'split', label: 'Dividido', hint: 'Sessão do agente com o Escritório ao lado' }
]

export function normalizeAppPreferences(raw: unknown): AppPreferences {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const theme = source.theme === 'cerrado-morning' || source.theme === 'high-contrast' ? source.theme : 'cerrado-night'
  const fontScale = source.fontScale === 'compact' || source.fontScale === 'comfortable' ? source.fontScale : 'default'
  const defaultView = source.defaultView === 'office' || source.defaultView === 'split' ? source.defaultView : 'ade'
  const reducedMotion = source.reducedMotion === true
  return { theme, fontScale, defaultView, reducedMotion }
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
  root.dataset.theme = prefs.theme
  root.dataset.fontScale = prefs.fontScale
  if (prefs.reducedMotion) root.dataset.reducedMotion = 'true'
  else delete root.dataset.reducedMotion
}
