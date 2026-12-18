import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, configureProject, createAgent, createConnection, createTask, decideHumanApproval, decidePlanProposal, selectCodexPersonalProfile, sendOperatorMessage, shareTaskContext } from '../../src/main/command-service'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { buildTaskPrompt } from '../../src/renderer/src/actions'

const enabled = process.env.RUN_LIVE_CODEX === '1'
const projectId = 'project-calculator'
const workspaces: string[] = []

afterAll(() => {
  for (const workspace of workspaces) rmSync(workspace, { recursive: true, force: true })
})

async function waitForGate(bus: EventBus, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  let lastState = projectEvents(await bus.list(projectId))
  while (Date.now() < deadline) {
    const state = projectEvents(await bus.list(projectId))
    lastState = state
    const pending = Object.values(state.approvals).find((approval) => approval.status === 'pending')
    if (pending) return { state, pending }
    const rejectedReview = [...state.events].reverse().find((event) => event.type === 'review.completed' && event.payload.approved === false)
    if (rejectedReview) throw new Error(`Live review rejected: ${String(rejectedReview.payload.notes ?? 'no notes')}`)
    const failed = Object.values(state.executions).find((execution) => execution.status === 'failed')
    if (failed) throw new Error(`Live execution failed: ${failed.error ?? failed.id}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  const executions = Object.values(lastState.executions).map(({ id, kind, status, error }) => ({ id, kind, status, error }))
  const messages = Object.values(lastState.messages).slice(-8).map(({ from, body }) => ({ from, body: body.slice(0, 300) }))
  throw new Error(`Timed out waiting for the human approval gate. ${JSON.stringify({ executions, messages })}`)
}

async function waitForConsultations(bus: EventBus, expected: number, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = projectEvents(await bus.list(projectId))
    const consultations = Object.values(state.executions).filter((execution) => execution.kind === 'consultation')
    const failed = consultations.find((execution) => execution.status === 'failed')
    if (failed) throw new Error(`Live consultation failed: ${failed.error ?? failed.id}`)
    if (consultations.length === expected && consultations.every((execution) => execution.status === 'succeeded')) return state
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Timed out waiting for live squad consultations.')
}

async function waitForPlan(bus: EventBus, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = projectEvents(await bus.list(projectId))
    const plan = Object.values(state.plans).find((item) => item.status === 'proposed')
    if (plan) return { state, plan }
    const planning = Object.values(state.executions).find((execution) => execution.kind === 'planning')
    if (planning?.status === 'failed') throw new Error(`Live Mirante failed: ${planning.error ?? planning.id}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Timed out waiting for the live Mirante proposal.')
}

describe.skipIf(!enabled)('live Codex operational slice', () => {
  it('has a real Mirante propose a squad and DAG before human application', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'mirante-sabia-mirante-live-'))
    workspaces.push(workspace)
    writeFileSync(join(workspace, 'README.md'), '# Empty product workspace\n')
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await configureProject(bus, { name: 'Portal mínimo', goal: 'Planejar uma página estática acessível' })
    await recordWorkspaceSelection(bus, workspace)
    await selectCodexPersonalProfile(bus)
    const service = registerOrchestrationService(bus, workspace)
    try {
      await service.proposePlan('Proponha exatamente uma tarefa pequena, um developer e um reviewer para criar uma página HTML acessível.')
      const { state, plan } = await waitForPlan(bus)
      expect(plan.specialists).toHaveLength(2)
      expect(plan.tasks).toHaveLength(1)
      expect(Object.values(state.tasks)).toHaveLength(0)
      expect(Object.values(state.agents)).toHaveLength(4)
      await decidePlanProposal(bus, { planId: plan.id, approved: true })
      const applied = projectEvents(await bus.list(projectId))
      expect(applied.plans[plan.id].status).toBe('applied')
      expect(Object.values(applied.tasks)).toHaveLength(1)
      expect(Object.values(applied.agents).filter((agent) => agent.id.startsWith('plan-agent:'))).toHaveLength(2)
    } finally {
      await service.shutdown()
    }
  }, 120_000)

  it('runs parallel read-only consultants and consolidates their context for the responsible developer', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'mirante-sabia-consult-live-'))
    workspaces.push(workspace)
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, workspace)
    await selectCodexPersonalProfile(bus)
    const developer = await createAgent(bus, { name: 'Integrator', role: 'developer', mission: 'Consolidar recomendações do squad.' })
    const architecture = await createAgent(bus, { name: 'Architecture', role: 'reviewer', mission: 'Identificar riscos arquiteturais.' })
    const quality = await createAgent(bus, { name: 'Quality', role: 'reviewer', mission: 'Identificar riscos de qualidade.' })
    const { taskId } = await createTask(bus, { title: 'Planejar entrega', objective: 'Avaliar um workspace vazio', acceptanceCriteria: ['Apontar um próximo passo'], assigneeId: developer.agentId })
    await shareTaskContext(bus, { taskId, content: 'O workspace está vazio; não invente arquivos existentes.', audienceIds: [architecture.agentId, quality.agentId] })
    const service = registerOrchestrationService(bus, workspace)
    try {
      await service.consult(taskId, [architecture.agentId, quality.agentId])
      const state = await waitForConsultations(bus, 2)
      const summaries = Object.values(state.contexts).filter((context) => context.kind === 'consultation_summary')
      expect(summaries).toHaveLength(2)
      expect(summaries.every((context) => context.audienceIds.includes(developer.agentId))).toBe(true)
      expect(Object.values(state.messages).filter((message) => message.to === developer.agentId && message.act === 'done')).toHaveLength(2)
      expect(state.tasks[taskId].status).toBe('queued')
    } finally {
      await service.shutdown()
    }
  }, 120_000)

  it('runs Dev -> read-only Reviewer -> human gate with persisted context', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'mirante-sabia-live-'))
    workspaces.push(workspace)
    execFileSync('git', ['-C', workspace, 'init'])
    writeFileSync(join(workspace, 'README.md'), 'Live E2E workspace\n')
    execFileSync('git', ['-C', workspace, 'add', 'README.md'])
    execFileSync('git', ['-C', workspace, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base'])
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await configureProject(bus, { name: 'Live E2E', goal: 'Provar a cadeia operacional real' })
    await recordWorkspaceSelection(bus, workspace)
    await selectCodexPersonalProfile(bus)
    const developer = await createAgent(bus, { name: 'Delivery Dev', role: 'developer', mission: 'Produza a menor entrega verificável dentro do workspace.' })
    const reviewer = await createAgent(bus, { name: 'Independent Reviewer', role: 'reviewer', mission: 'Revise evidências sem modificar arquivos.' })
    await createConnection(bus, { sourceId: developer.agentId, targetId: reviewer.agentId, kind: 'reviews' })
    const { taskId } = await createTask(bus, {
      title: 'Criar marcador de entrega',
      objective: 'Criar DELIVERABLE.md contendo o marcador Mirante integrated E2E OK.',
      acceptanceCriteria: ['DELIVERABLE.md existe', 'O arquivo contém o marcador Mirante integrated E2E OK'],
      assigneeId: developer.agentId
    })
    await shareTaskContext(bus, {
      taskId, content: 'Não altere arquivos fora do workspace selecionado.', audienceIds: [developer.agentId, reviewer.agentId]
    })
    await sendOperatorMessage(bus, { taskId, to: developer.agentId, act: 'request', body: 'Mantenha a entrega mínima e verificável.' })
    const service = registerOrchestrationService(bus, workspace)
    const task = projectEvents(await bus.list(projectId)).tasks[taskId]

    try {
      await service.start(taskId, buildTaskPrompt(task))
      const { state, pending } = await waitForGate(bus, 90_000)
      const executions = Object.values(state.executions).filter((execution) => execution.taskId === taskId)
      expect(executions).toHaveLength(2)
      expect(executions.find((execution) => execution.kind === 'implementation')).toMatchObject({ status: 'succeeded', agentId: developer.agentId, isolation: 'git_worktree', commitSha: expect.any(String) })
      expect(executions.find((execution) => execution.kind === 'review')).toMatchObject({ status: 'succeeded', agentId: reviewer.agentId, isolation: 'git_worktree' })
      expect(Object.values(state.contexts)).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'operator_instruction', audienceIds: [developer.agentId, reviewer.agentId] }),
        expect.objectContaining({ kind: 'implementation_summary', audienceIds: [reviewer.agentId] })
      ]))
      expect(Object.values(state.messages)).toEqual(expect.arrayContaining([
        expect.objectContaining({ from: 'human', to: developer.agentId, act: 'request' }),
        expect.objectContaining({ from: developer.agentId, to: reviewer.agentId, act: 'done' }),
        expect.objectContaining({ from: reviewer.agentId, to: 'maestro', act: 'done' })
      ]))
      expect(existsSync(join(workspace, 'DELIVERABLE.md'))).toBe(false)
      await decideHumanApproval(bus, { approvalId: pending.id, approved: true, reason: 'Live E2E verified.' })
      const integrated = projectEvents(await bus.list(projectId))
      expect(integrated.tasks[taskId].status).toBe('completed')
      expect(Object.values(integrated.executions).find((execution) => execution.kind === 'implementation')?.integratedAt).toBeDefined()
      expect(readFileSync(join(workspace, 'DELIVERABLE.md'), 'utf8')).toContain('Mirante integrated E2E OK')
    } finally {
      await service.shutdown()
    }
  }, 120_000)
})
