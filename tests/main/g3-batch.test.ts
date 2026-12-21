// G3-1 · Main: par de tarefas com reserva atômica, mesma base e resultado por item. Dados fictícios.
import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

type FakeSpec = { runId: string; taskId: string; cwd: string; prompt: string }
/** `onStart` pode devolver o status com que o runtime resolve (ex.: 'failed' sem lançar erro). */
const hooks: { onStart?: (spec: FakeSpec) => void | string | Promise<void | string>; onPrepare?: () => Promise<void> } = {}
/** `onExit` do adapter, para simular o fim de uma execução. */
const exits: { onExit?: (exit: { runId: string; taskId: string; status: string; code: number | null; finishedAt: string }) => void } = {}
const starts: FakeSpec[] = []
/**
 * Pasta do repositório fictício do teste atual. Cada teste cria o seu (`mkdtemp`), e o nome aparece no
 * caminho da área isolada. Início vindo de outro repositório é sobra de um teste anterior que estourou o
 * tempo e seguiu rodando: fica fora de `starts` e não dispara os ganchos do teste atual.
 */
const current = { repoName: '' }

vi.mock('../../src/runtimes/codex/runtime', () => ({
  CodexCliAdapter: class FakeCodexAdapter {
    readonly provider = 'codex-cli'
    constructor(options: { onExit?: typeof exits.onExit }) { exits.onExit = options.onExit }
    isAvailable() { return true }
    async checkAvailability() { return { available: true } }
    async start(spec: FakeSpec) {
      if (!spec.cwd.includes(current.repoName)) return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli' as const, status: 'running', startedAt: '2026-12-13T10:00:00.000Z', pid: 1 }
      const status = (await hooks.onStart?.(spec)) || 'running'
      starts.push(spec)
      return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli' as const, status, startedAt: '2026-12-13T10:00:00.000Z', pid: 1 }
    }
    async cancel() {}
    async shutdown() {}
  }
}))

// Permite segurar a preparação do worktree: é antes de existir execução registrada, onde a corrida acontece.
vi.mock('../../src/main/git-workspace', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/git-workspace')>()
  return { ...actual, prepareWriterWorkspace: async (...args: Parameters<typeof actual.prepareWriterWorkspace>) => { await hooks.onPrepare?.(); return actual.prepareWriterWorkspace(...args) } }
})

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createAgent, createTask, selectCodexPersonalProfile } from '../../src/main/command-service'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { prepareWriterWorkspace } from '../../src/main/git-workspace'
import { configurePolicy } from '../../src/main/policy-service'

const projectId = 'project-calculator'
const gitRun = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
const commit = (repo: string, file: string) => {
  writeFileSync(join(repo, file), `${file}\n`)
  gitRun(repo, 'add', file)
  gitRun(repo, '-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', 'commit', '-q', '-m', file)
  return gitRun(repo, 'rev-parse', 'HEAD')
}
const fakeRepo = () => { const repo = mkdtempSync(join(tmpdir(), 'mirante-g3-')); gitRun(repo, 'init', '-q'); commit(repo, 'README.md'); return repo }

/** Projeto fictício "Cerrado": Lia corrige a busca, Caio revisa o guia. */
async function setup(options: { sameAgent?: boolean } = {}) {
  starts.length = 0
  hooks.onStart = undefined
  hooks.onPrepare = undefined
  const repo = fakeRepo()
  current.repoName = basename(repo)
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus, { squad: 'example' })
  await recordWorkspaceSelection(bus, repo)
  await selectCodexPersonalProfile(bus)
  const lia = await createAgent(bus, { name: 'Lia', role: 'developer', mission: 'Corrigir a busca.' })
  const caio = options.sameAgent ? lia : await createAgent(bus, { name: 'Caio', role: 'developer', mission: 'Revisar o guia.' })
  const busca = await createTask(bus, { title: 'Busca por acentos', objective: 'Corrigir a busca', acceptanceCriteria: ['Busca acha "açaí"'], assigneeId: lia.agentId })
  const guia = await createTask(bus, { title: 'Guia de instalação', objective: 'Revisar o guia', acceptanceCriteria: ['Guia revisado'], assigneeId: caio.agentId })
  const service = registerOrchestrationService(bus, '/fallback')
  const pair = [{ taskId: busca.taskId, prompt: 'corrigir a busca' }, { taskId: guia.taskId, prompt: 'revisar o guia' }]
  return { repo, bus, service, busca: busca.taskId, guia: guia.taskId, lia: lia.agentId, caio: caio.agentId, pair }
}
const startsOf = (taskId: string) => starts.filter((spec) => spec.taskId === taskId).length

describe('G3-1 · par validado e reservado antes de iniciar', () => {
  it('par elegível: duas execuções, agentes distintos, worktrees diferentes, resultado por item', async () => {
    const { bus, service, busca, guia, lia, caio, pair } = await setup()
    const results = await service.startBatch(pair)
    expect(results.map((item) => [item.taskId, item.ok])).toEqual([[busca, true], [guia, true]])
    const executions = Object.values(projectEvents(await bus.list(projectId)).executions)
    expect(executions.map((execution) => execution.agentId).sort()).toEqual([lia, caio].sort())
    expect(new Set(starts.map((spec) => spec.cwd)).size).toBe(2)
    expect(executions.every((execution) => execution.isolation === 'git_worktree')).toBe(true)
    await service.shutdown()
  })

  it('mesmo agente nas duas tarefas: recusa o par com o nome a corrigir, nada inicia', async () => {
    const { service, pair } = await setup({ sameAgent: true })
    await expect(service.startBatch(pair)).rejects.toThrow('Lia está atribuído a mais de uma tarefa do lote')
    expect(starts).toHaveLength(0)
    await service.shutdown()
  })

  it('agente ocupado em outra tarefa: recusa o par inteiro, nenhuma execução nova', async () => {
    const { bus, service, pair, lia } = await setup()
    const outra = await createTask(bus, { title: 'Outra da Lia', objective: 'Ocupar Lia', acceptanceCriteria: ['ok'], assigneeId: lia })
    await service.start(outra.taskId, 'ocupar')
    await expect(service.startBatch(pair)).rejects.toThrow('Lia já possui uma execução ativa')
    expect(starts.map((spec) => spec.taskId)).toEqual([outra.taskId])
    await service.shutdown()
  })
})

describe('G3-1 · clique duplo e Mirante não duplicam', () => {
  it('duas chamadas simultâneas da mesma tarefa: uma execução e uma recusa', async () => {
    const { service, busca } = await setup()
    const outcomes = await Promise.allSettled([service.start(busca, 'a'), service.start(busca, 'a')])
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(String((outcomes.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult).reason)).toContain('já está sendo iniciada ou na etapa Trabalhando')
    expect(startsOf(busca)).toBe(1)
    await service.shutdown()
  })

  it('dois lotes simultâneos do mesmo par: um inicia, o outro é recusado', async () => {
    const { service, busca, guia, pair } = await setup()
    const outcomes = await Promise.allSettled([service.startBatch(pair), service.startBatch(pair)])
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect([startsOf(busca), startsOf(guia)]).toEqual([1, 1])
    await service.shutdown()
  })

  it('lote e despacho do Mirante ao mesmo tempo: cada tarefa inicia uma única vez', async () => {
    const { bus, service, busca, guia, pair } = await setup()
    await configurePolicy(bus, { implementation: 'allow' })
    await Promise.allSettled([service.startBatch(pair), service.coordinate()])
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect([startsOf(busca), startsOf(guia)]).toEqual([1, 1])
    await service.shutdown()
  })
})

describe('G3-1 · mesma base registrada nas duas cópias', () => {
  it('HEAD anda durante a preparação: as duas cópias e o registro usam o SHA lido no início', async () => {
    const { repo, bus, service, pair } = await setup()
    const base = gitRun(repo, 'rev-parse', 'HEAD')
    let moved = ''
    hooks.onStart = () => { if (!moved) moved = commit(repo, 'mudou-no-meio.txt') }
    await service.startBatch(pair)
    expect(moved).not.toBe(base)
    expect(starts.map((spec) => gitRun(spec.cwd, 'rev-parse', 'HEAD'))).toEqual([base, base])
    expect(Object.values(projectEvents(await bus.list(projectId)).executions).map((execution) => execution.isolationBaseSha)).toEqual([base, base])
    await service.shutdown()
  })

  it('prepareWriterWorkspace respeita a base pedida mesmo com HEAD mais novo', async () => {
    const repo = fakeRepo()
    const base = gitRun(repo, 'rev-parse', 'HEAD')
    commit(repo, 'novo.txt')
    const prepared = await prepareWriterWorkspace(repo, `g3-base-${Date.now()}`, base)
    expect(prepared.initialHead).toBe(base)
    expect(gitRun(prepared.path, 'rev-parse', 'HEAD')).toBe(base)
  })
})

describe('G3-1 · falha parcial não perde a execução iniciada', () => {
  it('segundo item falha ao iniciar: o primeiro segue ativo e o resultado é por item', async () => {
    const { bus, service, busca, guia, pair } = await setup()
    hooks.onStart = (spec) => { if (spec.taskId === guia) throw new Error('Provider fictício recusou Caio') }
    const results = await service.startBatch(pair)
    expect(results[0]).toMatchObject({ taskId: busca, ok: true, handle: { taskId: busca, status: 'running' } })
    expect(results[1]).toMatchObject({ taskId: guia, ok: false, reason: 'Provider fictício recusou Caio' })
    expect(service.activeRunCount()).toBeGreaterThanOrEqual(1)
    const state = projectEvents(await bus.list(projectId))
    expect(state.tasks[busca].status).toBe('in_progress')
    expect(state.tasks[guia].status).toBe('failed')
    expect(Object.values(state.executions).find((execution) => execution.taskId === guia)?.status).toBe('failed')
    // A reserva de Caio é liberada: dá para tentar só o item afetado.
    hooks.onStart = undefined
    await expect(service.start(guia, 'revisar o guia')).resolves.toMatchObject({ taskId: guia })
    expect(startsOf(busca)).toBe(1)
    await service.shutdown()
  })
})

describe('G3-1 · vaga global de execução (regressão Helena #27, limite 2)', () => {
  /** Segura o provider no meio do início para o terceiro pedido chegar durante o preparo. */
  const gate = () => { let open!: () => void; const wait = new Promise<void>((resolve) => { open = resolve }); return { wait, open } }
  const third = async (bus: EventBus) => {
    const dora = await createAgent(bus, { name: 'Dora', role: 'developer', mission: 'Índice da busca.' })
    return (await createTask(bus, { title: 'Índice da busca', objective: 'Reindexar', acceptanceCriteria: ['ok'], assigneeId: dora.agentId })).taskId
  }
  const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5)) }

  it('par reservado: terceiro início concorrente durante o preparo é recusado; nunca 3 ativas', async () => {
    const { bus, service, pair } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })
    const indice = await third(bus)
    const held = gate()
    let entered = 0
    hooks.onStart = async () => { entered++; await held.wait }
    const batch = service.startBatch(pair)
    await until(() => entered > 0)
    await expect(service.start(indice, 'reindexar')).rejects.toThrow('Limite de 2 execuções simultâneas')
    await expect(service.coordinate()).resolves.toEqual([])
    held.open()
    expect((await batch).every((item) => item.ok)).toBe(true)
    expect(startsOf(indice)).toBe(0)
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })

  it('terceiro reservado antes: o par não cabe e é recusado inteiro, nenhum escritor do par inicia', async () => {
    const { bus, service, busca, guia, pair } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })
    const indice = await third(bus)
    const held = gate()
    let entered = 0
    hooks.onStart = async () => { entered++; await held.wait }
    const single = service.start(indice, 'reindexar')
    await until(() => entered > 0)
    await expect(service.startBatch(pair)).rejects.toThrow('Limite de 2 execuções simultâneas')
    held.open()
    await single
    expect([startsOf(busca), startsOf(guia), startsOf(indice)]).toEqual([0, 0, 1])
    expect(service.activeRunCount()).toBe(1)
    await service.shutdown()
  })

  it('falha ao iniciar libera a vaga: com limite 2, o terceiro cabe depois', async () => {
    const { bus, service, guia, pair } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })
    const indice = await third(bus)
    hooks.onStart = (spec) => { if (spec.taskId === guia) throw new Error('Provider fictício recusou Caio') }
    const results = await service.startBatch(pair)
    expect(results.map((item) => item.ok)).toEqual([true, false])
    hooks.onStart = undefined
    await expect(service.start(indice, 'reindexar')).resolves.toMatchObject({ taskId: indice })
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })
})

describe('G3-1 · achados automáticos do #27 após 7544328', () => {
  const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5)) }
  const fail = (spec: FakeSpec) => exits.onExit?.({ runId: spec.runId, taskId: spec.taskId, status: 'failed', code: 1, finishedAt: '2026-12-13T10:05:00.000Z' })

  it('Mirante: segunda tarefa pronta do mesmo agente começa quando a primeira termina', async () => {
    const { bus, service, busca, lia } = await setup()
    const outra = (await createTask(bus, { title: 'Filtro da busca', objective: 'Filtrar', acceptanceCriteria: ['ok'], assigneeId: lia })).taskId
    await configurePolicy(bus, { implementation: 'allow' })
    await service.coordinate()
    await until(() => starts.length > 0)
    const first = starts.filter((spec) => spec.taskId === busca || spec.taskId === outra)
    expect(first).toHaveLength(1)
    const waiting = first[0].taskId === busca ? outra : busca
    fail(first[0])
    await until(() => startsOf(waiting) > 0)
    expect(startsOf(waiting)).toBe(1)
    // A que falhou não é refeita sozinha.
    expect(startsOf(first[0].taskId)).toBe(1)
    await service.shutdown()
  })

  it('lote: tarefa failed com worktree de base antiga é recusada antes de qualquer escritor', async () => {
    const { repo, bus, service, busca, pair } = await setup()
    await service.start(busca, 'primeira tentativa')
    fail(starts[0])
    await until(() => service.activeRunCount() === 0)
    commit(repo, 'main-andou.txt')
    const before = starts.length
    await expect(service.startBatch(pair)).rejects.toThrow('Busca por acentos retoma um worktree de outra base')
    expect(starts.length).toBe(before)
    await service.shutdown()
  })

  it('lote: runtime resolve com status failed sem lançar erro → item reportado como falha', async () => {
    const { service, busca, guia, pair } = await setup()
    hooks.onStart = (spec) => spec.taskId === guia ? 'failed' : undefined
    const results = await service.startBatch(pair)
    expect(results[0]).toMatchObject({ taskId: busca, ok: true })
    expect(results[1]).toMatchObject({ taskId: guia, ok: false, reason: 'O provider encerrou ao iniciar (failed).' })
    await service.shutdown()
  })
})

describe('G3-1 · admissão única: consultas e implementações sob o mesmo limite (regressão Helena #27 em 40bddde, limite 2)', () => {
  const gate = () => { let open!: () => void; const wait = new Promise<void>((resolve) => { open = resolve }); return { wait, open } }
  const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5)) }
  const isConsult = (spec: FakeSpec) => spec.prompt.includes('consultor independente')
  /** Dora e Eva consultam; Fábio fica com uma terceira tarefa. */
  const squad = async (bus: EventBus) => {
    const dora = (await createAgent(bus, { name: 'Dora', role: 'developer', mission: 'Consultar acessibilidade.' })).agentId
    const eva = (await createAgent(bus, { name: 'Eva', role: 'developer', mission: 'Consultar desempenho.' })).agentId
    const fabio = (await createAgent(bus, { name: 'Fábio', role: 'developer', mission: 'Índice.' })).agentId
    const indice = (await createTask(bus, { title: 'Índice da busca', objective: 'Reindexar', acceptanceCriteria: ['ok'], assigneeId: fabio })).taskId
    return { dora, eva, indice }
  }
  const limit2 = async (bus: EventBus) => configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })

  it('cenário da Helena: preparo do worktree segurado + consult concorrente de 2 com 1 vaga → consult recusado, nunca 3', async () => {
    const { bus, service, busca } = await setup()
    await limit2(bus)
    const { dora, eva } = await squad(bus)
    const held = gate()
    let entered = 0
    hooks.onPrepare = async () => { entered++; await held.wait }
    const single = service.start(busca, 'corrigir a busca')
    await until(() => entered > 0)
    await expect(service.consult(busca, [dora, eva])).rejects.toThrow('Limite de 2 execuções simultâneas')
    held.open()
    await single
    expect(starts.filter(isConsult)).toHaveLength(0)
    expect(service.activeRunCount()).toBe(1)
    await service.shutdown()
  })

  it('sem vaga: par do lote segurado no preparo, consult de 1 é recusado; nunca 3', async () => {
    const { bus, service, pair, guia } = await setup()
    await limit2(bus)
    const { dora, indice } = await squad(bus)
    const held = gate()
    let entered = 0
    hooks.onStart = async () => { entered++; await held.wait }
    const batch = service.startBatch(pair)
    await until(() => entered > 0)
    await expect(service.consult(indice, [dora])).rejects.toThrow('Limite de 2 execuções simultâneas')
    held.open()
    expect((await batch).every((item) => item.ok)).toBe(true)
    expect(starts.filter(isConsult)).toHaveLength(0)
    expect(service.activeRunCount()).toBe(2)
    void guia
    await service.shutdown()
  })

  it('caminho cruzado: consult segurado ocupa 1 vaga; lote de 2 e start + Mirante somam no máximo 2', async () => {
    const { bus, service, busca, guia, pair } = await setup()
    await limit2(bus)
    const { dora, indice } = await squad(bus)
    await configurePolicy(bus, { implementation: 'allow' }, { maxConcurrentExecutions: 2 })
    const held = gate()
    let entered = 0
    hooks.onStart = async (spec) => { if (isConsult(spec)) { entered++; await held.wait } }
    const consulting = service.consult(indice, [dora])
    await until(() => entered > 0)
    await expect(service.startBatch(pair)).rejects.toThrow('Limite de 2 execuções simultâneas')
    const outcomes = await Promise.allSettled([service.start(busca, 'a'), service.start(guia, 'b'), service.coordinate()])
    held.open()
    await consulting
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(outcomes.filter((outcome) => outcome.status === 'rejected').length).toBeGreaterThanOrEqual(1)
    expect(service.activeRunCount()).toBeLessThanOrEqual(2)
    expect(starts.length).toBeLessThanOrEqual(2)
    await service.shutdown()
  })

  it('consult que falha ao iniciar libera a vaga: depois cabem 2 implementações', async () => {
    const { bus, service, busca, guia } = await setup()
    await limit2(bus)
    const { dora, indice } = await squad(bus)
    hooks.onStart = (spec) => { if (isConsult(spec)) throw new Error('Provider fictício recusou Dora') }
    await expect(service.consult(indice, [dora])).rejects.toThrow('Provider fictício recusou Dora')
    hooks.onStart = undefined
    await service.start(busca, 'a')
    await expect(service.start(guia, 'b')).resolves.toMatchObject({ taskId: guia })
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })

  it('consult que termina libera a vaga para a próxima implementação', async () => {
    const { bus, service, busca, guia } = await setup()
    await limit2(bus)
    const { dora, indice } = await squad(bus)
    await service.consult(indice, [dora])
    await service.start(busca, 'a')
    await expect(service.start(guia, 'b')).rejects.toThrow('Limite de 2')
    const consultSpec = starts.find(isConsult)!
    exits.onExit?.({ runId: consultSpec.runId, taskId: consultSpec.taskId, status: 'succeeded', code: 0, finishedAt: '2026-12-13T10:06:00.000Z' })
    await until(() => service.activeRunCount() === 1)
    await expect(service.start(guia, 'b')).resolves.toMatchObject({ taskId: guia })
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })
})

describe('G3-1 · admissão única: corrida no preparo do worktree', () => {
  it('preparo segurado (sem execução registrada ainda) + consult de 1 com 1 vaga: cabe; o próximo start é recusado', async () => {
    const { bus, service, busca, guia } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })
    const dora = (await createAgent(bus, { name: 'Dora', role: 'developer', mission: 'Consultar.' })).agentId
    const fabio = (await createAgent(bus, { name: 'Fábio', role: 'developer', mission: 'Índice.' })).agentId
    const indice = (await createTask(bus, { title: 'Índice', objective: 'x', acceptanceCriteria: ['ok'], assigneeId: fabio })).taskId
    let open!: () => void
    const wait = new Promise<void>((resolve) => { open = resolve })
    let entered = 0
    hooks.onPrepare = async () => { entered++; await wait }
    const single = service.start(busca, 'a')
    for (let i = 0; i < 200 && !entered; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    await service.consult(indice, [dora])
    await expect(service.start(guia, 'b')).rejects.toThrow('Limite de 2')
    open()
    await single
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })
})

describe('G3-1 · admissão única: proposePlan do Mirante sob o mesmo limite (último FAIL do #27 em 5f732e3, limite 2)', () => {
  const gate = () => { let open!: () => void; const wait = new Promise<void>((resolve) => { open = resolve }); return { wait, open } }
  const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5)) }
  const isPlan = (spec: FakeSpec) => spec.taskId.startsWith('plan:')

  it('par reservado no preparo (2 vagas, 0 runs registradas) → proposePlan é recusado e o Mirante não inicia', async () => {
    const { bus, service, pair } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })
    const held = gate()
    let entered = 0
    hooks.onPrepare = async () => { entered++; await held.wait }
    const batch = service.startBatch(pair)
    await until(() => entered > 0)
    await expect(service.proposePlan('Reorganizar o guia')).rejects.toThrow('Limite de 2 execuções simultâneas')
    held.open()
    await batch
    expect(starts.filter(isPlan)).toHaveLength(0)
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })

  it('proposePlan e start simultâneos com 1 vaga livre: só um entra, nunca 3', async () => {
    const { bus, service, busca, guia } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 2 })
    const held = gate()
    let entered = 0
    hooks.onPrepare = async () => { entered++; await held.wait }
    const first = service.start(busca, 'corrigir a busca')
    await until(() => entered > 0)
    const outcomes = await Promise.allSettled([service.proposePlan('Reorganizar o guia'), service.start(guia, 'revisar o guia')].map((call, index) => { if (index === 1) held.open(); return call }))
    await first
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1)
    expect(service.activeRunCount()).toBe(2)
    await service.shutdown()
  })

  it('proposePlan que falha ao iniciar libera a vaga', async () => {
    const { bus, service, busca, guia } = await setup()
    await configurePolicy(bus, {}, { maxConcurrentExecutions: 1 })
    hooks.onStart = (spec) => { if (isPlan(spec)) throw new Error('provider recusou') }
    await expect(service.proposePlan('Reorganizar o guia')).rejects.toThrow('provider recusou')
    hooks.onStart = undefined
    await service.start(busca, 'corrigir a busca')
    await expect(service.start(guia, 'revisar o guia')).rejects.toThrow('Limite de 1')
    await service.shutdown()
  })
})
