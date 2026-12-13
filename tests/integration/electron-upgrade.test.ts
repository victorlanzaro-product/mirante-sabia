import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import type { MiranteBridge } from '../../src/shared/bridge'

const electronHarness = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  exposed: {} as Record<string, unknown>,
  listeners: new Map<string, Set<(...args: any[]) => void>>()
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{
      webContents: {
        send: (channel: string, ...args: unknown[]) => {
          electronHarness.listeners.get(channel)?.forEach((listener) => listener({}, ...args))
        }
      }
    }]
  },
  ipcMain: {
    handle: (channel: string, listener: (...args: any[]) => any) => electronHarness.handlers.set(channel, listener)
  },
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => {
      const handler = electronHarness.handlers.get(channel)
      if (!handler) throw new Error(`No IPC handler registered for ${channel}`)
      return handler({ sender: {} }, ...args)
    },
    on: (channel: string, listener: (...args: any[]) => void) => {
      const listeners = electronHarness.listeners.get(channel) ?? new Set()
      listeners.add(listener)
      electronHarness.listeners.set(channel, listeners)
    },
    removeListener: (channel: string, listener: (...args: any[]) => void) => {
      electronHarness.listeners.get(channel)?.delete(listener)
    }
  },
  contextBridge: {
    exposeInMainWorld: (name: string, bridge: unknown) => { electronHarness.exposed[name] = bridge }
  }
}))

const directories: string[] = []

afterEach(() => {
  electronHarness.handlers.clear()
  electronHarness.listeners.clear()
  electronHarness.exposed = {}
  while (directories.length) rmSync(directories.pop()!, { force: true, recursive: true })
})

describe('Electron main, IPC and preload integration', () => {
  it('loads sql.js and answers preload list and subscription calls through IPC', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-electron-'))
    directories.push(directory)

    const { registerEventService } = await import('../../src/main/event-service')
    const bus = await registerEventService(directory)
    await import('../../src/preload/index')

    const databaseFile = join(directory, 'mirante-sabia.db')
    expect(existsSync(databaseFile)).toBe(true)

    const bridge = electronHarness.exposed.mirante as MiranteBridge
    const received: DomainEvent[] = []
    const unsubscribe = bridge.events.subscribe((event) => received.push(event))
    const event: DomainEvent = {
      id: 'electron-upgrade-smoke',
      type: 'message.sent',
      projectId: 'project-calculator',
      actorId: 'operator',
      correlationId: 'electron-upgrade-smoke',
      occurredAt: '2026-12-12T00:00:00.000Z',
      payload: { body: 'Electron upgrade smoke' }
    }

    await expect(bridge.events.list(event.projectId)).resolves.toEqual([])
    await expect(bus.publish(event)).resolves.toBe(true)
    await expect(bridge.events.list(event.projectId)).resolves.toEqual([event])
    expect(received).toEqual([event])
    // Evento de outro projeto fica no log, mas não vai ao renderer, que mostra só o projeto ativo (GP-a-UI).
    const other: DomainEvent = { ...event, id: 'electron-upgrade-other', projectId: 'project-b' }
    await expect(bus.publish(other)).resolves.toBe(true)
    await expect(bridge.events.list()).resolves.toEqual([event])
    await expect(bridge.events.list('project-b')).rejects.toThrow('project rejected')
    expect(received).toEqual([event])
    unsubscribe()
  })
})
