import { describe, expect, it } from 'vitest'
import { agentCommand, createAgentSessionService, type AgentEvent } from '../../src/main/terminal/agent-session'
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

function setup(options: { exists?: (path: string) => boolean; projectId?: string } = {}) {
  const fake = fakeFactory()
  const events: Array<TerminalEvent | AgentEvent> = []
  const kills: Array<[number, NodeJS.Signals]> = []
  const worktrees = [{ id: 'wt-ficticio', path: '/tmp/projeto-ficticio' }]
  let conversation = 0
  const terminal = new TerminalSessions({
    projectId: options.projectId ?? 'projeto-ficticio', spawn: fake.factory,
    publish: (event) => { events.push(event) }, knownWorktrees: () => worktrees,
    exists: options.exists ?? (() => true), sourceEnv: { PATH: '/usr/bin:/bin', HOME: '/home/ficticio', SHELL: '/bin/sh', TEST_SECRET: 'nao-enviar' },
    kill: (pid, signal) => { kills.push([pid, signal]) }, killGraceMs: 10,
    newId: (() => { let id = 0; return () => `sessao-${++id}` })(), now: () => '2026-12-19T12:00:00.000Z'
  })
  const service = createAgentSessionService({
    terminal, projectId: () => options.projectId ?? 'projeto-ficticio',
    worktrees: () => worktrees, exists: options.exists ?? (() => true),
    resolveExecutable: async (agent) => `/opt/ficticio/bin/${agent === 'claude-code' ? 'claude' : 'codex'}`,
    listEvents: async (projectId) => events.filter((event) => event.projectId === projectId) as AgentEvent[],
    newConversationId: () => conversation++ === 0 ? '4a2b73f2-cd31-47da-9c0c-f5e33029e196' : '5b3c84a3-de42-48eb-8d1d-06f4413af2a7', now: () => '2026-12-19T12:00:00.000Z'
  })
  return { service, terminal, fake, events, kills, worktrees }
}

describe('sessões de agente no terminal', () => {
  it('monta os cinco formatos de comando previstos', () => {
    expect(agentCommand('claude-code', { kind: 'new', conversationId: 'uuid' })).toEqual(['--session-id', 'uuid'])
    expect(agentCommand('claude-code', { kind: 'resume', conversationId: 'uuid' })).toEqual(['--resume', 'uuid'])
    expect(agentCommand('codex-cli', { kind: 'new', conversationId: 'uuid' })).toEqual([])
    expect(agentCommand('codex-cli', { kind: 'resume', conversationId: 'uuid' })).toEqual(['resume', 'uuid'])
    expect(agentCommand('codex-cli', { kind: 'resume' })).toEqual(['resume'])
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

  it('permite duas sessões de agente e um shell vivos na mesma pasta', async () => {
    const { service, fake } = setup()
    await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    await service.open({ worktreeId: 'wt-ficticio', agent: 'codex-cli' })
    await service.open({ worktreeId: 'wt-ficticio' })
    expect(fake.spawned.map(({ options }) => [options.command, options.cwd])).toEqual([
      ['/opt/ficticio/bin/claude', '/tmp/projeto-ficticio'],
      ['/opt/ficticio/bin/codex', '/tmp/projeto-ficticio'],
      ['/bin/sh', '/tmp/projeto-ficticio']
    ])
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

  it('isola sessões por projeto e não lista nem retoma sessão de outro projeto', async () => {
    const { service, fake, events } = setup()
    const opened = await service.open({ worktreeId: 'wt-ficticio', agent: 'claude-code' })
    const foreign = events.filter((event) => event.type === 'terminal.opened').map((event) => ({ ...event, projectId: 'outro-projeto' }))
    const isolated = createAgentSessionService({
      terminal: new TerminalSessions({ projectId: 'projeto-ficticio', spawn: fake.factory, publish: () => {}, knownWorktrees: () => [], exists: () => true, sourceEnv: {}, kill: () => {} }),
      projectId: () => 'projeto-ficticio', worktrees: () => [], exists: () => true,
      resolveExecutable: async () => '/opt/ficticio/bin/claude', listEvents: async () => foreign as AgentEvent[]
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
      terminal, projectId: () => 'projeto-ficticio', worktrees: () => [{ id: 'wt-ficticio', path: '/tmp/projeto-ficticio' }], exists: () => true,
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
      resolveExecutable: async () => '/opt/ficticio/bin/claude', listEvents: async () => invalid })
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
})
