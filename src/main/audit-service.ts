import { dialog } from 'electron'
import { writeFile } from 'node:fs/promises'
import { projectEvents } from '../core/projector'
import type { EventBus } from '../core/event-bus'
import type { DomainEvent } from '../shared/domain'

const projectId = 'project-calculator'

function sanitizeString(value: string): string {
  return value
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/\b(password|token|secret|api[_-]?key)=([^\s&]+)/gi, '$1=[REDACTED]')
}

function sanitize(value: unknown, key = ''): unknown {
  if (/password|token|secret|api[_-]?key/i.test(key) && typeof value === 'string') return '[REDACTED]'
  if (typeof value === 'string') return sanitizeString(value)
  if (Array.isArray(value)) return value.map((item) => sanitize(item))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, sanitize(child, childKey)]))
  return value
}

export function buildAuditBundle(events: DomainEvent[], exportedAt = new Date().toISOString()) {
  const safeEvents = sanitize(events) as DomainEvent[]
  return {
    schemaVersion: 1,
    product: 'Mirante Sabiá',
    projectId,
    exportedAt,
    eventCount: safeEvents.length,
    snapshot: sanitize(projectEvents(safeEvents)),
    events: safeEvents
  }
}

export async function exportAuditBundle(bus: EventBus): Promise<{ cancelled: boolean; path?: string; eventCount?: number }> {
  const events = await bus.list(projectId)
  const bundle = buildAuditBundle(events)
  const projectName = projectEvents(events).projects[projectId]?.name ?? 'mirante-sabia'
  const safeName = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mirante-sabia'
  const result = await dialog.showSaveDialog({
    title: 'Exportar auditoria do projeto',
    defaultPath: `${safeName}-audit.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  })
  if (result.canceled || !result.filePath) return { cancelled: true }
  await writeFile(result.filePath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8')
  return { cancelled: false, path: result.filePath, eventCount: events.length }
}
