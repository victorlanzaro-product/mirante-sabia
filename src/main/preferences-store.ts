import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface NotificationPreferences {
  enabled: boolean
  showBadge: boolean
  mutedProjectIds: string[]
  keepAwake?: boolean
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  showBadge: true,
  mutedProjectIds: [],
  keepAwake: true
}

let filePath: string | null = null
let current: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, mutedProjectIds: [] }
let onChangeListener: ((prefs: NotificationPreferences) => void) | null = null
let saveQueue: Promise<unknown> = Promise.resolve()

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const mutedProjectIds = Array.isArray(source.mutedProjectIds)
    ? [...new Set(source.mutedProjectIds.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim()))]
    : []
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : true,
    showBadge: typeof source.showBadge === 'boolean' ? source.showBadge : true,
    mutedProjectIds,
    keepAwake: typeof source.keepAwake === 'boolean' ? source.keepAwake : true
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

/** Campo ausente ou com tipo errado mantém o valor atual: o patch vem do IPC e não é confiável. */
function mergePatch(base: NotificationPreferences, patch: unknown): NotificationPreferences {
  const source = patch && typeof patch === 'object' ? patch as Record<string, unknown> : {}
  return normalizeNotificationPreferences({
    enabled: typeof source.enabled === 'boolean' ? source.enabled : base.enabled,
    showBadge: typeof source.showBadge === 'boolean' ? source.showBadge : base.showBadge,
    mutedProjectIds: Array.isArray(source.mutedProjectIds) ? source.mutedProjectIds : base.mutedProjectIds,
    keepAwake: typeof source.keepAwake === 'boolean' ? source.keepAwake : base.keepAwake ?? true
  })
}

async function persistPatch(patch: unknown): Promise<NotificationPreferences> {
  const next = mergePatch(current, patch)
  if (filePath) {
    await mkdir(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    await writeFile(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  }
  // Só depois do disco: se a gravação falhar, a memória continua igual ao arquivo.
  current = next
  const snapshot = getNotificationPreferences()
  onChangeListener?.(snapshot)
  return snapshot
}

/** Uma gravação por vez, na ordem de chegada; cada patch parte do resultado do anterior. */
export function saveNotificationPreferences(patch: Partial<NotificationPreferences> | null | undefined): Promise<NotificationPreferences> {
  const result = saveQueue.then(() => persistPatch(patch))
  // O erro chega a quem chamou por `result`; a fila segue para a próxima gravação.
  saveQueue = result.catch(() => undefined)
  return result
}
