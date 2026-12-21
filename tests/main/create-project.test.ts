import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

import { ipcMain } from 'electron'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { createAgent, createProject, createTask, registerCommandService, type CreateProjectInput } from '../../src/main/command-service'

// GP-a-UI: o renderer não cria projeto por caminho cru; createProject só é chamado pelo ProjectService no Main.
const createThroughMain = (bus: EventBus, input: CreateProjectInput) => createProject(bus, input)

describe('Main create project command', () => {
  it('does not expose create-project over IPC (no raw path from the renderer)', () => {
    vi.mocked(ipcMain.handle).mockClear()
    registerCommandService(new EventBus(new MemoryEventRepository()))
    expect(vi.mocked(ipcMain.handle).mock.calls.map(([channel]) => channel)).not.toContain('mirante:commands:create-project')
  })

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
      expect((await bus.list(first.projectId))[0].type).toBe('project.created')
      expect((await bus.list(other.projectId))[0].type).toBe('project.created')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('gives a freshly opened folder only the Mirante and the person; work starts after the person creates an agent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mirante-project-'))
    try {
      const bus = new EventBus(new MemoryEventRepository())
      const { projectId } = await createThroughMain(bus, { name: 'Pasta nova', workspacePath: root })
      const state = projectEvents(await bus.list(projectId))
      expect(Object.values(state.agents).map((agent) => `${agent.role}:${agent.runtime}`).sort()).toEqual(['human:human', 'maestro:codex-cli'])
      expect(Object.values(state.agents).every((agent) => agent.projectId === projectId)).toBe(true)
      expect(Object.values(state.connections)).toEqual([])
      expect(Object.keys(state.tasks)).toEqual([])
      await expect(createTask(bus, { projectId, title: 'Primeira tarefa', objective: 'Fazer algo verificável', acceptanceCriteria: ['Passa'] })).rejects.toThrow('Executable specialist agent does not exist.')
      const { agentId } = await createAgent(bus, { projectId, name: 'Desenvolvedor', role: 'developer', mission: 'Implementar com testes.', animal: 'onca-pintada', autoReviewRoute: true })
      const { taskId } = await createTask(bus, { projectId, title: 'Primeira tarefa', objective: 'Fazer algo verificável', acceptanceCriteria: ['Passa'] })
      expect(projectEvents(await bus.list(projectId)).tasks[taskId]).toMatchObject({ assigneeId: agentId, status: 'queued' })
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
