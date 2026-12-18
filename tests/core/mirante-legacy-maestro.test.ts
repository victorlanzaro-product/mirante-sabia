import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { SqliteEventRepository } from '../../src/infrastructure/sqlite/event-repository'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { officeRoster } from '../../src/renderer/src/office-roster'
import { MIRANTE_AGENT_ID, MIRANTE_NAME, MIRANTE_ROLE, type DomainEvent } from '../../src/shared/domain'

/**
 * Fixture fictícia de um Event Log gravado antes da troca de nome Maestro → Mirante:
 * o orquestrador tem papel 'maestro', id 'maestro' e nome 'Maestro'.
 */
const projectId = 'projeto-ficticio-legado'
const at = (minute: number) => `2026-08-01T12:${String(minute).padStart(2, '0')}:00.000Z`
const legacy = (id: string, minute: number, type: DomainEvent['type'], actorId: string, payload: Record<string, unknown>): DomainEvent => ({
  id, type, projectId, actorId, correlationId: `legado:${id}`, occurredAt: at(minute), payload
})
const legacyLog: DomainEvent[] = [
  legacy('e1', 0, 'project.created', 'human', { project: { id: projectId, name: 'Projeto fictício', goal: 'Teste', status: 'active', createdAt: at(0) } }),
  legacy('e2', 1, 'agent.created', 'maestro', { agent: { id: 'maestro', projectId, name: 'Maestro', role: 'maestro', runtime: 'codex-cli', status: 'idle' } }),
  legacy('e3', 2, 'agent.created', 'maestro', { agent: { id: 'dev', projectId, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle' } }),
  legacy('e4', 3, 'message.sent', 'maestro', { from: 'maestro', to: 'human', body: 'Plano pronto.', act: 'inform', taskId: '', threadId: 'maestro' })
]

const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { force: true, recursive: true }) })

describe('log antigo com o papel "maestro"', () => {
  it('o valor persistido do papel e do id continua sendo "maestro"', () => {
    expect(MIRANTE_ROLE).toBe('maestro')
    expect(MIRANTE_AGENT_ID).toBe('maestro')
  })

  it('reabre do SQLite e classifica o "maestro" como o Mirante, com o nome novo', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-legado-'))
    dirs.push(directory)
    const file = join(directory, 'events.db')
    const writer = await SqliteEventRepository.open(file)
    for (const event of legacyLog) await writer.append(event)

    const events = await (await SqliteEventRepository.open(file)).list(projectId)
    expect(events).toEqual(legacyLog)

    const state = projectEvents(events)
    expect(state.agents.maestro).toMatchObject({ id: 'maestro', role: MIRANTE_ROLE, name: MIRANTE_NAME })
    expect(state.agents.dev).toMatchObject({ role: 'developer', name: 'Dev' })

    const roster = officeRoster(events, { projectId })
    expect(roster.miranteId).toBe('maestro')
    expect(roster.agents.map((entry) => entry.agentId)).toEqual(['dev'])

    const cast = castFor(events, Object.values(state.agents), projectId)
    expect(cast.find((member) => member.mirante)?.agentId).toBe('maestro')
    expect(cast.filter((member) => member.mirante)).toHaveLength(1)
  })

  it('só troca o nome legado exato: nome personalizado do orquestrador é mantido', () => {
    const renamed = legacy('e2', 1, 'agent.created', 'maestro', { agent: { id: 'maestro', projectId, name: 'Regente', role: 'maestro', runtime: 'codex-cli' } })
    expect(projectEvents([legacyLog[0], renamed]).agents.maestro.name).toBe('Regente')
  })
})
