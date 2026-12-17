import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface NotificationPreferences {
  enabled: boolean
  showBadge: boolean
  mutedProjectIds: string[]
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  showBadge: true,
  mutedProjectIds: []
}

let filePath: string | null = null
let current: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, mutedProjectIds: [] }
let onChangeListener: ((prefs: NotificationPreferences) => void) | null = null

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const mutedProjectIds = Array.isArray(source.mutedProjectIds)
    ? [...new Set(source.mutedProjectIds.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim()))]
    : []
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : true,
    showBadge: typeof source.showBadge === 'boolean' ? source.showBadge : true,
    mutedProjectIds
  }
}

export async function loadNotificationPreferences(path: string): Promise<NotificationPreferences> {
  filePath = path
  try {
    const raw = JSON.parse(await readFile(path, 'utf8'))
    current = normalizeNotificationPreferences(raw)
  } catch {
    current = { ...DEFAULT_NOTIFICATION_PREFERENCES, mutedProjectIds: [] }
  }
  return getNotificationPreferences()
}

export function getNotificationPreferences(): NotificationPreferences {
  return { ...current, mutedProjectIds: [...current.mutedProjectIds] }
}

export function onNotificationPreferencesChange(listener: ((prefs: NotificationPreferences) => void) | null): void {
  onChangeListener = listener
}

export async function saveNotificationPreferences(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
  current = normalizeNotificationPreferences({
    ...current,
    ...patch,
    mutedProjectIds: patch.mutedProjectIds ?? current.mutedProjectIds
  })
  if (filePath) {
    await mkdir(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    await writeFile(tmp, JSON.stringify(current, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  }
  const snapshot = getNotificationPreferences()
  onChangeListener?.(snapshot)
  return snapshot
}
