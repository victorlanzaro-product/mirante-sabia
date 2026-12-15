import { dialog } from 'electron'
import { writeFile } from 'node:fs/promises'
import { redact } from './redaction'
import { projectEvents } from '../core/projector'
import type { EventBus } from '../core/event-bus'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../shared/domain'

// Unica fonte de redacao de texto: `redact()` de redaction.ts. A auditoria acrescenta so uma etapa propria,
// por NOME DE CHAVE do objeto: qualquer string sob password/token/secret/apiKey vira [REDACTED], mesmo sem
// forma reconhecivel no texto (ex.: { apiKey: 'raw-secret' }). Isso nao existe em redact(), que ve so texto.
function sanitize(value: unknown, key = ''): unknown {
  if (/password|token|secret|api[_-]?key/i.test(key) && typeof value === 'string') return '[REDACTED]'
  if (typeof value === 'string') return redact(value)
  if (Array.isArray(value)) return value.map((item) => sanitize(item))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, sanitize(child, childKey)]))
  return value
}

export function buildAuditBundle(events: DomainEvent[], exportedAt = new Date().toISOString(), projectId = events[0]?.projectId ?? LEGACY_PROJECT_ID) {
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

export async function exportAuditBundle(bus: EventBus, projectId = LEGACY_PROJECT_ID): Promise<{ cancelled: boolean; path?: string; eventCount?: number }> {
  const events = await bus.list(projectId)
  const state = projectEvents(events)
  if (!state.projects[projectId]) throw new Error('Project does not exist.')
  const bundle = buildAuditBundle(events, undefined, projectId)
  const projectName = state.projects[projectId].name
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
