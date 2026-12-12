import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

import { ipcMain } from 'electron'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { registerCommandService, type CreateProjectInput } from '../../src/main/command-service'

async function createThroughMain(bus: EventBus, input: CreateProjectInput) {
  vi.mocked(ipcMain.handle).mockClear()
  registerCommandService(bus)
  const handler = vi.mocked(ipcMain.handle).mock.calls.find(([channel]) => channel === 'mirante:commands:create-project')?.[1]
  if (!handler) throw new Error('create-project IPC handler was not registered')
  return (handler as (event: never, input: CreateProjectInput) => Promise<{ projectId: string }>)(undefined as never, input)
}

describe('Main create project command', () => {
  it('creates projects for existing absolute folders and gives equal names distinct ids', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mirante-project-'))
    try {
      const second = join(root, 'second')
      await mkdir(second)
      const bus = new EventBus(new MemoryEventRepository())
      const [first, other] = await Promise.all([
        createThroughMain(bus, { name: 'Mesmo nome', workspacePath: root }),
        createThroughMain(bus, { name: 'Mesmo nome', workspacePath: second })
      ])

      expect(first.projectId).not.toBe(other.projectId)
      expect(projectEvents(await bus.list(first.projectId)).projects[first.projectId]).toMatchObject({ name: 'Mesmo nome', workspacePath: await realpath(root) })
      expect(projectEvents(await bus.list(other.projectId)).projects[other.projectId]).toMatchObject({ name: 'Mesmo nome', workspacePath: await realpath(second) })
      expect((await bus.list(first.projectId)).map((event) => event.type)).toEqual(['project.created'])
      expect((await bus.list(other.projectId)).map((event) => event.type)).toEqual(['project.created'])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects relative, parent-traversal, missing, and non-directory paths before emitting', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mirante-project-'))
    const bus = new EventBus(new MemoryEventRepository())
    const emitted: unknown[] = []
    bus.subscribe((event) => emitted.push(event))
    try {
      const create = (workspacePath: string) => createThroughMain(bus, { name: 'Invalid', workspacePath })
      const file = join(root, 'not-a-folder')
      await writeFile(file, 'fixture')
      await expect(create('../relative')).rejects.toThrow('absolute path')
      await expect(create(`${root}/../${basename(root)}`)).rejects.toThrow('.. segments')
      await expect(create(join(root, 'missing'))).rejects.toThrow('existing directory')
      await expect(create(file)).rejects.toThrow('existing directory')
      expect(emitted).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
