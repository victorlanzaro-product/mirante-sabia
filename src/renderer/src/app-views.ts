export type AppView = 'ade' | 'office' | 'activity' | 'settings'

/** Hashes antigos continuam válidos: `#/canvas` (removido na A1a) e `#/dividido` (removido na fase 5) abrem a ADE; vazio ou desconhecido também. */
export function parseViewHash(hash: string): AppView {
  const value = hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase()
  if (value === 'escritorio' || value === 'escritório') return 'office'
  return value === 'office' || value === 'activity' || value === 'settings' ? value : 'ade'
}

export const viewFromHash = (): AppView => parseViewHash(typeof window === 'undefined' ? '' : window.location.hash)

/** Hash gravado ao navegar; `#/ade` e `#/office` continuam como antes. */
export const hashFor = (view: AppView): string => `#/${view}`

/** Vista que mostra a sessão do agente: o F8 não precisa trocar de tela nela. */
export const hasSession = (view: AppView): boolean => view === 'ade'
