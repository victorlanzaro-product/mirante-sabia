import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

type FakeSpec = { runId: string; taskId: string; provider: string; prompt: string; cwd: string; mode: string; timeoutMs: number; model?: string; resumeSessionId?: string }
const runtimeInstances: Array<{ options: { onExit?: (exit: unknown) => void }; starts: FakeSpec[] }> = []

vi.mock('../../src/runtimes/codex/runtime', () => ({
  CodexCliAdapter: class FakeCodexAdapter {
    readonly provider = 'codex-cli'
    readonly options: { onExit?: (exit: unknown) => void }
    readonly starts: FakeSpec[] = []
    constructor(options: { onExit?: (exit: unknown) => void }) {
      this.options = options
      runtimeInstances.push(this)
    }
    isAvailable() { return true }
    async checkAvailability() { return { available: true } }
    async start(spec: FakeSpec) {
      this.starts.push(spec)
      return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli' as const, status: 'running' as const, startedAt: '2026-01-01T00:00:00.000Z', pid: 123 }
    }
    async cancel() {}
    async shutdown() {}
  }
}))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { findHumanStop, projectEvents } from '../../src/core/projector'
import { removeNewUntracked } from '../../src/main/git-workspace'
import { bootstrapProject, createAgent, createConnection, createTask, decideHumanApproval, selectCodexPersonalProfile, setVerificationCommand } from '../../src/main/command-service'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { configurePolicy } from '../../src/main/policy-service'
import type { VerificationResult } from '../../src/main/verification-runner'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import type { DomainEvent } from '../../src/shared/domain'

// Fixtures fictícias: repositório Git temporário e adaptador falso. Nenhuma IA, rede ou CLI real.
const projectId = 'project-calculator'
const git = (repository: string, ...args: string[]) => execFileSync('git', ['-C', repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' }).trim()
const eventually = (check: () => void | Promise<void>, timeout = 8000) => vi.waitFor(check, { timeout, interval: 5 })
const ok = (output = '12 passed'): VerificationResult[] => [{ command: 'npm test', status: 'ok', exitCode: 0, output }]
const failed = (output = 'esperado 3, veio 4'): VerificationResult[] => [{ command: 'npm test', status: 'error', exitCode: 1, output }]

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!()
})

async function setup(options: { runVerification?: (input: any) => Promise<VerificationResult[]>; reviewer?: boolean; developer?: boolean; rules?: Record<string, 'allow' | 'ask' | 'deny'> } = {}) {
  runtimeInstances.length = 0
  const repository = mkdtempSync(join(tmpdir(), 'mirante-quick-'))
  writeFileSync(join(repository, 'README.md'), 'base\n')
  execFileSync('git', ['-C', repository, 'init', '-q'], { stdio: 'ignore' })
  git(repository, 'add', 'README.md')
  git(repository, 'commit', '-m', 'base')
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus, { squad: options.developer === false ? 'starter' : 'example' })
  await recordWorkspaceSelection(bus, repository)
  await selectCodexPersonalProfile(bus)
  let developerId = 'dev'
  if (options.developer !== false) {
    const developer = await createAgent(bus, { name: 'Dev do teste', role: 'developer', mission: 'Implementar.' })
    developerId = developer.agentId
    await createConnection(bus, { sourceId: 'maestro', targetId: developer.agentId, kind: 'delegates' })
    if (options.reviewer !== false) {
      const reviewer = await createAgent(bus, { name: 'Reviewer do teste', role: 'reviewer', mission: 'Revisar.' })
      await createConnection(bus, { sourceId: developer.agentId, targetId: reviewer.agentId, kind: 'reviews' })
      await createConnection(bus, { sourceId: reviewer.agentId, targetId: 'human', kind: 'approves' })
    }
  }
  await setVerificationCommand(bus, 'npm test')
  if (options.rules) await configurePolicy(bus, options.rules)
  const service = registerOrchestrationService(bus, repository, undefined, projectId, options.runVerification ? { runVerification: options.runVerification } : {})
  cleanups.push(async () => { await service.shutdown(); rmSync(repository, { recursive: true, force: true }) })
  const runtime = runtimeInstances[0]
  const state = async () => projectEvents(await bus.list(projectId))
  const events = async (type: string) => (await bus.list(projectId)).filter((event: DomainEvent) => event.type === type)
  const finishDev = (index: number, taskId: string, file = `ARQUIVO${index}.md`) => {
    const spec = runtime.starts[index]
    writeFileSync(join(spec.cwd, file), 'entrega\n')
    runtime.options.onExit?.({ runId: spec.runId, taskId, code: 0, status: 'succeeded', finalMessage: `Pronto ${index}`, providerThreadId: `thread-${index}` })
    return spec
  }
  return { bus, repository, service, runtime, state, events, finishDev, developerId }
}

const reviewStarts = (runtime: { starts: FakeSpec[] }) => runtime.starts.filter((spec) => spec.mode === 'read-only')
const devStarts = (runtime: { starts: FakeSpec[] }) => runtime.starts.filter((spec) => spec.mode === 'workspace-write')

describe('Modo Rápido no Main', () => {
  it('pedido que ainda está começando segura a exclusão do histórico', async () => {
    const t = await setup({ rules: { implementation: 'ask' } })
    const starting = t.service.startQuick({ body: 'Pedido em preparo' })
    expect(t.bus.isWorking(projectId)).toBe(true)
    await starting
    expect(t.bus.isWorking(projectId)).toBe(false)
  })
  it('vai do teste para a pessoa', async () => {
    const t = await setup({ runVerification: async () => ok(), rules: { implementation: 'ask' } })
    const result = await t.service.startQuick({ body: 'Trocar a cor do botão\nPara azul.' })
    expect(result.started).toBe(true)
    const dev = devStarts(t.runtime)[0]
    t.finishDev(0, result.taskId)
    await eventually(async () => expect((await t.state()).tasks[result.taskId].status).toBe('awaiting_human'))
    const state = await t.state()
    expect(state.tasks[result.taskId].mode).toBe('quick')
    const approvals = Object.values(state.approvals).filter((item) => item.taskId === result.taskId)
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toMatchObject({ status: 'pending', executionId: dev.runId })
    expect(reviewStarts(t.runtime)).toHaveLength(0)
    expect(Object.values(state.executions).filter((execution) => execution.kind === 'review' || execution.kind === 'planning')).toHaveLength(0)
  })

  it('funciona sem Reviewer no projeto', async () => {
    const t = await setup({ runVerification: async () => ok(), reviewer: false, rules: { implementation: 'ask' } })
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    expect(result.started).toBe(true)
    t.finishDev(0, result.taskId)
    await eventually(async () => expect((await t.state()).tasks[result.taskId].status).toBe('awaiting_human'))
    expect(Object.values((await t.state()).approvals).filter((item) => item.status === 'pending')).toHaveLength(1)
  })

  it('pede aprovação não bloqueia o envio', async () => {
    const t = await setup({ runVerification: async () => ok(), rules: { implementation: 'ask' } })
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    expect(result.started).toBe(true)
    expect(devStarts(t.runtime)).toHaveLength(1)
    const decisions = (await t.events('policy.evaluated')).map((event) => (event.payload as { decision: { action: string; allowed: boolean } }).decision)
    expect(decisions.some((decision) => decision.action === 'implementation' && decision.allowed)).toBe(true)
  })

  it('não inicia duas vezes', async () => {
    const t = await setup({ runVerification: async () => ok(), rules: { implementation: 'allow' } })
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    expect(result.started).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await t.events('execution.created')).toHaveLength(1)
    expect(devStarts(t.runtime)).toHaveLength(1)
  })

  it('política deny: rejeita e não grava a tarefa', async () => {
    const t = await setup({ rules: { implementation: 'deny' } })
    await expect(t.service.startQuick({ body: 'Ajustar o texto' })).rejects.toThrow()
    expect((await t.events('task.created')).filter((event) => (event.payload as { task?: { mode?: string } }).task?.mode === 'quick')).toHaveLength(0)
  })

  it('sem Dev: rejeita e não grava nada', async () => {
    const t = await setup({ developer: false })
    const before = (await t.events('task.created')).length
    await expect(t.service.startQuick({ body: 'Ajustar o texto' })).rejects.toThrow('Prepare o projeto antes de usar o Modo Rápido.')
    expect((await t.events('task.created')).length).toBe(before)
  })

  it('Dev ocupado: resolve sem iniciar e a tarefa fica na fila', async () => {
    const t = await setup({ rules: { implementation: 'ask' } })
    const other = await createTask(t.bus, { title: 'Outra', objective: 'Outra', acceptanceCriteria: ['ok'], assigneeId: t.developerId })
    await t.service.start(other.taskId, 'trabalhar')
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    expect(result.started).toBe(false)
    expect(result.reason).toBeTruthy()
    expect((await t.state()).tasks[result.taskId].status).toBe('queued')
  })

  it('ajuste continua rápido', async () => {
    const t = await setup({ runVerification: async () => ok(), rules: { implementation: 'ask' } })
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    t.finishDev(0, result.taskId)
    await eventually(async () => expect((await t.state()).tasks[result.taskId].status).toBe('awaiting_human'))
    const approval = Object.values((await t.state()).approvals).find((item) => item.taskId === result.taskId)!
    await decideHumanApproval(t.bus, { approvalId: approval.id, approved: false, reason: 'Mais azul' })
    await t.service.start(result.taskId, 'ajustar')
    t.finishDev(1, result.taskId)
    await eventually(async () => expect((await t.state()).tasks[result.taskId].status).toBe('awaiting_human'))
    expect(reviewStarts(t.runtime)).toHaveLength(0)
  })

  it('teste falha duas vezes: a tarefa para em failed', async () => {
    const t = await setup({ runVerification: async () => failed(), rules: { implementation: 'ask' } })
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    t.finishDev(0, result.taskId)
    await eventually(() => expect(devStarts(t.runtime)).toHaveLength(2))
    t.finishDev(1, result.taskId)
    await eventually(async () => expect((await t.state()).tasks[result.taskId].status).toBe('failed'))
    const state = await t.state()
    expect(Object.values(state.approvals).filter((item) => item.status === 'pending')).toHaveLength(0)
    expect(reviewStarts(t.runtime)).toHaveLength(0)
  })

  it('parada pedida durante o teste não vira aprovação', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let testing = false
    const t = await setup({ runVerification: async () => { testing = true; await gate; return ok() }, rules: { implementation: 'ask' } })
    const result = await t.service.startQuick({ body: 'Ajustar o texto' })
    const spec = t.finishDev(0, result.taskId)
    await eventually(() => expect(testing).toBe(true))
    await t.service.cancel(spec.runId)
    release()
    await eventually(async () => expect((await t.state()).tasks[result.taskId].status).toBe('failed'))
    expect(Object.values((await t.state()).approvals)).toHaveLength(0)
  })
})

it.each(['ask','allow'] as const)('início com falha em %s', async implementation => {
  const t = await setup({rules:{implementation}})
  vi.spyOn(t.runtime as any, 'start').mockRejectedValue(new Error('Falha token=abcdefghijk123456789'))
  const result = await t.service.startQuick({body:'Teste'})
  expect(result.started).toBe(false)
  expect(result.reason).toContain('Falha')
  expect(result.reason).not.toContain('abcdefghijk')
})

it.each(['in_progress','in_review','normal'])('recupera somente rápida em %s', async status => {
  const t = await setup({rules:{implementation:'ask'},runVerification:async()=>ok()})
  const {taskId} = await t.service.startQuick({body:'Teste'})
  t.finishDev(0,taskId)
  await eventually(async()=>expect((await t.events('approval.requested')).length).toBe(1))
  const replay = new EventBus(new MemoryEventRepository())
  for(const e of await t.bus.list(projectId)){
    if(e.type === (status==='in_progress'?'task.completed':'approval.requested')) break
    if(status==='normal' && e.type==='task.created') delete (e.payload as any).task.mode
    await replay.publish(e)
  }
  const service = registerOrchestrationService(replay,t.repository,undefined,projectId)
  cleanups.push(()=>service.shutdown())
  await service.reconcile()
  await service.reconcile()
  const state = projectEvents(await replay.list(projectId))
  expect(state.tasks[taskId].status).toBe(status==='normal'?'in_review':'awaiting_human')
  expect(Object.values(state.approvals)).toHaveLength(status==='normal'?0:1)
})

it.each(['approval.requested','waiting'])('falha de gravação em %s',async point=>{
  const t = await setup({rules:{implementation:'ask'},runVerification:async()=>ok()})
  const {taskId} = await t.service.startQuick({body:'Teste'})
  const publish=t.bus.publish.bind(t.bus)
  let failed=false
  vi.spyOn(t.bus,'publish').mockImplementation(async e=>{
    if(e.type===point || (point==='waiting' && (e.payload as any).agentId==='human' && (e.payload as any).status==='waiting')){
      failed=true
      throw Error('Falha fictícia')
    }
    return publish(e)
  })
  t.finishDev(0,taskId)
  await eventually(()=>expect(failed).toBe(true))
  await t.service.shutdown()
  expect(await t.events('task.failed')).toHaveLength(point==='waiting'?0:1)
})

it('modelo fictício no início e na repetição automática',async()=>{
  const t=await setup({rules:{implementation:'ask'},runVerification:async()=>failed()})
  const {setProjectModels}=await import('../../src/main/command-service')
  await setProjectModels(t.bus,{models:{quick:{provider:'codex-cli',model:'ficticio'}}})
  const {taskId}=await t.service.startQuick({body:'teste'})
  t.finishDev(0,taskId)
  await eventually(()=>expect(t.runtime.starts).toHaveLength(2))
  t.finishDev(1,taskId)
  await eventually(async()=>expect((await t.state()).tasks[taskId].status).toBe("failed"))
  await t.service.resume(taskId)
  expect(t.runtime.starts).toHaveLength(3)
  for(const spec of t.runtime.starts){
    expect(spec.model).toBe('ficticio')
    expect((await t.state()).executions[spec.runId].model).toBe(spec.model)
  }
})
