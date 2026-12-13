export type AppView = 'ade' | 'office' | 'activity' | 'settings'

/** Hashes antigos continuam válidos: `#/canvas` (removido na A1a) abre a ADE; vazio ou desconhecido também. */
export function parseViewHash(hash: string): AppView {
  const value = hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase()
  if (value === 'escritorio' || value === 'escritório') return 'office'
  return value === 'office' || value === 'activity' || value === 'settings' ? value : 'ade'
}

export const viewFromHash = (): AppView => parseViewHash(typeof window === 'undefined' ? '' : window.location.hash)
