import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, configureAgent, createAgent } from '../../src/main/command-service'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { officeRoster } from '../../src/renderer/src/office-roster'
import { LEGACY_PROJECT_ID } from '../../src/shared/domain'

const fresh = async () => {
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus)
  return bus
}
const state = async (bus: EventBus) => projectEvents(await bus.list(LEGACY_PROJECT_ID))
const routes = async (bus: EventBus) => Object.values((await state(bus)).connections).filter((item) => item.kind === 'reviews').map((item) => `${item.sourceId}->${item.targetId}`).sort()

describe('criação de agentes pela pessoa (onboarding)', () => {
  it('o projeto nasce só com o Mirante e Você', async () => {
    const bus = await fresh()
    expect(Object.keys((await state(bus)).agents).sort()).toEqual(['human', 'maestro'])
  })

  it('guarda o bicho e a mesa escolhidos', async () => {
    const bus = await fresh()
    const { agentId } = await createAgent(bus, { name: 'Testes', role: 'developer', mission: 'Escrever testes.', animal: 'tatu-bola', seat: 3 })
    expect((await state(bus)).agents[agentId]).toMatchObject({ animal: 'tatu-bola', seat: 3 })
  })

  it('recusa bicho ou mesa inválidos antes de gravar', async () => {
    const bus = await fresh()
    const before = (await bus.list(LEGACY_PROJECT_ID)).length
    await expect(createAgent(bus, { name: 'X', role: 'developer', mission: 'm', animal: 'leao' })).rejects.toThrow('Bicho desconhecido')
    await expect(createAgent(bus, { name: 'X', role: 'developer', mission: 'm', seat: -1 })).rejects.toThrow('Mesa inválida')
    await expect(createAgent(bus, { name: 'X', role: 'developer', mission: 'm', seat: 1.5 })).rejects.toThrow('Mesa inválida')
    expect((await bus.list(LEGACY_PROJECT_ID)).length).toBe(before)
  })

  it('deixa trocar o bicho depois', async () => {
    const bus = await fresh()
    const { agentId } = await createAgent(bus, { name: 'Dev', role: 'developer', mission: 'm', animal: 'capivara' })
    await configureAgent(bus, { agentId, animal: 'jabuti' })
    expect((await state(bus)).agents[agentId].animal).toBe('jabuti')
    await expect(configureAgent(bus, { agentId, animal: 'leao' })).rejects.toThrow('Bicho desconhecido')
  })

  it('liga a revisão sozinho: o revisor recebe quem não tem rota e o agente novo vai para o revisor', async () => {
    const bus = await fresh()
    const { agentId: dev1 } = await createAgent(bus, { name: 'Desenvolvedor', role: 'developer', mission: 'm', autoReviewRoute: true })
    expect(await routes(bus)).toEqual([])
    const { agentId: reviewer } = await createAgent(bus, { name: 'Revisor de código', role: 'reviewer', mission: 'm', autoReviewRoute: true })
    expect(await routes(bus)).toEqual([`${dev1}->${reviewer}`])
    const { agentId: dev2 } = await createAgent(bus, { name: 'Interface', role: 'developer', mission: 'm', autoReviewRoute: true })
    expect(await routes(bus)).toEqual([`${dev1}->${reviewer}`, `${dev2}->${reviewer}`].sort())
    const approvals = Object.values((await state(bus)).connections).filter((item) => item.kind === 'approves')
    expect(approvals.map((item) => `${item.sourceId}->${item.targetId}`)).toEqual([`${reviewer}->human`])
  })

  it('sem o pedido, não cria rota nenhuma (Configurações continua manual)', async () => {
    const bus = await fresh()
    await createAgent(bus, { name: 'Dev', role: 'developer', mission: 'm' })
    await createAgent(bus, { name: 'Rev', role: 'reviewer', mission: 'm' })
    expect(await routes(bus)).toEqual([])
  })

  it('no Escritório, o agente senta na mesa livre escolhida e mostra o bicho escolhido', async () => {
    const bus = await fresh()
    const { agentId: first } = await createAgent(bus, { name: 'Primeiro', role: 'developer', mission: 'm' })
    const { agentId: chosen } = await createAgent(bus, { name: 'Na mesa 5', role: 'developer', mission: 'm', seat: 5, animal: 'coruja' })
    const { agentId: clash } = await createAgent(bus, { name: 'Quer a 5 também', role: 'developer', mission: 'm', seat: 5 })
    const events = await bus.list(LEGACY_PROJECT_ID)
    const roster = officeRoster(events)
    expect(roster.agents.map((entry) => [entry.agentId, entry.seat])).toEqual([[first, 0], [chosen, 5], [clash, 6]])
    expect(roster.seatCount).toBe(7)
    const cast = castFor(events, Object.values((await state(bus)).agents))
    expect(cast.find((member) => member.agentId === chosen)?.animal).toBe('coruja')
    expect(cast.find((member) => member.agentId === first)?.animal).toBe('capivara')
  })
})
