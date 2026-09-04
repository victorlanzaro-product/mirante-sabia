export type AppView = 'office' | 'canvas' | 'activity' | 'settings'

export const viewFromHash = (): AppView => {
  const value = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#\/?/, '')
  return value === 'canvas' || value === 'activity' || value === 'settings' ? value : 'office'
}
