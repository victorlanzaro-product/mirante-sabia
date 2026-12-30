import { describe, expect, it } from 'vitest'
import { normalize, resolve } from 'node:path'

const fixturePath = (path: string) => normalize(resolve(path))
import { agentCommand, createAgentSessionService, type AgentEvent } from '../../src/main/terminal/agent-session'
import { claudeStatusSettings } from '../../src/main/terminal/claude-status-hooks'
import { reportClaudeStatus } from '../../src/main/terminal/terminal-service'
import { TerminalSessions, type ShellFactory, type ShellProcess, type ShellSpawnOptions, type TerminalEvent } from '../../src/main/terminal/terminal-sessions'

function fakeFactory() {
  const spawned: Array<{ options: ShellSpawnOptions; emit: (data: string) => void; exit: (code: number) => void; pid: number }> = []
  let pid = 100
  const factory: ShellFactory = (options) => {
    let onData: (data: string) => void = () => {}
    let onExit: (code: number) => void = () => {}
    const record = { options, emit: (data: string) => onData(data), exit: (code: number) => onExit(code), pid: pid++ }
    spawned.push(record)
    const process: ShellProcess = { pid: record.pid, write: () => {}, resize: () => {}, onData: (listener) => { onData = listener }, onExit: (listener) => { onExit = listener } }
    return process
  }
  return { factory, spawned }
}

function setup(options: { exists?: (path: string) => boolean; projectId?: string; statusGateway?: { openStatus(sessionId: string): { token: string; url: string }; closeStatus(sessionId: string): void } } = {}) {
  const fake = fakeFactory()
  const events: Array<TerminalEvent | AgentEvent> = []
  const kills: Array<[number, NodeJS.Signals]> = []
  const worktrees = [{ id: 'wt-ficticio', path: fixturePath('/tmp/projeto-ficticio') }]
  let conversation = 0
  const terminal = new TerminalSessions({
    projectId: options.projectId ?? 'projeto-ficticio', spawn: fake.factory,
    publish: (event) => { events.push(event) }, knownWorktrees: () => worktrees,
    exists: options.exists ?? (() => true), sourceEnv: { PATH: '/usr/bin:/bin', HOME: '/home/ficticio', SHELL: '/bin/sh', TEST_SECRET: 'nao-enviar' },
    kill: (pid, signal) => { kills.push([pid, signal]) }, killGraceMs: 10,
    closeStatus: options.statusGateway ? (sessionId) => options.statusGateway?.closeStatus(sessionId) : undefined,
    newId: (() => { let id = 0; return () => `sessao-${++id}` })(), now: () => '2026-12-19T12:00:00.000Z'
  })
  const service = createAgentSessionService({
    terminal, projectId: () => options.projectId ?? 'projeto-ficticio',
    worktrees: () => worktrees, exists: options.exists ?? (() => true),
    resolveExecutable: async (agent) => fixturePath(`/opt/ficticio/bin/${agent === 'claude-code' ? 'claude' : agent === 'cursor-agent' ? 'agent' : 'codex'}`),
    listEvents: async (projectId) => events.filter((event) => event.projectId === projectId) as AgentEvent[],
    statusGateway: options.statusGateway,
    newConversationId: () => conversation++ === 0 ? '4a2b73f2-cd31-47da-9c0c-f5e33029e196' : '5b3c84a3-de42-48eb-8d1d-06f4413af2a7', now: () => '2026-12-19T12:00:00.000Z'
  })
  return { service, terminal, fake, events, kills, worktrees }
}

const executionId = '11111111-1111-4111-8111-111111111111'
const taskId = '22222222-2222-4222-8222-222222222222'
const projectId = 'projeto-ficticio'
const executionPath = fixturePath('/tmp/projeto-ficticio/tarefas/execucao-ficticia')

function executionEvents(overrides: { execution?: Record<string, unknown>; extra?: Record<string, unknown>[] } = {}): AgentEvent[] {
  const base = {
    id: executionId, projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'claude-code',
    status: 'failed', attempt: 1, isolation: 'git_worktree', workspacePath: executionPath,
    providerThreadId: 'thread-ficticio-123'
  }
  const event = (id: string, type: string, payload: unknown, occurredAt = '2026-12-19T12:00:00.000Z') => ({ id, type, projectId, actorId: 'dev', correlationId: id, occurredAt, payload })
  const events = [
    event('project-created', 'project.created', { project: { id: projectId, name: 'Projeto fictício', goal: 'Teste' } }),
    event('task-created', 'task.created', { task: { id: taskId, projectId, title: 'Tarefa fictícia', objective: 'Teste', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev', status: 'failed', artifactIds: [], executionIds: [], createdAt: '2026-12-19T12:00:00.000Z', updatedAt: '2026-12-19T12:00:00.000Z' } }),
    event('execution-created', 'execution.created', { execution: { ...base, ...overrides.execution } }),
    ...(overrides.extra ?? []).map((payload, index) => event(`execution-created-${index}`, 'execution.created', { execution: payload }, `2026-12-19T12:0${index + 1}:00.000Z`))
  ]
  return events as AgentEvent[]
}

describe('sessões de agente no terminal', () => {
  it('monta os cinco formatos de comando previstos', () => {
    expect(agentCommand('claude-code', { kind: 'new', conversationId: 'uuid' })).toEqual(['--session-id', 'uuid'])
    expect(agentCommand('claude-code', { kind: 'resume', conversationId: 'uuid' })).toEqual(['--resume', 'uuid'])
    expect(agentCommand('codex-cli', { kind: 'new', conversationId: 'uuid' })).toEqual([])
    expect(agentCommand('codex-cli', { kind: 'resume', conversationId: 'uuid' })).toEqual(['resume', 'uuid'])
    expect(agentCommand('codex-cli', { kind: 'resume' })).toEqual(['resume'])
    expect(agentCommand('cursor-agent', { kind: 'new', conversationId: 'uuid' })).toEqual([])
    expect(agentCommand('cursor-agent', { kind: 'resume', conversationId: 'thread-cursor-ficticio' })).toEqual(['--resume', 'thread-cursor-ficticio'])
    expect(agentCommand('claude-code', { kind: 'new', conversationId: 'uuid' }, { settings: '{"hooks":{}}' })).toEqual(['--settings', '{"hooks":{}}', '--session-id', 'uuid'])
    expect(agentCommand('claude-code', { kind: 'resume', conversationId: 'thread' }, { settings: '{"hooks":{}}' })).toEqual(['--settings', '{"hooks":{}}', '--resume', 'thread'])
    expect(agentCommand('codex-cli', { kind: 'new', conversationId: 'uuid' }, { settings: '{"hooks":{}}' })).toEqual([])
  })

  it('recusa campos extras, agente desconhecido e conversationId enviado pelo renderer', async () => {
    const { service, fake } = setup()
    for (const request of [
      { worktreeId: 'wt-ficticio', command: '/bin/sh' },
      { worktreeId: 'wt-ficticio', agent: 'outro' },
      { worktreeId: 'wt-ficticio', agent: 'claude-code', conversationId: '4a2b73f2-cd31-47da-9c0c-f5e33029e196' },
      { resumeSessionId: 'sessao-falsa', path: '/tmp' }
    ]) await expect(service.open(request)).rejects.toThrow()
    expect(fake.spawned).toHaveLength(0)
  })

  it('abre com o modelo do agente da tela, lido do log, e só na ferramenta dele', async () => {
    const { service, fake, events } = setup()
    const add = (id: string, runtime: string, model?: string) => events.push({ id: `criado-${id}`, type: 'agent.created', projectId, actorId: 'human', correlationId: 'c', occurredAt: '2026-12-19T12:00:00.000Z', payload: { agent: { id, projectId, name: id, role: 'developer', runtime, status: 'idle', ...(model ? { model } : {}) } } } as never)
    add('dev-claude', 'claude-code', 'claude-haiku-5-5'); add('dev-codex', 'codex-cli', 'modelo-ficticio'); add('dev-padrao', 'claude-code')
    await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code', agentId: 'dev-claude' })
    await service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli', agentId: 'dev-codex' })
    expect(fake.spawned[0].options.args.slice(0, 2)).toEqual(['--model', 'claude-haiku-5-5'])
    expect(fake.spawned[1].options.args).toEqual(['--model', 'modelo-ficticio'])
    const other = setup()
    other.events.push(...events)
    await other.service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli', agentId: 'dev-claude' })
    await other.service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code', agentId: 'dev-padrao' })
    for (const { options } of other.fake.spawned) expect(options.args).not.toContain('--model')
    expect(agentCommand('claude-code', { kind: 'new', conversationId: 'uuid' }, { model: '--perigoso' })).toEqual(['--session-id', 'uuid'])
    expect(agentCommand('claude-code', { kind: 'resume', conversationId: 'uuid' }, { model: 'claude-haiku-5-5' })).toEqual(['--resume', 'uuid'])
  })

  it('permite duas sessões de agente e um shell vivos na mesma pasta', async () => {
    const { service, fake } = setup()
    await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    await service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli' })
    await service.open({ worktreeId: 'wt-ficticio', agent: 'cursor-agent' })
    await service.open({ worktreeId: 'wt-ficticio' })
    expect(fake.spawned.map(({ options }) => [options.command, options.cwd])).toEqual([
      [fixturePath('/opt/ficticio/bin/claude'), fixturePath('/tmp/projeto-ficticio')],
      [fixturePath('/opt/ficticio/bin/codex'), fixturePath('/tmp/projeto-ficticio')],
      [fixturePath('/opt/ficticio/bin/agent'), fixturePath('/tmp/projeto-ficticio')],
      ['/bin/sh', fixturePath('/tmp/projeto-ficticio')]
    ])
  })

  it('passa settings e token só à sessão Claude, e fecha o endpoint quando ela termina', async () => {
    const statusCalls: string[] = []
    const closes: string[] = []
    const { service, fake } = setup({ statusGateway: {
      openStatus: (sessionId) => { statusCalls.push(sessionId); return { token: 'mirante_hook_' + 'a'.repeat(64), url: `http://127.0.0.1:4567/s/${sessionId}` } },
      closeStatus: (sessionId) => closes.push(sessionId)
    } })
    const claude = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    const claudeSpawn = fake.spawned[0].options
    expect(statusCalls).toEqual([claude.sessionId])
    expect(claudeSpawn.args.slice(0, 3)).toEqual(['--settings', claudeStatusSettings(`http://127.0.0.1:4567/s/${claude.sessionId}`), '--session-id'])
    expect(claudeSpawn.env.MIRANTE_HOOK_TOKEN).toBe('mirante_hook_' + 'a'.repeat(64))
    expect(claudeSpawn.env.TEST_SECRET).toBeUndefined()
    const codex = await service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli' })
    expect(fake.spawned[1].options.args).toEqual([])
    expect(fake.spawned[1].options.env.MIRANTE_HOOK_TOKEN).toBeUndefined()
    fake.spawned[0].exit(0)
    expect(closes).toEqual([claude.sessionId])
    expect(codex.sessionId).not.toBe(claude.sessionId)
  })

  it('reabre os hooks numa sessão Claude retomada e valida o id do provedor', async () => {
    const statusCalls: string[] = []
    const closes: string[] = []
    const { service, terminal, fake } = setup({ statusGateway: {
      openStatus: (sessionId) => { statusCalls.push(sessionId); return { token: 'mirante_hook_' + 'b'.repeat(64), url: `http://127.0.0.1:4567/s/${sessionId}` } },
      closeStatus: (sessionId) => closes.push(sessionId)
    } })
    const first = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    const conversationId = '4a2b73f2-cd31-47da-9c0c-f5e33029e196'
    fake.spawned[0].exit(0)

    const resumed = await service.open({ resumeSessionId: first.sessionId })
    expect(statusCalls).toEqual([first.sessionId, resumed.sessionId])
    expect(fake.spawned[1].options.args).toEqual([
      '--settings', claudeStatusSettings(`http://127.0.0.1:4567/s/${resumed.sessionId}`), '--resume', conversationId
    ])
    expect(fake.spawned[1].options.env.MIRANTE_HOOK_TOKEN).toBe('mirante_hook_' + 'b'.repeat(64))
    expect(terminal.projectForSession(resumed.sessionId)).toBe('projeto-ficticio')
    expect(reportClaudeStatus(terminal, 'projeto-ficticio', resumed.sessionId,
      { hook_event_name: 'UserPromptSubmit', session_id: conversationId })).toBe(true)
    expect(terminal.activityFor(resumed.sessionId)).toMatchObject({ state: 'working' })
    expect(closes).toContain(first.sessionId)
  })

  it('lista o estado da sessão viva e marca encerrada sem expor a saída do terminal', async () => {
    const { service, terminal, fake, events } = setup()
    const opened = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    expect(await service.sessions()).toMatchObject([{ sessionId: opened.sessionId, state: 'running' }])
    expect((await service.sessions())[0]).not.toHaveProperty('activity')

    terminal.reportActivity({ sessionId: opened.sessionId, state: 'waiting', kind: 'permission', source: 'hook', at: '2026-12-19T11:59:00.000Z' })
    expect(await service.sessions()).toMatchObject([{ sessionId: opened.sessionId, activity: 'waiting', waitingKind: 'permission', activitySince: '2026-12-19T11:59:00.000Z' }])
    fake.spawned[0].emit('TEXTO_PRIVADO_FICTICIO')
    fake.spawned[0].exit(0)

    expect(await service.sessions()).toMatchObject([{ sessionId: opened.sessionId, state: 'closed', activity: 'closed', activitySince: '2026-12-19T12:00:00.000Z' }])
    expect(JSON.stringify(events)).not.toContain('TEXTO_PRIVADO_FICTICIO')
  })

  it('retoma a mesma conversa, cria outra sessão quando encerrada e reutiliza a viva', async () => {
    const { service, fake, events } = setup()
    const first = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    const listed = await service.sessions()
    expect(listed[0]).toMatchObject({ sessionId: first.sessionId, state: 'running', canResume: true })
    expect(await service.open({ resumeSessionId: first.sessionId })).toEqual({ sessionId: first.sessionId, reused: true })
    fake.spawned[0].exit(0)
    const resumed = await service.open({ resumeSessionId: first.sessionId })
    expect(resumed.sessionId).not.toBe(first.sessionId)
    expect(fake.spawned[1].options.args).toEqual(['--resume', '4a2b73f2-cd31-47da-9c0c-f5e33029e196'])
    expect(events.filter((event) => event.type === 'terminal.opened').map((event) => (event.payload as { conversationId?: string }).conversationId)).toEqual([
      '4a2b73f2-cd31-47da-9c0c-f5e33029e196', '4a2b73f2-cd31-47da-9c0c-f5e33029e196'
    ])
  })

  it('Codex simulado retoma o ID de execução já registrado e, sem ID, mantém a lista nativa', async () => {
    const { service, terminal, fake, worktrees } = setup()
    worktrees.push({ id: 'wt-execucao-ficticia', path: executionPath })
    const codexHistory = executionEvents({ execution: { provider: 'codex-cli' } })
    const continued = createAgentSessionService({
      terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true,
      resolveExecutable: async () => fixturePath('/opt/ficticio/bin/codex'), listEvents: async () => codexHistory
    })
    await continued.open({ executionId })
    expect(fake.spawned[0].options.args).toEqual(['resume', 'thread-ficticio-123'])
    expect(fake.spawned[0].options.env.MIRANTE_HOOK_TOKEN).toBeUndefined()

    const opened = await service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli' })
    fake.spawned[1].exit(0)
    const resumed = await service.open({ resumeSessionId: opened.sessionId })
    expect(resumed.reused).toBe(false)
    expect(fake.spawned[2].options.args).toEqual(['resume'])
    expect(fake.spawned[2].options.env.MIRANTE_HOOK_TOKEN).toBeUndefined()
  })

  it('isola sessões por projeto e não lista nem retoma sessão de outro projeto', async () => {
    const { service, fake, events } = setup()
    const opened = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    const foreign = events.filter((event) => event.type === 'terminal.opened').map((event) => ({ ...event, projectId: 'outro-projeto' }))
    const isolated = createAgentSessionService({
      terminal: new TerminalSessions({ projectId: 'projeto-ficticio', spawn: fake.factory, publish: () => {}, knownWorktrees: () => [], exists: () => true, sourceEnv: {}, kill: () => {} }),
      projectId: () => 'projeto-ficticio', worktrees: () => [], exists: () => true,
      resolveExecutable: async () => fixturePath('/opt/ficticio/bin/claude'), listEvents: async () => foreign as AgentEvent[]
    })
    expect(await isolated.sessions()).toEqual([])
    await expect(isolated.open({ resumeSessionId: opened.sessionId })).rejects.toThrow()
  })

  it('marca pasta ausente como não retomável', async () => {
    let folderExists = true
    const { service, fake } = setup({ exists: () => folderExists })
    const opened = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    fake.spawned[0].exit(0)
    folderExists = false
    expect(await service.sessions()).toMatchObject([{ sessionId: opened.sessionId, canResume: false, blockReason: 'A pasta de trabalho não existe mais.' }])
  })

  it('marca CLI ausente como não retomável e recusa retomar', async () => {
    const { service, fake, events, terminal } = setup()
    const opened = await service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli' })
    fake.spawned[0].exit(0)
    const unavailable = createAgentSessionService({
      terminal, projectId: () => 'projeto-ficticio', worktrees: () => [{ id: 'wt-ficticio', path: fixturePath('/tmp/projeto-ficticio') }], exists: () => true,
      resolveExecutable: async () => undefined, listEvents: async () => events as AgentEvent[]
    })
    expect(await unavailable.sessions()).toMatchObject([{ sessionId: opened.sessionId, canResume: false, blockReason: 'Codex não encontrado.' }])
    await expect(unavailable.open({ resumeSessionId: opened.sessionId })).rejects.toThrow('Codex não encontrado.')
  })

  it('ignora conversationId inválido no Event Log', async () => {
    const invalid = [{ type: 'terminal.opened', projectId: 'projeto-ficticio', occurredAt: '2026-12-19T12:00:00.000Z', payload: {
      sessionId: 'sessao-invalida', worktreeId: 'wt-ficticio', openedAt: '2026-12-19T12:00:00.000Z', agent: 'claude-code', conversationId: 'nao-e-uuid', path: '/tmp/projeto-ficticio'
    } }] as AgentEvent[]
    const { terminal, worktrees } = setup()
    const service = createAgentSessionService({ terminal, projectId: () => 'projeto-ficticio', worktrees, exists: () => true,
      resolveExecutable: async () => fixturePath('/opt/ficticio/bin/claude'), listEvents: async () => invalid })
    expect(await service.sessions()).toEqual([])
    await expect(service.open({ resumeSessionId: 'sessao-invalida' })).rejects.toThrow('sessão não encontrada neste projeto')
  })

  it('não registra saída do terminal e closeAll encerra shells e agentes', async () => {
    const { service, terminal, fake, events, kills } = setup()
    await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    await service.open({ worktreeId: 'wt-ficticio' })
    fake.spawned[0].emit('SEGREDO_FICTICIO_NA_TELA')
    terminal.closeAll()
    expect(fake.spawned).toHaveLength(2)
    expect(kills).toEqual([[-100, 'SIGTERM'], [-101, 'SIGTERM']])
    expect(events.filter((event) => event.type === 'terminal.opened')).toHaveLength(2)
    expect(JSON.stringify(events)).not.toContain('SEGREDO_FICTICIO_NA_TELA')
  })

  it.each(['failed', 'timed_out', 'cancelled'] as const)('continua no terminal uma implementação %s com a conversa e pasta próprias', async (status) => {
    const { terminal, fake, events, worktrees } = setup()
    worktrees.push({ id: 'wt-execucao-ficticia', path: executionPath })
    const history = executionEvents({ execution: { status } })
    const service = createAgentSessionService({
      terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true,
      resolveExecutable: async () => fixturePath('/Applications/Claude.app/Contents/MacOS/claude'),
      listEvents: async () => history,
      newConversationId: () => '4a2b73f2-cd31-47da-9c0c-f5e33029e196'
    })

    expect(await service.canContinue(executionId)).toEqual({ allowed: true })
    const result = await service.open({ executionId })
    expect(result).toMatchObject({ reused: false })
    expect(fake.spawned[0].options).toMatchObject({
      command: fixturePath('/Applications/Claude.app/Contents/MacOS/claude'),
      args: ['--resume', 'thread-ficticio-123'], cwd: executionPath
    })
    expect(events.filter((event) => event.type === 'terminal.opened')).toMatchObject([
      { payload: { executionId, path: executionPath } }
    ])
    expect(terminal.hasRunningSessionForExecution(executionId)).toBe(true)
  })

  it('abre e retoma a CLI simulada do Cursor com o ID de conversa do provedor', async () => {
    const { terminal, fake, worktrees } = setup()
    worktrees.push({ id: 'wt-execucao-ficticia', path: executionPath })
    const service = createAgentSessionService({
      terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true,
      resolveExecutable: async (agent) => fixturePath(agent === 'cursor-agent' ? '/opt/ficticio/bin/agent' : '/opt/ficticio/bin/claude'),
      listEvents: async () => executionEvents({ execution: { provider: 'cursor-agent' } })
    })
    expect(await service.canContinue(executionId)).toEqual({ allowed: true })
    await service.open({ executionId })
    expect(fake.spawned[0].options).toMatchObject({ command: fixturePath('/opt/ficticio/bin/agent'), args: ['--resume', 'thread-ficticio-123'], cwd: executionPath })
  })

  it.each([
    ['execução concluída', { status: 'succeeded' }],
    ['sem conversa registrada', { providerThreadId: undefined }],
    ['sem pasta própria', { isolation: 'shared' }],
    ['sem pasta registrada', { workspacePath: undefined }],
    ['runtime sem CLI compatível', { provider: 'openai-compatible' }]
  ])('esconde e recusa continuar quando a execução está %s', async (_label, overrides) => {
    const { terminal, fake, worktrees } = setup()
    worktrees.push({ id: 'wt-execucao-ficticia', path: executionPath })
    const service = createAgentSessionService({
      terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true,
      resolveExecutable: async () => fixturePath('/Applications/Claude.app/Contents/MacOS/claude'),
      listEvents: async () => executionEvents({ execution: overrides as Record<string, unknown> })
    })
    expect(await service.canContinue(executionId)).toMatchObject({ allowed: false })
    await expect(service.open({ executionId })).rejects.toThrow()
    expect(fake.spawned).toHaveLength(0)
  })

  it('esconde a retomada para execução antiga, sessão ativa, pasta removida ou execução de outro projeto', async () => {
    const removedPath = fixturePath('/tmp/projeto-ficticio/tarefas/removida')
    const { terminal, fake, worktrees } = setup({ exists: (path) => path !== removedPath })
    worktrees.push({ id: 'wt-execucao-ficticia', path: executionPath }, { id: 'wt-removida', path: removedPath })
    const older = executionEvents({ extra: [{ id: '33333333-3333-4333-8333-333333333333', projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'claude-code', status: 'failed', attempt: 2, isolation: 'git_worktree', workspacePath: executionPath, providerThreadId: 'thread-nova' }] })
    const olderService = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true, resolveExecutable: async () => fixturePath('/opt/claude'), listEvents: async () => older })
    expect(await olderService.canContinue(executionId)).toMatchObject({ allowed: false })

    const active = executionEvents({ extra: [{ id: '33333333-3333-4333-8333-333333333333', projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'claude-code', status: 'running', attempt: 2, isolation: 'git_worktree', workspacePath: executionPath }] })
    const activeService = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true, resolveExecutable: async () => fixturePath('/opt/claude'), listEvents: async () => active })
    expect(await activeService.canContinue(executionId)).toMatchObject({ allowed: false })

    const removedService = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: (path) => path !== removedPath, resolveExecutable: async () => fixturePath('/opt/claude'), listEvents: async () => executionEvents({ execution: { workspacePath: removedPath } }) })
    expect(await removedService.canContinue(executionId)).toMatchObject({ allowed: false })

    const foreignService = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true, resolveExecutable: async () => fixturePath('/opt/claude'), listEvents: async () => executionEvents().map((event) => ({ ...event, projectId: 'outro-projeto' })) })
    expect(await foreignService.canContinue(executionId)).toMatchObject({ allowed: false })
    await expect(foreignService.open({ executionId })).rejects.toThrow()
    const foreignExecutionService = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true, resolveExecutable: async () => fixturePath('/opt/claude'), listEvents: async () => executionEvents().map((event) => event.id === 'execution-created' ? { ...event, projectId: 'outro-projeto' } : event) })
    expect(await foreignExecutionService.canContinue(executionId)).toMatchObject({ allowed: false })
    expect(fake.spawned).toHaveLength(0)
  })

  it('recusa execução mais recente quando outra execução da tarefa segue ativa e quando a CLI está ausente', async () => {
    const { terminal, worktrees } = setup()
    worktrees.push({ id: 'wt-execucao-ficticia', path: executionPath })
    const events = executionEvents()
    const active = { id: '33333333-3333-4333-8333-333333333333', projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'running', attempt: 2, isolation: 'git_worktree', workspacePath: executionPath }
    const activeEvent = { id: 'execution-active', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'execution-active', occurredAt: '2026-12-19T12:01:00.000Z', payload: { execution: active } }
    const activeEvents = [...events.slice(0, 2), activeEvent, events[2]] as AgentEvent[]
    const blocked = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true, resolveExecutable: async () => fixturePath('/opt/codex'), listEvents: async () => activeEvents })
    expect(await blocked.canContinue(executionId)).toMatchObject({ allowed: false, reason: 'A tarefa tem uma execução ativa.' })

    const missing = createAgentSessionService({ terminal, projectId: () => projectId, worktrees: () => worktrees, exists: () => true, resolveExecutable: async () => undefined, listEvents: async () => events })
    expect(await missing.canContinue(executionId)).toMatchObject({ allowed: false, reason: 'Claude Code não encontrado.' })
  })

  it('recusa campo path enviado pelo renderer ao continuar uma execução', async () => {
    const { service, fake } = setup()
    await expect(service.open({ executionId, path: '/tmp/pasta-atacante' })).rejects.toThrow()
    expect(fake.spawned).toHaveLength(0)
  })
})
