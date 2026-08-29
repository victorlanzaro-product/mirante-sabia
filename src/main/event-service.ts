import { BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { EventBus } from '../core/event-bus'
import { SqliteEventRepository } from '../infrastructure/sqlite/event-repository'
import type { DomainEvent } from '../shared/domain'

export async function registerEventService(userDataPath: string) {
  // Loaded only in Electron's main process: renderer code never reaches SQLite.
  const repository = await SqliteEventRepository.open(join(userDataPath, 'maestri-pixel.db'))
  const bus = new EventBus(repository)

  bus.subscribe((event) => BrowserWindow.getAllWindows().forEach((window) => window.webContents.send('maestri:event', event)))
  ipcMain.handle('maestri:events:list', (_event, projectId: string) => repository.list(projectId))
  return bus
}
