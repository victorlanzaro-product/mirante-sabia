/** Boas-vindas do Mirante: só na primeira instalação, aberta até a configuração ficar completa. */
export const WELCOME_STORAGE_KEY = 'mirante-sabia:onboarding:v2'
/** Chave do onboarding antigo (faixa de autonomia); `complete` indica quem já usava o app. */
export const LEGACY_ONBOARDING_STORAGE_KEY = 'mirante-sabia:onboarding:v1'

/**
 * `none`: quem já usava o app antes das boas-vindas; não mostra nada.
 * `open`: mensagem completa, até haver ferramenta pronta e pasta de projeto.
 * `done`: configuração completa; vira uma linha recolhida para rever.
 */
export type WelcomeStage = 'none' | 'open' | 'done'

export function resolveWelcomeStage(input: { stored: string | null; legacy: string | null; hasExistingWork: boolean }): WelcomeStage {
  if (input.stored === 'open' || input.stored === 'done') return input.stored
  if (input.legacy === 'complete' || input.hasExistingWork) return 'none'
  return 'open'
}

/** A configuração mínima para trabalhar: uma ferramenta pronta e uma pasta de projeto. */
export function nextWelcomeStage(stage: WelcomeStage, setupComplete: boolean): WelcomeStage {
  return stage === 'open' && setupComplete ? 'done' : stage
}

export function readWelcomeStorage(): { stored: string | null; legacy: string | null } {
  if (typeof window === 'undefined') return { stored: null, legacy: null }
  try {
    return { stored: window.localStorage.getItem(WELCOME_STORAGE_KEY), legacy: window.localStorage.getItem(LEGACY_ONBOARDING_STORAGE_KEY) }
  } catch {
    return { stored: null, legacy: null }
  }
}

export function writeWelcomeStage(stage: WelcomeStage): void {
  if (typeof window === 'undefined' || stage === 'none') return
  try { window.localStorage.setItem(WELCOME_STORAGE_KEY, stage) } catch { /* sem storage: vale só nesta janela */ }
}
