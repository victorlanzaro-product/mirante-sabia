import { BrowserWindow, ipcMain } from 'electron'
import { access, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { EventBus } from '../core/event-bus'
import { SqliteEventRepository } from '../infrastructure/sqlite/event-repository'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../shared/domain'
import type { EventBus as Bus } from '../core/event-bus'
import { getActiveProjectId, ipcProjectId } from './active-project'
import type { IpcHandleTarget } from './ipc-hub'

const DATABASE_FILE = 'mirante-sabia.db'
const LEGACY_DATABASE_FILE = 'maestri-pixel.db'

// O produto se chamava Maestri Pixel; instalacoes anteriores mantem o event log
// no arquivo antigo. Renomeamos uma unica vez para preservar historico e replay.
async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function migrateLegacyDatabase(userDataPath: string): Promise<void> {
  const current = join(userDataPath, DATABASE_FILE)
  const legacy = join(userDataPath, LEGACY_DATABASE_FILE)
  // Migra apenas quando ha banco legado e nenhum banco atual: rename substitui o
  // destino silenciosamente, e sobrescrever o event log vigente seria perda de dados.
  if (!(await exists(legacy)) || (await exists(current))) return
  await rename(legacy, current)
}

export async function openEventBus(userDataPath: string) {
  await migrateLegacyDatabase(userDataPath)
  const repository = await SqliteEventRepository.open(join(userDataPath, DATABASE_FILE))
  return { repository, bus: new EventBus(repository) }
}

export async function registerEventService(
  userDataPath: string,
  options?: { ipc?: IpcHandleTarget; broadcast?: (event: DomainEvent) => void }
) {
  // Loaded only in the backend/main process: renderer code never reaches SQLite.
  const { repository, bus } = await openEventBus(userDataPath)
  const ipc = options?.ipc ?? ipcMain

  forwardProjectEvents(bus, getActiveProjectId, (event) => {
    BrowserWindow.getAllWindows().forEach((window) => window.webContents.send('mirante:event', event))
    options?.broadcast?.(event)
  })
  ipc.handle('mirante:events:list', async (_event, projectId?: unknown) => repository.list(ipcProjectId(projectId)))
  return bus
}

/** O renderer projeta só o projeto ativo: eventos de outro projeto não saem do Main. */
export function forwardProjectEvents(bus: Pick<Bus, 'subscribe'>, visibleProjectId: string | (() => string), send: (event: DomainEvent) => void) {
  const visible = typeof visibleProjectId === 'function' ? visibleProjectId : () => visibleProjectId
  return bus.subscribe((event) => { if ((event.projectId ?? LEGACY_PROJECT_ID) === visible()) send(event) })
}
