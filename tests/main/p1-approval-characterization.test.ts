// P1 · Caracterização: revisão e aprovação por ID explícito, como o Main se comporta HOJE.
// Testes de rede de segurança para os próximos PRs (G4a muda a ordem integrar → decidir).
// Fixtures fictícias: projeto "Cerrado", agentes "Lia" (dev) e "Caio" (revisor), caminhos /ficticio/*.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const git = vi.hoisted(() => ({
  log: [] as string[],
  fail: undefined as string | undefined,
  /** Tipos de evento já no log no instante em que a integração foi chamada. */
  seenAtIntegration: [] as string[][],
  readLog: undefined as undefined | (() => Promise<string[]>)
}))

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('../../src/main/git-workspace', () => ({
  integrateWriterCommit: vi.fn(async (basePath: string, commitSha: string) => {
    git.log.push(`integrate:${basePath}:${commitSha}`)
    if (git.readLog) git.seenAtIntegration.push(await git.readLog())
    if (git.fail) throw new Error(git.fail)
  }),
  removeWriterWorkspace: vi.fn(async (workspace: { path: string }) => { git.log.push(`remove:${workspace.path}`) })
}))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { decideHumanApproval, recordMaestroIntent } from '../../src/main/command-service'
import { activateProject, resetActiveProjectForTests } from '../../src/main/active-project'
import { configurePolicy } from '../../src/main/policy-service'
import { resolveMaestroIntent } from '../../src/shared/maestro-intent'
import { LEGACY_PROJECT_ID, type Approval, type DomainEvent, type Execution, type Task } from '../../src/shared/domain'

const CERRADO = 'projeto-cerrado-ficticio'
const OUTRO = 'projeto-outro-ficticio'
const at = '2026-12-14T09:00:00.000Z'
let seq = 0
const ev = (projectId: string, type: DomainEvent['type'], payload: Record<string, unknown>): DomainEvent =>
  ({ id: `fx-${projectId}-${++seq}`, type, projectId, actorId: 'fixture', correlationId: 'fixture', occurredAt: at, payload })

async function seedProject(bus: EventBus, projectId: string) {
  await bus.publish(ev(projectId, 'project.created', { project: { id: projectId, name: `Fictício ${projectId}`, goal: 'Fixture', status: 'active', createdAt: at } }))
  for (const agent of [
    { id: 'lia', name: 'Lia', role: 'developer', runtime: 'codex-cli' },
    { id: 'caio', name: 'Caio', role: 'reviewer', runtime: 'codex-cli' },
    { id: 'human', name: 'Você', role: 'human', runtime: 'human' }
  ]) await bus.publish(ev(projectId, 'agent.created', { agent: { ...agent, projectId, status: 'idle' } }))
}

/** Tarefa em revisão + execução de implementação + aprovação pendente apontando para ela. */
async function seedPendingApproval(
  bus: EventBus,
  projectId: string,
  ids: { task: string; execution: string; approval: string },
  execution: Partial<Execution> = {},
  options: { skipDiff?: boolean } = {}
) {
  const task: Task = { id: ids.task, projectId, title: `Tarefa ${ids.task}`, objective: 'Fixture', acceptanceCriteria: ['ok'], dependencyIds: [], assigneeId: 'lia', status: 'in_review', artifactIds: [], executionIds: [], createdAt: at, updatedAt: at }
  await bus.publish(ev(projectId, 'task.created', { task }))
  const run: Execution = { id: ids.execution, projectId, taskId: ids.task, kind: 'implementation', agentId: 'lia', provider: 'codex-cli', status: 'succeeded', attempt: 1, ...execution }
  await bus.publish(ev(projectId, 'execution.created', { execution: run }))
  if (run.isolation === 'git_worktree' && run.commitSha && !options.skipDiff) {
    await bus.publish(ev(projectId, 'evidence.recorded', {
      evidence: { id: `evidence:${ids.execution}:git-diff`, projectId, taskId: ids.task, executionId: ids.execution, kind: 'file', label: 'Diff Git · 1 arquivo(s) (fictício)', content: ' src/ficticio.ts | 1 +\n\n+export const ok = true', createdAt: at }
    }))
  }
  const approval: Approval = { id: ids.approval, projectId, taskId: ids.task, executionId: ids.execution, status: 'pending', requestedBy: 'maestro', requestedAt: at }
  await bus.publish(ev(projectId, 'approval.requested', { approval, summary: 'Critérios atendidos (fictício).' }))
}

const worktreeRun = (sha: string): Partial<Execution> => ({
  isolation: 'git_worktree', commitSha: sha, workspacePath: `/ficticio/worktrees/${sha}`, baseWorkspacePath: '/ficticio/cerrado'
})
const types = async (bus: EventBus, projectId: string) => (await bus.list(projectId)).map((event) => event.type)
const state = async (bus: EventBus, projectId: string) => projectEvents(await bus.list(projectId))

let bus: EventBus
beforeEach(async () => {
  resetActiveProjectForTests()
  git.log = []; git.fail = undefined; git.seenAtIntegration = []
  bus = new EventBus(new MemoryEventRepository())
  git.readLog = () => types(bus, CERRADO)
  await seedProject(bus, CERRADO)
})
afterEach(() => resetActiveProjectForTests())

describe('P1 · decideHumanApproval com approvalId explícito', () => {
  it('ID válido aprovado (sem worktree): grava política, approval.granted e humano ocioso; tarefa entregue, nada integrado', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' })
    const before = (await bus.list(CERRADO)).length
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })
    expect((await types(bus, CERRADO)).slice(before)).toEqual(['policy.evaluated', 'approval.granted', 'agent.status.changed'])
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-lia']).toMatchObject({ status: 'granted', decidedBy: 'human' })
    expect(s.tasks['t-lia'].status).toBe('completed')
    expect(git.log).toEqual([])
  })

  it('ID válido reprovado com motivo: sem política nem integração; tarefa volta à fila e a dev fica aguardando', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('aaa111'))
    const before = (await bus.list(CERRADO)).length
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: false, reason: '  Falta teste de teclado.  ' })
    const added = (await bus.list(CERRADO)).slice(before)
    expect(added.map((event) => event.type)).toEqual(['approval.rejected', 'agent.status.changed', 'agent.status.changed'])
    expect(added[0].payload).toEqual({ approvalId: 'ap-lia', taskId: 't-lia', executionId: 'run-lia', reason: 'Falta teste de teclado.' })
    expect(added.slice(1).map((event) => event.payload)).toEqual([{ agentId: 'human', status: 'idle' }, { agentId: 'lia', status: 'waiting' }])
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-lia']).toMatchObject({ status: 'rejected', reason: 'Falta teste de teclado.' })
    expect(s.tasks['t-lia'].status).toBe('queued')
    expect(git.log).toEqual([])
  })

  it('com duas aprovações pendentes, decide exatamente a do ID pedido e deixa a outra intacta', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' })
    await seedPendingApproval(bus, CERRADO, { task: 't-caio', execution: 'run-caio', approval: 'ap-caio' })
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-caio', approved: true })
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-caio'].status).toBe('granted')
    expect(s.approvals['ap-lia'].status).toBe('pending')
    expect(s.tasks['t-lia'].status).toBe('awaiting_human')
  })

  it('ID inválido: vazio, inexistente ou approved não booleano são recusados sem nenhum evento', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' })
    const before = await bus.list(CERRADO)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: '   ', approved: true })).rejects.toThrow('approvalId is required.')
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-fantasma', approved: true })).rejects.toThrow('Approval is not pending.')
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: 'sim' as unknown as boolean })).rejects.toThrow('approved must be a boolean.')
    expect(await bus.list(CERRADO)).toEqual(before)
  })

  it('ID de outro projeto: no escopo do Cerrado o ID de lá não existe; nenhum dos dois logs muda', async () => {
    await seedProject(bus, OUTRO)
    await seedPendingApproval(bus, OUTRO, { task: 't-outro', execution: 'run-outro', approval: 'ap-outro' }, worktreeRun('bbb222'))
    const cerrado = await bus.list(CERRADO), outro = await bus.list(OUTRO)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-outro', approved: true })).rejects.toThrow('Approval is not pending.')
    expect(await bus.list(CERRADO)).toEqual(cerrado)
    expect(await bus.list(OUTRO)).toEqual(outro)
    expect(git.log).toEqual([])
  })

  it('sem projectId usa o projeto ativo do Main: com o legado ativo, o ID do Cerrado não é achado', async () => {
    await bus.publish(ev(LEGACY_PROJECT_ID, 'project.created', { project: { id: LEGACY_PROJECT_ID, name: 'Legado fictício', goal: 'x', status: 'active', createdAt: at } }))
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' })
    await expect(decideHumanApproval(bus, { approvalId: 'ap-lia', approved: true })).rejects.toThrow('Approval is not pending.')
    await activateProject(CERRADO)
    await decideHumanApproval(bus, { approvalId: 'ap-lia', approved: true })
    expect((await state(bus, CERRADO)).approvals['ap-lia'].status).toBe('granted')
  })

  it('reenvio de aprovação já decidida (aprovar de novo ou reprovar depois) é recusado e o log não muda', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('ccc333'))
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })
    const after = await bus.list(CERRADO)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })).rejects.toThrow('Approval is not pending.')
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: false })).rejects.toThrow('Approval is not pending.')
    expect(await bus.list(CERRADO)).toEqual(after)
    expect(git.log.filter((line) => line.startsWith('integrate'))).toEqual(['integrate:/ficticio/cerrado:ccc333'])
  })

  it('aprovação de execução antiga (reprovada antes do retrabalho) é recusada; a nova integra só o commit novo', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-1', approval: 'ap-1' }, worktreeRun('old1111'))
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-1', approved: false, reason: 'Refazer.' })
    // Retrabalho fictício: tarefa volta à revisão e a nova execução pede nova aprovação.
    await bus.publish(ev(CERRADO, 'task.started', { taskId: 't-lia' }))
    await bus.publish(ev(CERRADO, 'task.completed', { taskId: 't-lia', artifactIds: [] }))
    await bus.publish(ev(CERRADO, 'execution.created', { execution: { id: 'run-2', projectId: CERRADO, taskId: 't-lia', kind: 'implementation', agentId: 'lia', provider: 'codex-cli', status: 'succeeded', attempt: 2, ...worktreeRun('new2222') } }))
    await bus.publish(ev(CERRADO, 'evidence.recorded', { evidence: { id: 'evidence:run-2:git-diff', projectId: CERRADO, taskId: 't-lia', executionId: 'run-2', kind: 'file', label: 'Diff Git · 1 arquivo(s) (fictício)', content: ' src/ficticio.ts | 1 +\n\n+export const ok = 2', createdAt: at } }))
    await bus.publish(ev(CERRADO, 'approval.requested', { approval: { id: 'ap-2', projectId: CERRADO, taskId: 't-lia', executionId: 'run-2', status: 'pending', requestedBy: 'maestro', requestedAt: at } }))
    expect((await state(bus, CERRADO)).tasks['t-lia'].status).toBe('awaiting_human')

    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-1', approved: true })).rejects.toThrow('Approval is not pending.')
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-2', approved: true })
    expect(git.log.filter((line) => line.startsWith('integrate'))).toEqual(['integrate:/ficticio/cerrado:new2222'])
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-1'].status).toBe('rejected')
    expect(s.approvals['ap-2'].status).toBe('granted')
    expect(s.executions['run-2'].integratedAt).toBeDefined()
    expect(s.executions['run-1'].integratedAt).toBeUndefined()
  })

  it('ATUAL: aprovação pendente integra o commit da execução registrada nela, mesmo com execução mais nova da mesma tarefa no log', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-1', approval: 'ap-1' }, worktreeRun('old1111'))
    await bus.publish(ev(CERRADO, 'execution.created', { execution: { id: 'run-2', projectId: CERRADO, taskId: 't-lia', kind: 'implementation', agentId: 'lia', provider: 'codex-cli', status: 'succeeded', attempt: 2, ...worktreeRun('new2222') } }))
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-1', approved: true })
    expect(git.log.filter((line) => line.startsWith('integrate'))).toEqual(['integrate:/ficticio/cerrado:old1111'])
  })

  it('tarefa que não está aguardando você: aprovação pendente é recusada sem evento', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' })
    await bus.publish(ev(CERRADO, 'task.failed', { taskId: 't-lia', reason: 'fictício' }))
    const before = await bus.list(CERRADO)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })).rejects.toThrow('Task is not awaiting human approval.')
    expect(await bus.list(CERRADO)).toEqual(before)
  })

  it('worktree Git sem diff (com commit, sem commit ou com diff vazio) recusa aprovar sem publicar evento nem tocar no Git; pedir ajustes segue permitido', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-sem-diff', execution: 'run-sem-diff', approval: 'ap-sem-diff' }, worktreeRun('nodiff01'), { skipDiff: true })
    await seedPendingApproval(bus, CERRADO, { task: 't-sem-commit', execution: 'run-sem-commit', approval: 'ap-sem-commit' }, { isolation: 'git_worktree', workspacePath: '/ficticio/worktrees/empty', baseWorkspacePath: '/ficticio/cerrado' }, { skipDiff: true })
    await seedPendingApproval(bus, CERRADO, { task: 't-vazio', execution: 'run-vazio', approval: 'ap-vazio' }, worktreeRun('empty001'), { skipDiff: true })
    await bus.publish(ev(CERRADO, 'evidence.recorded', {
      evidence: { id: 'evidence:run-vazio:git-diff', projectId: CERRADO, taskId: 't-vazio', executionId: 'run-vazio', kind: 'file', label: 'Diff Git · 0 arquivo(s)', content: '   \n ', createdAt: at }
    }))

    const before = await bus.list(CERRADO)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-sem-diff', approved: true })).rejects.toThrow(/Não é possível aprovar/i)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-sem-commit', approved: true })).rejects.toThrow(/nenhum commit/i)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-vazio', approved: true })).rejects.toThrow(/vazio/i)
    expect(await bus.list(CERRADO)).toEqual(before)
    expect(git.log).toEqual([])

    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-sem-commit', approved: false, reason: 'Nenhuma alteração encontrada.' })
    expect((await state(bus, CERRADO)).approvals['ap-sem-commit'].status).toBe('rejected')
    expect(git.log).toEqual([])
  })

  it('worktree Git com diff cortado e projeto sem Git (shared) continuam aprovando normalmente', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-cortado', execution: 'run-cortado', approval: 'ap-cortado' }, worktreeRun('cut00001'), { skipDiff: true })
    await bus.publish(ev(CERRADO, 'evidence.recorded', {
      evidence: { id: 'evidence:run-cortado:git-diff', projectId: CERRADO, taskId: 't-cortado', executionId: 'run-cortado', kind: 'file', label: 'Diff Git · 1 arquivo(s)', content: '+linha\n… diff truncado', createdAt: at }
    }))
    await seedPendingApproval(bus, CERRADO, { task: 't-shared', execution: 'run-shared', approval: 'ap-shared' }, { isolation: 'shared', workspacePath: '/ficticio/sem-git', baseWorkspacePath: '/ficticio/sem-git' })

    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-cortado', approved: true })
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-shared', approved: true })
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-cortado'].status).toBe('granted')
    expect(s.approvals['ap-shared'].status).toBe('granted')
    expect(git.log).toEqual(['integrate:/ficticio/cerrado:cut00001', 'remove:/ficticio/worktrees/cut00001'])
  })
})

describe('P1 · ordem integrar → decidir (muda no G4a)', () => {
  it('ATUAL (muda no G4a): aprovar integra o commit antes de registrar a decisão', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('abc12345ff'))
    const before = (await bus.list(CERRADO)).length
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })
    expect(git.seenAtIntegration).toHaveLength(1)
    expect(git.seenAtIntegration[0].slice(before)).toEqual(['policy.evaluated'])
    expect(git.seenAtIntegration[0]).not.toContain('approval.granted')
    expect((await types(bus, CERRADO)).slice(before)).toEqual(['policy.evaluated', 'approval.granted', 'execution.integrated', 'message.sent', 'agent.status.changed'])
    expect(git.log).toEqual(['integrate:/ficticio/cerrado:abc12345ff', 'remove:/ficticio/worktrees/abc12345ff'])
    const s = await state(bus, CERRADO)
    expect(s.executions['run-lia'].integratedAt).toBeDefined()
    expect(Object.values(s.messages).at(-1)).toMatchObject({ from: 'system', to: 'lia', body: 'Entrega integrada ao workspace principal no commit abc12345.' })
  })

  it('ATUAL (muda no G4a): integração que falha não registra decisão; aprovação segue pendente, mas o policy.evaluated já ficou no log', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('conf1ict'))
    git.fail = 'A integração encontrou conflitos (fictício).'
    const before = (await bus.list(CERRADO)).length
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })).rejects.toThrow('conflitos')
    expect((await types(bus, CERRADO)).slice(before)).toEqual(['policy.evaluated'])
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-lia'].status).toBe('pending')
    expect(s.tasks['t-lia'].status).toBe('awaiting_human')
  })

  it('política de integração negada barra antes de integrar ou decidir', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('deny0001'))
    await configurePolicy(bus, { integration: 'deny' }, undefined, CERRADO)
    await expect(decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })).rejects.toThrow('Negado')
    expect(git.log).toEqual([])
    expect((await state(bus, CERRADO)).approvals['ap-lia'].status).toBe('pending')
  })

  it('ATUAL: execução já integrada não é integrada de novo, mas execution.integrated e a mensagem são emitidos outra vez', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, { ...worktreeRun('dup00001'), integratedAt: at })
    const before = (await bus.list(CERRADO)).length
    await decideHumanApproval(bus, { projectId: CERRADO, approvalId: 'ap-lia', approved: true })
    expect(git.log).toEqual(['remove:/ficticio/worktrees/dup00001'])
    expect((await types(bus, CERRADO)).slice(before)).toEqual(['policy.evaluated', 'approval.granted', 'execution.integrated', 'message.sent', 'agent.status.changed'])
  })
})

describe('P1 · chat do Maestro só orienta (não decide aprovação nem plano)', () => {
  beforeEach(async () => { await activateProject(CERRADO) })

  it('"Aprovar entrega" orienta para a revisão sem aprovar nem integrar', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('chat0001'))
    const before = (await bus.list(CERRADO)).length
    const result = await recordMaestroIntent(bus, { projectId: CERRADO, body: 'Aprovar entrega' })
    expect(result.kind).toBe('note')
    expect(result.reply).toContain('Precisa de você')
    expect(git.log).toEqual([])
    expect((await types(bus, CERRADO)).slice(before)).toEqual(['message.sent', 'message.sent'])
    expect((await state(bus, CERRADO)).approvals['ap-lia'].status).toBe('pending')
  })

  it('"Pode liberar" com duas aprovações pendentes mantém ambas pendentes', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' })
    await seedPendingApproval(bus, CERRADO, { task: 't-caio', execution: 'run-caio', approval: 'ap-caio' })
    const result = await recordMaestroIntent(bus, { projectId: CERRADO, body: 'Pode liberar' })
    expect(result.kind).toBe('note')
    const s = await state(bus, CERRADO)
    expect(s.approvals['ap-lia'].status).toBe('pending')
    expect(s.approvals['ap-caio'].status).toBe('pending')
  })

  it('"Peça ajustes" orienta sem reprovar nem integrar', async () => {
    await seedPendingApproval(bus, CERRADO, { task: 't-lia', execution: 'run-lia', approval: 'ap-lia' }, worktreeRun('chat0002'))
    const result = await recordMaestroIntent(bus, { projectId: CERRADO, body: 'Peça ajustes nessa entrega' })
    expect(result.kind).toBe('note')
    expect(result.reply).toContain('Precisa de você')
    expect((await state(bus, CERRADO)).approvals['ap-lia'].status).toBe('pending')
    expect(git.log).toEqual([])
  })

  it('sem aprovação pendente, "Aprovar entrega" não decide nada', async () => {
    await recordMaestroIntent(bus, { projectId: CERRADO, body: 'Aprovar entrega' })
    expect(await types(bus, CERRADO)).not.toContain('approval.granted')
    expect(await types(bus, CERRADO)).not.toContain('approval.rejected')
  })

  it('"Não aprove ainda" com aprovação pendente não aprova', () => {
    const facts = { hasPendingPlan: false, hasPendingApproval: true, hasActiveExecution: false, hasWorkspace: true, hasTask: false }
    expect(resolveMaestroIntent('Não aprove ainda', facts).kind).toBe('note')
  })

  it('intenção em outro projeto apenas orienta e grava fala e resposta no projeto pedido', async () => {
    await seedProject(bus, OUTRO)
    await seedPendingApproval(bus, OUTRO, { task: 't-outro', execution: 'run-outro', approval: 'ap-outro' })
    const result = await recordMaestroIntent(bus, { projectId: OUTRO, body: 'Aprovar entrega' })
    expect(result.kind).toBe('note')
    const outro = await bus.list(OUTRO)
    expect(projectEvents(outro).approvals['ap-outro'].status).toBe('pending')
    expect(outro.filter((event) => event.type === 'message.sent').map((event) => (event.payload as { from: string }).from)).toEqual(['human', 'maestro'])
  })
})
