// P2 · Projeção operacional única. Replay de eventos FICTÍCIOS (projeto "p-ficticio",
// agentes "lia", "caio", "maestro"); nenhum dado real.
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import type { DomainEvent, TaskStatus } from '../../src/shared/domain'
import { adeAgentRows, boardFor } from '../../src/renderer/src/ade-model'
import { nextRequest, requestQueue } from '../../src/renderer/src/next-request'
import { countersText, NO_SIGNAL_MS, projectOperational, type OperationalOptions } from '../../src/renderer/src/operational-projection'
import { stateMeta, type OperationalState } from '../../src/renderer/src/operational-state-meta'
import { palette } from '../../src/renderer/src/palette'
import { projectAttention } from '../../src/renderer/src/project-attention'

const P = 'p-ficticio'
const at = (n: number) => `2026-12-14T10:00:${String(n).padStart(2, '0')}.000Z`
const T0 = Date.parse(at(0))
let seq = 0
const event = (n: number, type: DomainEvent['type'], actorId: string, payload: unknown): DomainEvent =>
  ({ id: `ev-${type}-${++seq}`, type, actorId, payload: payload as Record<string, unknown>, projectId: P, correlationId: 'c', occurredAt: at(n) })
const agent = (id: string, status = 'idle', role = 'developer', runtime = 'codex-cli') =>
  event(0, 'agent.created', 'human', { agent: { id, projectId: P, name: `Nome ${id}`, role, runtime, status } })
const task = (id: string, assigneeId: string, status: TaskStatus = 'in_progress', n = 1) =>
  event(n, 'task.created', 'human', { task: { id, projectId: P, title: `Tarefa ${id}`, objective: id, acceptanceCriteria: [], dependencyIds: [], assigneeId, status, artifactIds: [], executionIds: [], createdAt: at(n), updatedAt: at(n) } })
const execution = (n: number, id: string, agentId: string, taskId: string, status: string, kind = 'implementation', extra: Record<string, unknown> = {}) =>
  event(n, 'execution.created', agentId, { execution: { id, projectId: P, taskId, kind, agentId, provider: 'codex-cli', status, attempt: 1, ...extra } })
const failed = (n: number, id: string, agentId: string, taskId: string, status: 'failed' | 'timed_out' = 'failed') =>
  execution(n, id, agentId, taskId, status, 'implementation', { finishedAt: at(n), error: 'erro fictício' })
const gate = (n: number, id: string, taskId: string) =>
  event(n, 'approval.requested', 'human', { approval: { id, projectId: P, taskId, executionId: `run-${id}`, status: 'pending', requestedBy: 'human', requestedAt: at(n) } })
const plan = (n: number, id: string, actor = 'maestro') =>
  event(n, 'plan.proposed', actor, { plan: { id, projectId: P, goal: 'fictício', summary: 'fictício', specialists: [], tasks: [], status: 'proposed', createdAt: at(n) } })
const refusal = (n: number, id: string, agentId: string, reason: string) =>
  event(n, 'policy.evaluated', agentId, { decision: { id, projectId: P, action: 'implementation', effect: 'deny', allowed: false, actorId: agentId, resourceId: agentId, reason, occurredAt: at(n) } })
const blockedBy = (n: number, agentId: string, reason?: string) => event(n, 'agent.status.changed', 'human', { agentId, status: 'blocked', ...(reason ? { reason } : {}) })
const activity = (n: number, agentId: string, executionId: string) =>
  event(n, 'execution.activity', agentId, { executionId, agentId, taskId: 't', kind: 'tool_started', tool: 'shell', target: 'npm test', actionCount: 1 })

const run = (events: DomainEvent[], options: Partial<OperationalOptions> = {}) => projectOperational(projectEvents(events), { now: T0 + 10_000, projectId: P, ...options })
const stateOf = (events: DomainEvent[], id: string, options: Partial<OperationalOptions> = {}) => run(events, options).agents.find((item) => item.id === id)!

describe('P2 · estado operacional por agente, um rótulo por caso', () => {
  const cases: Array<[OperationalState, DomainEvent[], string]> = [
    ['running', [agent('lia', 'working'), task('t', 'lia'), execution(2, 'r1', 'lia', 't', 'running', 'implementation', { startedAt: at(2) })], 'trabalhando: Tarefa t'],
    ['reviewing', [agent('lia', 'reviewing'), task('t', 'lia', 'in_review'), execution(2, 'r1', 'lia', 't', 'running', 'review', { startedAt: at(2) })], 'revisando: Tarefa t'],
    ['delivery_ready', [agent('lia'), task('t', 'lia', 'awaiting_human'), gate(3, 'ap1', 't')], 'entrega pronta para sua aprovação'],
    ['plan_pending', [agent('maestro', 'idle', 'maestro'), plan(3, 'pl1')], 'plano proposto aguardando decisão'],
    ['blocked', [agent('lia'), blockedBy(3, 'lia', 'dependência fictícia')], 'bloqueado: dependência fictícia'],
    ['failed', [agent('lia'), task('t', 'lia'), failed(3, 'r1', 'lia', 't')], 'execução falhou'],
    ['idle', [agent('lia', 'idle')], 'ocioso']
  ]
  it.each(cases)('%s', (state, events, reason) => {
    const agentState = stateOf(events, events[0].type === 'agent.created' ? ((events[0].payload as { agent: { id: string } }).agent.id) : 'lia')
    expect(agentState).toMatchObject({ state, reason })
    expect(stateMeta[state].label).toBeTruthy()
  })

  it('unknown: status fora do vocabulário vira "desconhecido", nunca "ocioso"', () => {
    const projection = projectEvents([agent('lia')])
    const state = { ...projection, agents: { lia: { ...projection.agents.lia, status: 'hibernando' as never } } }
    expect(projectOperational(state, { now: T0, projectId: P }).agents[0]).toMatchObject({ state: 'unknown', reason: 'status desconhecido: hibernando' })
  })

  it('blocked sem motivo registrado não inventa motivo e não vira pedido', () => {
    const result = run([agent('lia'), blockedBy(3, 'lia')])
    expect(result.agents[0]).toMatchObject({ state: 'blocked', reason: 'bloqueado sem motivo registrado', requestIds: [] })
    expect(result.requests).toEqual([])
  })

  it('timed_out também é "falhou", com motivo "execução expirou"', () => {
    expect(stateOf([agent('lia'), task('t', 'lia'), failed(3, 'r1', 'lia', 't', 'timed_out')], 'lia')).toMatchObject({ state: 'failed', reason: 'execução expirou' })
  })
})

describe('P2 · sem sinal da ferramenta com now injetado', () => {
  const base = [agent('lia', 'working'), task('t', 'lia'), execution(2, 'r1', 'lia', 't', 'running', 'implementation', { startedAt: at(2) })]
  it('o mesmo log é "trabalhando" antes do limite e "sem sinal" depois', () => {
    expect(stateOf(base, 'lia', { now: T0 + 2_000 + NO_SIGNAL_MS }).state).toBe('running')
    expect(stateOf(base, 'lia', { now: T0 + 2_000 + NO_SIGNAL_MS + 1 })).toMatchObject({ state: 'no_signal', reason: 'sem sinal da ferramenta há 2 min', executionId: 'r1' })
    expect(stateOf(base, 'lia', { now: T0 + 2_000 + 10 * 60_000 }).reason).toBe('sem sinal da ferramenta há 10 min')
  })
  it('atividade recente do agente mantém "trabalhando"', () => {
    const later = { ...activity(0, 'lia', 'r1'), occurredAt: new Date(T0 + 200_000).toISOString() }
    expect(stateOf([...base, later], 'lia', { now: T0 + 250_000 }).state).toBe('running')
    expect(stateOf([...base, later], 'lia', { now: T0 + 200_000 + NO_SIGNAL_MS + 1 }).state).toBe('no_signal')
  })
  it('execução enfileirada não vira "sem sinal": ainda não começou', () => {
    expect(stateOf([agent('lia', 'working'), task('t', 'lia'), execution(2, 'r1', 'lia', 't', 'queued')], 'lia', { now: T0 + 60 * 60_000 })).toMatchObject({ state: 'running', reason: 'iniciando: Tarefa t' })
  })
})

describe('P2 · vários pedidos do mesmo agente', () => {
  it('dois pedidos da Lia (entrega pronta + falha) viram dois itens, mais antigo primeiro', () => {
    const events = [agent('lia'), agent('caio'), task('t1', 'lia', 'awaiting_human'), task('t2', 'lia'), task('t3', 'caio'), failed(3, 'r-lia', 'lia', 't2'), gate(5, 'ap-lia', 't1'), gate(4, 'ap-caio', 't3')]
    const result = run(events)
    expect(result.requests.map((item) => [item.agentId, item.kind, item.targetId])).toEqual([
      ['lia', 'failure', 'r-lia'], ['caio', 'delivery_approval', 'ap-caio'], ['lia', 'delivery_approval', 'ap-lia']
    ])
    const lia = result.agents.find((item) => item.id === 'lia')!
    expect(lia).toMatchObject({ state: 'delivery_ready', requestIds: ['execution:r-lia', 'approval:ap-lia'] })
    expect(result.requests[0].target).toEqual({ type: 'execution', executionId: 'r-lia' })
    expect(result.requests[2].target).toEqual({ type: 'approval', approvalId: 'ap-lia' })
    // A forma legada continua com um por agente: o principal.
    expect(projectAttention(events).lia).toMatchObject({ reason: 'gate', approvalId: 'ap-lia' })
  })

  it('duas aprovações do mesmo agente: as duas na fila, nenhuma perdida', () => {
    const events = [agent('lia'), task('t1', 'lia', 'awaiting_human'), task('t2', 'lia', 'awaiting_human'), gate(4, 'ap-b', 't2'), gate(3, 'ap-a', 't1')]
    expect(run(events).requests.map((item) => item.targetId)).toEqual(['ap-a', 'ap-b'])
    expect(run(events).counters.awaitingYou).toBe(2)
  })

  it('Mirante com plano pendente E entrega pronta ao mesmo tempo: dois pedidos, estado pela prioridade', () => {
    const events = [agent('maestro', 'idle', 'maestro'), task('tm', 'maestro', 'awaiting_human'), plan(3, 'pl-1'), gate(4, 'ap-m', 'tm')]
    const result = run(events)
    expect(result.requests.map((item) => [item.kind, item.target])).toEqual([
      ['plan', { type: 'plan', planId: 'pl-1' }], ['delivery_approval', { type: 'approval', approvalId: 'ap-m' }]
    ])
    expect(result.agents[0]).toMatchObject({ state: 'delivery_ready', requestIds: ['plan:pl-1', 'approval:ap-m'] })
  })

  it('a ordem é estável: mesmo log, mesma fila, inclusive com empate de horário', () => {
    const events = [agent('lia'), agent('caio'), task('t1', 'lia', 'awaiting_human'), task('t2', 'caio', 'awaiting_human'), gate(4, 'ap-2', 't2'), gate(4, 'ap-1', 't1')]
    const first = run(events).requests.map((item) => item.id)
    expect(first).toEqual(['approval:ap-2', 'approval:ap-1']) // empate em since: caio antes de lia
    expect(run([...events].reverse().sort((a, b) => (a.type === 'agent.created' ? -1 : b.type === 'agent.created' ? 1 : 0))).requests.map((item) => item.id)).toEqual(first)
  })
})

describe('F4 · sessões do terminal esperando a pessoa', () => {
  const opened = (sessionId = 'sessao-ficticia', agentName: 'claude-code' | 'codex-cli' = 'claude-code') =>
    event(1, 'terminal.opened', 'user', { sessionId, worktreeId: 'wt-ficticio', openedAt: at(1), agent: agentName })
  const activity = (n: number, state: string, kind?: string, sessionId = 'sessao-ficticia') =>
    event(n, 'terminal.activity.changed', 'user', { sessionId, worktreeId: 'wt-ficticio', state, ...(kind ? { kind } : {}), at: at(n) })

  it('waiting vira um pedido estável que abre a sessão, com o motivo e provider conhecidos', () => {
    const repeated = activity(3, 'waiting', 'permission')
    repeated.payload = { ...(repeated.payload as Record<string, unknown>), at: at(2) }
    const result = run([opened(), activity(2, 'waiting', 'permission'), repeated])
    expect(result.requests).toHaveLength(1)
    expect(result.requests[0]).toMatchObject({
      id: 'session:sessao-ficticia:2026-12-14T10:00:02.000Z', kind: 'session', reason: 'session_waiting',
      agentId: 'session:sessao-ficticia', target: { type: 'session', sessionId: 'sessao-ficticia' },
      label: 'Claude Code quer permissão para continuar',
      needsYou: { action: 'open_session', sessionId: 'sessao-ficticia' }
    })
    expect(result.counters.awaitingYou).toBe(1)
    expect(projectAttention([opened(), activity(2, 'waiting', 'question')])['session:sessao-ficticia']).toMatchObject({ reason: 'session_waiting', detail: 'Claude Code fez uma pergunta' })
    expect(requestQueue(adeAgentRows([], {}, P, result)).map((item) => item.request?.target)).toEqual([{ type: 'session', sessionId: 'sessao-ficticia', agent: 'claude-code' }])
  })

  it.each(['working', 'turn_done', 'closed'])("some quando a sessão deixa de esperar: %s", (state) => {
    expect(run([opened(), activity(2, 'waiting', 'question'), activity(3, state)]).requests).toEqual([])
  })

  it('um fechamento posterior também remove o pedido, mesmo com último activity=waiting', () => {
    const closed = event(3, 'terminal.closed', 'system', { sessionId: 'sessao-ficticia', worktreeId: 'wt-ficticio', closedAt: at(3), exitCode: 0, reason: 'exited' })
    expect(run([opened(), activity(2, 'waiting', 'auth'), closed]).requests).toEqual([])
  })

  it('sinal legado waiting sem kind projeta com um rótulo genérico e sem erro', () => {
    expect(run([opened('sessao-ficticia', 'codex-cli'), activity(2, 'waiting')]).requests[0]).toMatchObject({
      label: 'Codex espera você', kind: 'session', targetId: 'sessao-ficticia'
    })
  })

  it('só conta sessões abertas do projeto ativo', () => {
    const otherOpen = { ...opened(), id: 'other-open', projectId: 'p-outro' }
    const otherWait = { ...activity(2, 'waiting'), id: 'other-wait', projectId: 'p-outro' }
    expect(run([otherOpen, otherWait]).requests).toEqual([])
    expect(run([activity(2, 'waiting')]).requests).toEqual([])
  })
})

describe('P2 · F8 sobre a fila por pedido', () => {
  it('F8 visita os dois pedidos da Lia antes de voltar ao primeiro; sem projeção, a fila legada segue um por agente', () => {
    const events = [agent('lia'), agent('caio'), task('t1', 'lia', 'awaiting_human'), task('t2', 'lia'), task('t3', 'caio', 'awaiting_human'), failed(3, 'r-lia', 'lia', 't2'), gate(4, 'ap-caio', 't3'), gate(5, 'ap-lia', 't1')]
    const agents = Object.values(projectEvents(events).agents)
    const queue = requestQueue(adeAgentRows(agents, projectAttention(events), P, run(events)))
    const visited: string[] = []
    let current: { key: string; order: string[] } | undefined
    for (let index = 0; index < 4; index += 1) {
      const step = nextRequest(queue, false, current)
      if (step.kind !== 'item') throw new Error('fila vazia')
      visited.push(`${step.item.agentId}:${step.item.request?.targetId}:${step.index + 1}/${step.total}`)
      current = { key: step.item.key, order: step.order }
    }
    expect(visited).toEqual(['lia:r-lia:1/3', 'caio:ap-caio:2/3', 'lia:ap-lia:3/3', 'lia:r-lia:1/3'])
    expect(requestQueue(adeAgentRows(agents, projectAttention(events), P)).map((item) => item.agentId)).toEqual(['caio', 'lia'])
  })
})

describe('P2 · bloqueio com evidência: perfil ausente ≠ indisponível ≠ sem login', () => {
  const withRefusal = (reason: string) => [agent('lia'), refusal(3, 'd1', 'lia', reason)]
  it('perfil ausente vira "sem perfil declarado", nunca "sem login", mesmo com a detecção dizendo sem login', () => {
    const result = run(withRefusal('Sem perfil para codex-cli: Selecione o perfil Codex pessoal'), { providerDetection: { 'codex-cli': { state: 'signed_out' } } })
    expect(result.requests[0]).toMatchObject({ reason: 'missing_profile', block: 'missing_profile', label: 'sem perfil declarado', target: { type: 'policy_decision', decisionId: 'd1' } })
    expect(result.agents[0]).toMatchObject({ state: 'blocked', reason: 'sem perfil declarado' })
  })
  it('recusa genérica (texto que o Main grava hoje) é "ferramenta indisponível"', () => {
    const result = run(withRefusal('Provider codex-cli indisponível neste computador.'))
    expect(result.requests[0]).toMatchObject({ reason: 'provider_unavailable', block: 'provider_unavailable', label: 'ferramenta indisponível' })
  })
  it('"sem login" só com evidência: detecção do J1 signed_out', () => {
    const result = run(withRefusal('Provider codex-cli indisponível neste computador.'), { providerDetection: { 'codex-cli': { state: 'signed_out' } } })
    expect(result.requests[0]).toMatchObject({ block: 'not_logged_in', label: 'sem login' })
    expect(result.agents[0].reason).toBe('sem login')
  })
  it('"sem login" só com evidência: motivo registrado inequívoco', () => {
    expect(run(withRefusal('Codex CLI sem login ativo.')).requests[0]).toMatchObject({ reason: 'provider_unavailable', block: 'not_logged_in', label: 'sem login' })
  })
  it('detecção de outro provider não contamina; detecção "missing" vira "ferramenta não encontrada"', () => {
    expect(run(withRefusal('Provider codex-cli indisponível neste computador.'), { providerDetection: { 'claude-code': { state: 'signed_out' } } }).requests[0].label).toBe('ferramenta indisponível')
    expect(run(withRefusal('Provider codex-cli indisponível neste computador.'), { providerDetection: { 'codex-cli': { state: 'missing' } } }).requests[0].label).toBe('ferramenta não encontrada')
  })
})

describe('P2 · quadro e contadores', () => {
  const statuses: TaskStatus[] = ['draft', 'queued', 'in_progress', 'failed', 'in_review', 'awaiting_human', 'completed']
  const tasks = statuses.map((status) => task(`t-${status}`, 'lia', status))

  it('Revisando fica só com in_review; awaiting_human tem coluna própria "Esperando você"', () => {
    const board = run([agent('lia'), ...tasks]).board
    expect(board.map((column) => [column.id, column.title, column.tasks.map((item) => item.status)])).toEqual([
      ['ideas', 'Na fila', ['draft', 'queued']], ['doing', 'Trabalhando', ['in_progress', 'failed']], ['review', 'Revisando', ['in_review']],
      ['awaiting', 'Esperando você', ['awaiting_human']], ['done', 'Entregue', ['completed']]
    ])
  })

  it('boardFor (legado, quatro colunas) deriva do quadro operacional e dobra "Entrega pronta" em Revisão', () => {
    const legacy = boardFor(Object.values(projectEvents([agent('lia'), ...tasks]).tasks))
    expect(legacy.map((column) => [column.id, column.tasks.map((item) => item.status)])).toEqual([
      ['ideas', ['draft', 'queued']], ['doing', ['in_progress', 'failed']], ['review', ['in_review', 'awaiting_human']], ['done', ['completed']]
    ])
  })

  it('contadores iguais entre lista, fila e rodapé', () => {
    const events = [
      agent('lia', 'working'), agent('caio', 'reviewing'), agent('rui'), agent('bia'), agent('maestro', 'idle', 'maestro'), agent('human', 'idle', 'human', 'human'),
      task('t1', 'lia'), task('t2', 'caio', 'in_review'), task('t3', 'rui', 'awaiting_human'), task('tm', 'maestro', 'awaiting_human'),
      execution(2, 'r1', 'lia', 't1', 'running', 'implementation', { startedAt: at(2) }), execution(2, 'r2', 'caio', 't2', 'running', 'review', { startedAt: at(2) }),
      gate(3, 'ap-rui', 't3'), failed(4, 'r-rui', 'rui', 't3'), refusal(5, 'd-bia', 'bia', 'Provider codex-cli indisponível neste computador.'),
      plan(6, 'pl'), gate(7, 'ap-m', 'tm')
    ]
    const projection = run(events)
    const state = projectEvents(events)
    const rows = adeAgentRows(Object.values(state.agents), projectAttention(events), P, projection)
    const queue = requestQueue(rows)

    expect(projection.counters).toEqual({ agents: 5, running: 1, reviewing: 1, awaitingYou: 5, blocked: 1 })
    // lista
    expect(rows).toHaveLength(projection.counters.agents)
    expect(rows.filter((row) => row.operational?.state === 'running')).toHaveLength(projection.counters.running)
    expect(rows.filter((row) => row.operational?.state === 'reviewing')).toHaveLength(projection.counters.reviewing)
    expect(rows.filter((row) => row.operational?.state === 'blocked')).toHaveLength(projection.counters.blocked)
    expect(rows.reduce((total, row) => total + (row.requests?.length ?? 0), 0)).toBe(projection.counters.awaitingYou)
    // fila
    expect(queue).toHaveLength(projection.counters.awaitingYou)
    expect(new Set(queue.map((item) => item.key)).size).toBe(queue.length)
    expect(queue.map((item) => item.request?.id)).toEqual(projection.requests.map((item) => item.id))
    // rodapé
    expect(countersText(projection.counters)).toBe('5 agentes · 1 trabalhando · 1 revisando · 5 esperando você')
  })

  it('o humano e agentes de outro projeto ficam fora de tudo', () => {
    const other = { ...event(0, 'agent.created', 'human', { agent: { id: 'fora', projectId: 'outro-ficticio', name: 'Fora', role: 'developer', runtime: 'codex-cli', status: 'working' } }), projectId: 'outro-ficticio' }
    const result = run([agent('lia'), agent('op', 'idle', 'human', 'human'), other])
    expect(result.agents.map((item) => item.id)).toEqual(['lia'])
    expect(result.counters.agents).toBe(1)
  })
})

describe('P2 · stateMeta', () => {
  it('cada estado tem rótulo PT-BR, ícone, token existente na paleta e variável CSS do Cerrado', () => {
    const states: OperationalState[] = ['running', 'reviewing', 'delivery_ready', 'plan_pending', 'needs_you', 'blocked', 'failed', 'no_signal', 'idle', 'unknown']
    expect(Object.keys(stateMeta).sort()).toEqual([...states].sort())
    for (const state of states) {
      expect(palette[stateMeta[state].token]).toMatch(/^#[0-9a-f]{6}$/)
      expect(stateMeta[state].cssVar).toMatch(/^--color-state-/)
    }
    expect(states.map((state) => stateMeta[state].icon)).toEqual(['▶', '◆', '⏱', '⏱', '⏱', '⛔', '✕', '?', '–', '?'])
    expect(new Set(states.map((state) => stateMeta[state].label)).size).toBe(states.length)
  })
})

describe('pedido para executar o Dev (modo "sempre pedir aprovação")', () => {
  const policy = (mode: 'allow' | 'ask' | 'deny') =>
    event(0, 'policy.configured', 'human', { policy: { id: `policy:${P}`, projectId: P, rules: { planning: 'allow', consultation: 'allow', implementation: mode, batch_dispatch: mode, integration: mode, plan_apply: mode }, limits: {}, updatedAt: at(0) } })

  it('tarefa devolvida pela revisão diz por que voltou', () => {
    const review = (approved: boolean) => event(5, 'review.completed', 'rev', { taskId: 't', reviewExecutionId: 'r', subjectExecutionId: 'd', approved, notes: 'Fixture' })
    const label = (approved: boolean) => run([agent('lia'), policy('ask'), task('t', 'lia', 'queued', 3), review(approved)]).requests.find((item) => item.kind === 'start_task')?.label
    expect(label(false)).toBe('precisa refazer: a revisão pediu ajustes')
  })

  it('tarefa na fila com aprovação humana vira pedido, contado e alcançável pela fila e pelo F8', () => {
    const events = [agent('lia'), policy('ask'), task('t', 'lia', 'queued', 3)]
    const result = run(events)
    expect(result.requests).toHaveLength(1)
    expect(result.requests[0]).toMatchObject({ kind: 'start_task', reason: 'ready_to_run', agentId: 'lia', taskId: 't', target: { type: 'task', taskId: 't' }, label: 'tem uma tarefa pronta para começar', needsYou: { action: 'start_dev', taskId: 't' } })
    expect(result.counters.awaitingYou).toBe(1)
    expect(result.agents[0]).toMatchObject({ state: 'needs_you', taskId: 't', requestIds: ['task:t'] })
    expect(projectAttention(events).lia).toMatchObject({ reason: 'ready_to_run', action: 'start_dev', taskId: 't' })
  })

  it('sem política gravada vale o padrão do app (pedir aprovação)', () => {
    expect(run([agent('lia'), task('t', 'lia', 'queued', 3)]).requests.map((item) => item.kind)).toEqual(['start_task'])
  })

  it('no modo autônomo não gera pedido', () => {
    const result = run([agent('lia'), policy('allow'), task('t', 'lia', 'queued', 3)])
    expect(result.requests).toEqual([])
    expect(result.counters.awaitingYou).toBe(0)
  })

  it('política que nega a implementação não vira pedido ao humano', () => {
    expect(run([agent('lia'), policy('deny'), task('t', 'lia', 'queued', 3)]).requests).toEqual([])
  })

  it('tarefa com dependência ainda não aprovada não é pedida', () => {
    const blocked = event(4, 'task.created', 'human', { task: { id: 'u', projectId: P, title: 'U', objective: 'u', acceptanceCriteria: [], dependencyIds: ['t'], assigneeId: 'lia', status: 'queued', artifactIds: [], executionIds: [], createdAt: at(4), updatedAt: at(4) } })
    const result = run([agent('lia'), policy('ask'), task('t', 'lia', 'in_progress', 3), blocked])
    expect(result.requests).toEqual([])
  })

  it('outros status (rascunho, em curso) não geram o pedido', () => {
    expect(run([agent('lia'), policy('ask'), task('d', 'lia', 'draft', 3), task('i', 'lia', 'in_progress', 4)]).requests).toEqual([])
  })
})

describe('pedido de correção de CI no PR', () => {
  const sha = 'a'.repeat(40)
  const failedPr = () => [
    agent('lia'), task('entrega', 'lia'),
    execution(2, 'run-pr', 'lia', 'entrega', 'succeeded', 'implementation', { commitSha: sha }),
    event(3, 'execution.pull_request.opened', 'human', { executionId: 'run-pr', taskId: 'entrega', pullRequest: { url: 'https://github.com/ficticio/app/pull/12', number: 12, branch: 'mirante/entrega', baseBranch: 'main', state: 'open', openedAt: at(3), headSha: sha } }),
    event(4, 'execution.pull_request.checked', 'system', { executionId: 'run-pr', taskId: 'entrega', checks: { sha, state: 'failed', failed: [{ name: 'npm test' }, { name: 'typecheck' }], checkedAt: at(4) } })
  ] as DomainEvent[]

  it('cria um pedido estável por SHA para PR aberto com CI falho', () => {
    const result = run(failedPr())
    const request = result.requests.find((item) => item.kind === 'ci_fix')
    expect(request).toMatchObject({
      id: `ci:run-pr:${sha}`, kind: 'ci_fix', reason: 'ci_failed', agentId: 'lia', taskId: 'entrega', targetId: `run-pr:${sha}`,
      target: { type: 'ci_fix', executionId: 'run-pr', sha }, label: 'CI do PR #12 falhou',
      detail: 'npm test, typecheck', needsYou: { action: 'start_ci_fix', executionId: 'run-pr', taskId: 'entrega' }
    })
    expect(result.counters.awaitingYou).toBe(1)
    expect(projectAttention(failedPr()).lia).toMatchObject({ reason: 'ci_failed', action: 'start_ci_fix' })
  })

  it('não pede correção com CI pendente ou PR fechado e esconde enquanto existe correção para o mesmo SHA', () => {
    const events = failedPr()
    const pending = events.map((item) => item.id === events.at(-1)!.id ? { ...item, payload: { executionId: 'run-pr', taskId: 'entrega', checks: { sha, state: 'pending', failed: [], checkedAt: at(4) } } } : item)
    expect(run(pending).requests.some((item) => item.kind === 'ci_fix')).toBe(false)
    const closed = failedPr().map((item) => item.type === 'execution.pull_request.opened' ? { ...item, payload: { ...item.payload, pullRequest: { ...(item.payload.pullRequest as object), state: 'closed' } } } : item)
    expect(run(closed).requests.some((item) => item.kind === 'ci_fix')).toBe(false)
    for (const status of ['queued', 'awaiting_human', 'completed'] as const) {
      const correction = event(5, 'task.created', 'human', { task: { id: `fix-${status}`, projectId: P, title: 'Corrigir CI', objective: 'fictício', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'lia', ciFix: { executionId: 'run-pr', sha }, status, artifactIds: [], executionIds: [], createdAt: at(5), updatedAt: at(5) } })
      expect(run([...failedPr(), correction]).requests.some((item) => item.kind === 'ci_fix')).toBe(false)
    }
    const failedCorrection = event(5, 'task.created', 'human', { task: { id: 'fix-falhou', projectId: P, title: 'Corrigir CI', objective: 'fictício', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'lia', ciFix: { executionId: 'run-pr', sha }, status: 'failed', artifactIds: [], executionIds: [], createdAt: at(5), updatedAt: at(5) } })
    expect(run([...failedPr(), failedCorrection]).requests.filter((item) => item.kind === 'ci_fix')).toHaveLength(1)
    const newSha = 'b'.repeat(40)
    const nextFailure = event(6, 'execution.pull_request.checked', 'system', { executionId: 'run-pr', taskId: 'entrega', checks: { sha: newSha, state: 'failed', failed: [{ name: 'npm test' }], checkedAt: at(6) } })
    expect(run([...failedPr(), failedCorrection, nextFailure]).requests.find((item) => item.kind === 'ci_fix')).toMatchObject({ id: `ci:run-pr:${newSha}` })
  })
})

it.each(['expired','deny','allow_once'])('pedido de permissão até %s',decision=>{
  const events=[agent('lia'),event(1,'permission.requested','lia',{request:{projectId:P,agentId:'lia',id:'r',status:'pending',requestedAt:at(1)}})]
  expect(run(events).requests).toMatchObject([{kind:'permission',label:'quer rodar um comando',target:{type:'permission',requestId:'r'}}])
  expect(run(events).counters.awaitingYou).toBe(1)
  expect(run([...events,event(2,'permission.decided','human',{requestId:'r',decision})]).counters.awaitingYou).toBe(0)
})

it('PR aberto sai da fila, e PR fechado ou mergeado sem integração permanece nela',()=>{
  const events=[agent('lia'),task('t','lia','in_review'),execution(1,'run-a','lia','t','succeeded','implementation',{isolation:'git_worktree',commitSha:'abc'}),event(2,'approval.requested','human',{approval:{id:'a',taskId:'t',executionId:'run-a',status:'pending',requestedBy:'maestro'}}),event(2,'approval.granted','human',{approvalId:'a',taskId:'t',executionId:'run-a'})]
  for(const state of ['open','merged','closed']){
    const pr=event(3,'execution.pull_request.opened','human',{executionId:'run-a',pullRequest:{state,number:12,url:'https://github.com/ficticio/app/pull/12'}})
    expect(run([...events,pr]).awaitingIntegrationTaskIds).toEqual(state==='open'?[]:['t'])
  }
})
