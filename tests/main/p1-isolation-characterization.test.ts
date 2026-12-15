// P1 · Caracterização: o renderer só vê o projeto ativo. Complementa project-isolation e GP-a
// (project-service.test.ts), cobrindo o canal real `mirante:events:list` e o envio às janelas.
// Fixtures fictícias: projetos "Cerrado" e "Outro", agentes "Lia" e "Caio".
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  sent: [] as Array<{ channel: string; event: { id: string; projectId: string } }>
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: (...args: unknown[]) => unknown) => { electron.handlers.set(channel, listener) } },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send: (channel: string, event: { id: string; projectId: string }) => electron.sent.push({ channel, event }) } }] }
}))

import { registerEventService } from '../../src/main/event-service'
import { activateProject, resetActiveProjectForTests } from '../../src/main/active-project'
import { createAgent, createTask } from '../../src/main/command-service'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../src/shared/domain'
import type { EventBus } from '../../src/core/event-bus'

const CERRADO = 'projeto-cerrado-ficticio'
const OUTRO = 'projeto-outro-ficticio'
const created = (id: string): DomainEvent => ({ id: `created:${id}`, type: 'project.created', projectId: id, actorId: 'human', correlationId: id, occurredAt: '2026-12-14T09:00:00.000Z', payload: { project: { id, name: id, goal: 'Fixture', status: 'active', createdAt: '2026-12-14T09:00:00.000Z' } } })

let dir: string
let bus: EventBus
const list = (...args: unknown[]) => electron.handlers.get('mirante:events:list')!({}, ...args) as Promise<DomainEvent[]>

beforeEach(async () => {
  resetActiveProjectForTests()
  electron.handlers.clear(); electron.sent = []
  dir = mkdtempSync(join(tmpdir(), 'mirante-p1-isolamento-'))
  bus = await registerEventService(dir)
  for (const id of [CERRADO, OUTRO]) await bus.publish(created(id))
  await createAgent(bus, { projectId: CERRADO, name: 'Lia', role: 'developer', mission: 'Fictícia' })
  await createAgent(bus, { projectId: OUTRO, name: 'Caio', role: 'developer', mission: 'Fictício' })
  electron.sent = []
})
afterEach(() => { resetActiveProjectForTests(); rmSync(dir, { recursive: true, force: true }) })

describe('P1 · isolamento: canal de eventos do renderer', () => {
  it('events.list sem id devolve só o projeto ativo; trocar o ativo troca a lista inteira', async () => {
    await activateProject(CERRADO)
    const cerrado = await list()
    expect(cerrado.length).toBeGreaterThan(0)
    expect(cerrado.every((event) => event.projectId === CERRADO)).toBe(true)
    expect(JSON.stringify(cerrado)).not.toContain('Caio')

    await activateProject(OUTRO)
    const outro = await list(undefined)
    expect(outro.every((event) => event.projectId === OUTRO)).toBe(true)
    expect(JSON.stringify(outro)).not.toContain('Lia')
  })

  it('events.list com id de outro projeto (ou do legado) é recusado; o id do próprio ativo é aceito', async () => {
    await activateProject(CERRADO)
    await expect(list(OUTRO)).rejects.toThrow('project rejected')
    await expect(list(LEGACY_PROJECT_ID)).rejects.toThrow('project rejected')
    await expect(list(CERRADO)).resolves.toHaveLength((await bus.list(CERRADO)).length)
  })

  it('stream às janelas: só eventos do ativo no momento da publicação; agentes e tarefas do outro não vazam', async () => {
    await activateProject(CERRADO)
    await createTask(bus, { projectId: OUTRO, title: 'Tarefa de Caio', objective: 'x', acceptanceCriteria: ['x'] })
    await createTask(bus, { projectId: CERRADO, title: 'Tarefa de Lia', objective: 'x', acceptanceCriteria: ['x'] })
    expect(electron.sent.every((item) => item.channel === 'mirante:event' && item.event.projectId === CERRADO)).toBe(true)
    expect(JSON.stringify(electron.sent)).toContain('Tarefa de Lia')
    expect(JSON.stringify(electron.sent)).not.toContain('Tarefa de Caio')

    electron.sent = []
    await activateProject(OUTRO)
    await createTask(bus, { projectId: CERRADO, title: 'Depois da troca, Lia', objective: 'x', acceptanceCriteria: ['x'] })
    expect(electron.sent).toEqual([])
  })
})
