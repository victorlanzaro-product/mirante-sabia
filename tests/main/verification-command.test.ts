import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createAgent, createConnection, setVerificationCommand } from '../../src/main/command-service'
import { recordWorkspaceSelection } from '../../src/main/orchestration-service'
import { commandMatchesVerification, isVerificationCommand, parseVerificationCommands } from '../../src/shared/verification-command'

const projectId = 'project-calculator'

describe('comando de verificação do projeto', () => {
  it('aceita um ou mais comandos simples separados por quebra de linha e recusa encadeamento, curinga e expansão', () => {
    for (const command of ['npm test', 'npm run test:unit', 'npx vitest run', './gradlew test', 'npm test\nnpm run typecheck', 'npm test\nnpm run typecheck\nnpm run lint\nnpm run build\n./gradlew check']) {
      expect(isVerificationCommand(command), command).toBe(true)
    }
    expect(parseVerificationCommands('npm test')).toEqual(['npm test'])
    expect(parseVerificationCommands('npm test\nnpm run typecheck')).toEqual(['npm test', 'npm run typecheck'])
    for (const command of [
      '',
      ' npm test',
      'npm test ',
      'npm  test',
      'npm test && rm -rf x',
      'npm test; ls',
      'npm *',
      'npm test) Bash(*',
      'echo $HOME',
      'echo $(whoami)',
      'echo `ls`',
      'npm test | cat',
      'npm test > x',
      'npm test\n',
      '\nnpm test',
      'npm test\n\nnpm run typecheck',
      'npm test\r\nnpm run typecheck',
      'npm test\n npm run typecheck',
      'npm test\nnpm run typecheck && ls',
      'a\nb\nc\nd\ne\nf',
      'a'.repeat(201),
      'a'.repeat(401)
    ]) {
      expect(isVerificationCommand(command), command).toBe(false)
      expect(parseVerificationCommands(command), command).toEqual([])
    }
    for (const invalid of [undefined, null, 42, {}, ['npm test']]) {
      expect(parseVerificationCommands(invalid)).toEqual([])
    }
  })

  it('começa vazio, só muda por decisão humana, pode ser retirado e não passa para outra pasta', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const current = async () => projectEvents(await bus.list(projectId)).projects[projectId].verificationCommand
    await expect(setVerificationCommand(bus, 'npm test')).rejects.toThrow('Escolha um workspace')
    await recordWorkspaceSelection(bus, '/workspace')
    expect(await current()).toBeUndefined()
    await expect(setVerificationCommand(bus, 'npm test; ls')).rejects.toThrow('comando único')
    await setVerificationCommand(bus, 'npm test')
    expect(await current()).toBe('npm test')
    expect((await bus.list(projectId)).at(-1)).toMatchObject({ type: 'project.verification.changed', actorId: 'human' })
    await recordWorkspaceSelection(bus, '/workspace')
    expect(await current()).toBe('npm test')
    await recordWorkspaceSelection(bus, '/outra-pasta')
    expect(await current()).toBeUndefined()
    await setVerificationCommand(bus, 'npm test')
    await setVerificationCommand(bus, '')
    expect(await current()).toBeUndefined()
  })

  it('entrada que não é texto dá erro e não retira a permissão em silêncio', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await recordWorkspaceSelection(bus, '/workspace')
    await setVerificationCommand(bus, 'npm test')
    const current = async () => projectEvents(await bus.list(projectId)).projects[projectId].verificationCommand
    for (const invalid of [undefined, null, 42, { command: 'npm test' }, ['npm test']]) {
      await expect(setVerificationCommand(bus, invalid as never), String(invalid)).rejects.toThrow('texto')
      expect(await current()).toBe('npm test')
    }
    await setVerificationCommand(bus, '   ')
    expect(await current()).toBeUndefined()
  })
})

describe('rota de revisão', () => {
  it('ligar um Reviewer também leva a decisão dele até a pessoa', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const dev = await createAgent(bus, { name: 'Dev', role: 'developer', mission: 'Implementar.' })
    const reviewer = await createAgent(bus, { name: 'Reviewer', role: 'reviewer', mission: 'Conferir.' })
    await createConnection(bus, { sourceId: dev.agentId, targetId: reviewer.agentId, kind: 'reviews' })
    await createConnection(bus, { sourceId: dev.agentId, targetId: reviewer.agentId, kind: 'reviews' })
    const routes = (await bus.list(projectId)).filter((event) => event.type === 'connection.created' && (event.payload as { connection: { sourceId: string } }).connection.sourceId === reviewer.agentId)
    expect(routes).toHaveLength(1)
    expect(routes[0].payload).toMatchObject({ connection: { targetId: 'human', kind: 'approves' } })
  })
})

describe('commandMatchesVerification', () => {
  it('matches by token boundary, including shell-wrapped commands, and rejects look-alikes', () => {
    expect(commandMatchesVerification('npm test', 'npm test')).toBe(true)
    expect(commandMatchesVerification("/bin/zsh -lc 'npm test'", 'npm test')).toBe(true)
    expect(commandMatchesVerification('cd app && npm test --silent', 'npm test')).toBe(true)
    expect(commandMatchesVerification('npm test:e2e', 'npm test')).toBe(false)
    expect(commandMatchesVerification('npm testing', 'npm test')).toBe(false)
    expect(commandMatchesVerification('npm run typecheck', 'npm test')).toBe(false)
  })
})
