import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createAgent } from '../../src/main/command-service'
import { recordWorkspaceSelection } from '../../src/main/orchestration-service'
import { configurePolicy } from '../../src/main/policy-service'
import { prepareProject } from '../../src/main/prepare-project'
import { createProjectService } from '../../src/main/project-service'
import { buildPrepareInput, resolvePrepareDraft, defaultPrepareAutonomy } from '../../src/renderer/src/prepare-project-model'
import { autonomyModeForPolicy } from '../../src/shared/mirante-intent'
import { LEGACY_PROJECT_ID } from '../../src/shared/domain'
import type { PrepareProjectInput } from '../../src/shared/bridge'

const projectId = LEGACY_PROJECT_ID

const input: PrepareProjectInput = { provider: 'claude-code', model: 'claude-haiku-5-5', verificationCommand: 'npm test', autonomy: 'approval' }

async function projectWithFolder() {
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus)
  await recordWorkspaceSelection(bus, '/fixture/projeto-ficticio', projectId)
  return bus
}
const state = async (bus: EventBus) => projectEvents(await bus.list(projectId))

describe('prepareProject', () => {
  it('prepara projeto vazio', async () => {
    const bus = await projectWithFolder()
    const result = await prepareProject(bus, input)
    const current = await state(bus)
    const project = current.projects[projectId]
    expect(project.runtimeProfiles?.['claude-code']).toBe('claude-personal')
    expect(project.verificationCommand).toBe('npm test')
    const agents = Object.values(current.agents)
    const developers = agents.filter((agent) => agent.role === 'developer')
    const reviewers = agents.filter((agent) => agent.role === 'reviewer')
    expect(developers.map((agent) => agent.name)).toEqual(['Desenvolvedor'])
    expect(reviewers.map((agent) => agent.name)).toEqual(['Revisor de código'])
    const connections = Object.values(current.connections)
    expect(connections.some((c) => c.kind === 'reviews' && c.sourceId === developers[0].id && c.targetId === reviewers[0].id)).toBe(true)
    expect(connections.some((c) => c.kind === 'approves' && c.sourceId === reviewers[0].id && current.agents[c.targetId]?.role === 'human')).toBe(true)
    for (const agent of [current.agents.maestro, developers[0], reviewers[0]]) {
      expect(agent.runtime).toBe('claude-code')
      expect(agent.model).toBe('claude-haiku-5-5')
    }
    expect(autonomyModeForPolicy(current.policies[`policy:${projectId}`])).toBe('approval')
    expect(result.createdAgentIds).toHaveLength(2)
    expect(result.createdAgentIds.sort()).toEqual([developers[0].id, reviewers[0].id].sort())
  })

  it('prepara projeto vazio usando API Key direta (openai-compatible)', async () => {
    const bus = await projectWithFolder()
    const result = await prepareProject(bus, { ...input, provider: 'openai-compatible', model: 'gpt-4o-mini' })
    const current = await state(bus)
    expect(current.projects[projectId].runtimeProfiles?.['openai-compatible']).toBe('openai-api-key')
    expect(current.agents.maestro.runtime).toBe('openai-compatible')
    expect(result.createdAgentIds).toHaveLength(2)
  })

  it('recusa Cursor no preparo inicial antes de criar o Desenvolvedor que não pode escrever', async () => {
    const bus = await projectWithFolder()
    const before = (await bus.list(projectId)).length
    await expect(prepareProject(bus, { ...input, provider: 'cursor-agent' })).rejects.toThrow('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
    expect((await bus.list(projectId)).length).toBe(before)
    expect(Object.values((await state(bus)).agents).some((agent) => agent.role === 'developer')).toBe(false)
  })

  it('grava quando o Revisor entra, só se a pessoa escolheu', async () => {
    const bus = await projectWithFolder()
    await prepareProject(bus, input)
    expect((await state(bus)).projects[projectId].reviewPreference).toBeUndefined()
    await prepareProject(bus, { ...input, reviewPreference: 'as-needed' })
    expect((await state(bus)).projects[projectId].reviewPreference).toBe('as-needed')
    await expect(prepareProject(bus, { ...input, reviewPreference: 'nunca' as never })).rejects.toThrow('Escolha quando o Revisor confere as entregas.')
  })

  it('não duplica agentes', async () => {
    const sequential = await projectWithFolder()
    await prepareProject(sequential, input)
    const second = await prepareProject(sequential, input)
    expect(second.createdAgentIds).toEqual([])
    const concurrent = await projectWithFolder()
    await Promise.all([prepareProject(concurrent, input), prepareProject(concurrent, input)])
    for (const bus of [sequential, concurrent]) {
      const agents = Object.values((await state(bus)).agents)
      expect(agents.filter((agent) => agent.role === 'developer')).toHaveLength(1)
      expect(agents.filter((agent) => agent.role === 'reviewer')).toHaveLength(1)
    }
  })

  it('completa só o que falta', async () => {
    const bus = await projectWithFolder()
    const { agentId } = await createAgent(bus, { projectId, name: 'Dev da casa', role: 'developer', mission: 'Missão própria fictícia.', provider: 'codex-cli', model: 'modelo-antigo' })
    const result = await prepareProject(bus, input)
    const current = await state(bus)
    const agents = Object.values(current.agents)
    expect(agents.filter((agent) => agent.role === 'developer')).toHaveLength(1)
    expect(agents.filter((agent) => agent.role === 'reviewer')).toHaveLength(1)
    expect(result.createdAgentIds).toHaveLength(1)
    expect(result.createdAgentIds).not.toContain(agentId)
    const developer = current.agents[agentId]
    expect(developer).toMatchObject({ name: 'Dev da casa', mission: 'Missão própria fictícia.', runtime: 'codex-cli', model: 'modelo-antigo' })
  })

  it('valida antes de gravar', async () => {
    const bus = await projectWithFolder()
    const before = (await bus.list(projectId)).length
    await expect(prepareProject(bus, { ...input, verificationCommand: 'npm test && rm x' })).rejects.toThrow()
    await expect(prepareProject(bus, { ...input, model: 'modelo com espaço' })).rejects.toThrow()
    await expect(prepareProject(bus, { ...input, provider: 'outra' as never })).rejects.toThrow()
    await expect(prepareProject(bus, { ...input, autonomy: 'qualquer' as never })).rejects.toThrow()
    expect((await bus.list(projectId)).length).toBe(before)
  })

  it('exige pasta', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus)
    const before = (await bus.list(projectId)).length
    await expect(prepareProject(bus, input)).rejects.toThrow('Escolha a pasta do projeto antes de começar.')
    expect((await bus.list(projectId)).length).toBe(before)
  })
})

describe('prepareProject e a política de um projeto que já tinha uma', () => {
  const rulesOf = async (bus: EventBus) => (await state(bus)).policies[`policy:${projectId}`]?.rules
  it('modo autônomo mantém implementação liberada e integração pedindo confirmação', async () => {
    const bus = await projectWithFolder()
    await configurePolicy(bus, { implementation: 'allow', integration: 'ask' }, undefined, projectId)
    await prepareProject(bus, { ...input, autonomy: 'autonomous' })
    const rules = await rulesOf(bus)
    expect(rules?.implementation).toBe('allow')
    expect(rules?.integration).toBe('ask')
  })
  it('implementação bloqueada não vira pedir confirmação quando o modo não mudou', async () => {
    const bus = await projectWithFolder()
    await configurePolicy(bus, { implementation: 'deny', integration: 'deny' }, undefined, projectId)
    await prepareProject(bus, { ...input, autonomy: 'approval' })
    const rules = await rulesOf(bus)
    expect(rules?.implementation).toBe('deny')
    expect(rules?.integration).toBe('deny')
  })
  it('projeto sem política recebe a política do modo escolhido', async () => {
    const bus = await projectWithFolder()
    await prepareProject(bus, { ...input, autonomy: 'autonomous' })
    expect(await rulesOf(bus)).toMatchObject({ implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow' })
  })
  it('trocar de modo grava as quatro regras', async () => {
    const bus = await projectWithFolder()
    await configurePolicy(bus, { implementation: 'ask', integration: 'deny' }, undefined, projectId)
    await prepareProject(bus, { ...input, autonomy: 'autonomous' })
    expect(await rulesOf(bus)).toMatchObject({ implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow' })
  })
})

describe('o modo padrão do cartão vem da política persistida do projeto', () => {
  const rulesOf = async (bus: EventBus) => (await state(bus)).policies[`policy:${projectId}`]?.rules
  /** O que o cartão mostra e envia quando a pessoa não mexeu no modo. */
  const submitUntouched = async (bus: EventBus, edits?: Parameters<typeof resolvePrepareDraft>[0]) => {
    const current = await state(bus)
    const draft = resolvePrepareDraft(edits, { detections: null, savedCommand: 'npm test', autonomy: defaultPrepareAutonomy(current.policies[`policy:${projectId}`]) })
    const sent = buildPrepareInput({ ...draft, provider: 'claude-code' }, projectId)!
    await prepareProject(bus, sent)
    return sent
  }
  it('política mista sem mudança de modo fica intacta', async () => {
    const bus = await projectWithFolder()
    await configurePolicy(bus, { implementation: 'allow', integration: 'deny' }, undefined, projectId)
    const sent = await submitUntouched(bus)
    expect(sent.autonomy).toBe('autonomous')
    expect(await rulesOf(bus)).toMatchObject({ implementation: 'allow', integration: 'deny' })
  })
  it('regra deny continua deny', async () => {
    const bus = await projectWithFolder()
    await configurePolicy(bus, { implementation: 'deny', batch_dispatch: 'deny' }, undefined, projectId)
    const sent = await submitUntouched(bus)
    expect(sent.autonomy).toBe('approval')
    expect(await rulesOf(bus)).toMatchObject({ implementation: 'deny', batch_dispatch: 'deny' })
  })
  it('sem política o padrão é pedir aprovação; projeto novo não herda o modo de outro', async () => {
    expect(defaultPrepareAutonomy(undefined)).toBe('approval')
    const autonomous = await projectWithFolder()
    await configurePolicy(autonomous, { implementation: 'allow' }, undefined, projectId)
    expect(defaultPrepareAutonomy((await state(autonomous)).policies[`policy:${projectId}`])).toBe('autonomous')
    const fresh = await projectWithFolder()
    expect(defaultPrepareAutonomy((await state(fresh)).policies[`policy:${projectId}`])).toBe('approval')
  })
  it('mudança explícita do modo ainda grava as quatro regras', async () => {
    const bus = await projectWithFolder()
    await configurePolicy(bus, { implementation: 'allow', integration: 'deny' }, undefined, projectId)
    await submitUntouched(bus, { autonomy: 'approval' })
    expect(await rulesOf(bus)).toMatchObject({ implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' })
  })
})

describe('primeira abertura', () => {
  it('bootstrapProject é idempotente e o projeto ativo passa a existir', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus)
    await bootstrapProject(bus)
    const service = createProjectService({ bus, pickFolder: async () => null })
    await expect(service.list()).resolves.toBeDefined()
    expect((await bus.list(projectId)).filter((event) => event.type === 'project.created')).toHaveLength(1)
  })
})
