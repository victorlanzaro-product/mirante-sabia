export type AppView = 'ade' | 'office' | 'split' | 'activity' | 'settings'

/** Hashes antigos continuam válidos: `#/canvas` (removido na A1a) abre a ADE; vazio ou desconhecido também. */
export function parseViewHash(hash: string): AppView {
  const value = hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase()
  if (value === 'escritorio' || value === 'escritório') return 'office'
  if (value === 'dividido') return 'split'
  return value === 'office' || value === 'activity' || value === 'settings' ? value : 'ade'
}

export const viewFromHash = (): AppView => parseViewHash(typeof window === 'undefined' ? '' : window.location.hash)

/** Hash gravado ao navegar; `#/ade` e `#/office` continuam como antes. */
export const hashFor = (view: AppView): string => `#/${view === 'split' ? 'dividido' : view}`

/** Vistas que mostram a sessão do agente: o F8 não precisa trocar de tela nelas. */
export const hasSession = (view: AppView): boolean => view === 'ade' || view === 'split'
