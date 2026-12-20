import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EventBus } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, configureAgent, configureProject, getWorktreeSettings, saveWorktreeInclude } from '../../src/main/command-service'
import { getNotificationPreferences, loadNotificationPreferences, saveNotificationPreferences } from '../../src/main/preferences-store'
import { assembleAgentPrompt } from '../../src/main/prompt-assembler'
import { LEGACY_PROJECT_ID } from '../../src/shared/domain'

function memoryBus() {
  const events: import('../../src/shared/domain').DomainEvent[] = []
  const repo = {
    append: (event: import('../../src/shared/domain').DomainEvent) => { events.push(event) },
    list: (projectId?: string) => projectId ? events.filter((event) => event.projectId === projectId) : [...events],
    getById: (id: string) => events.find((event) => event.id === id)
  }
  return new EventBus(repo as never)
}

describe('Configurações do projeto e do squad (Fase 1)', () => {
  it('configureProject persiste cor, sigla e instruções permanentes e permite limpá-las', async () => {
    const bus = memoryBus()
    await bootstrapProject(bus, { squad: 'example' })

    await configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Mirante Fictício',
      goal: 'Organizar entregas do squad',
      badgeColor: 'violet',
      shortCode: 'mf',
      instructions: 'Rodar npm test antes de concluir.'
    })

    let state = projectEvents(await bus.list(LEGACY_PROJECT_ID))
    expect(state.projects[LEGACY_PROJECT_ID]).toMatchObject({
      name: 'Mirante Fictício',
      goal: 'Organizar entregas do squad',
      badgeColor: 'violet',
      shortCode: 'MF',
      instructions: 'Rodar npm test antes de concluir.'
    })

    await configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Mirante Fictício',
      goal: 'Organizar entregas do squad',
      badgeColor: '',
      shortCode: '',
      instructions: ''
    })

    state = projectEvents(await bus.list(LEGACY_PROJECT_ID))
    expect(state.projects[LEGACY_PROJECT_ID].badgeColor).toBeUndefined()
    expect(state.projects[LEGACY_PROJECT_ID].shortCode).toBeUndefined()
    expect(state.projects[LEGACY_PROJECT_ID].instructions).toBeUndefined()
  })

  it('configureProject rejeita cor inválida ou sigla acima de 3 caracteres', async () => {
    const bus = memoryBus()
    await bootstrapProject(bus, { squad: 'example' })

    await expect(configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Projeto',
      goal: 'Meta',
      badgeColor: 'azul' as never
    })).rejects.toThrow(/Cor do projeto inválida/)

    await expect(configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Projeto',
      goal: 'Meta',
      shortCode: 'ABCD'
    })).rejects.toThrow(/máximo 3 caracteres/)
  })

  it('assembleAgentPrompt injeta instruções permanentes do projeto no contexto do agente', async () => {
    const bus = memoryBus()
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })
    await configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Mirante Fictício',
      goal: 'Meta',
      instructions: 'Nunca alterar arquivos fora de src/.'
    })

    const prompt = await assembleAgentPrompt(bus, LEGACY_PROJECT_ID, 'task-calculator', 'dev', 'Implemente a soma.')
    expect(prompt).toContain('REGRAS E INSTRUÇÕES DO PROJETO:\nNunca alterar arquivos fora de src/.')
  })

  it('configureAgent atualiza nome, missão, provider e modelo e bloqueia agente humano ou em execução', async () => {
    const bus = memoryBus()
    await bootstrapProject(bus, { includeExampleTask: true, squad: 'example' })

    await configureAgent(bus, {
      projectId: LEGACY_PROJECT_ID,
      agentId: 'dev',
      name: 'Dev Frontend',
      mission: 'Focar em componentes acessíveis.',
      provider: 'claude-code',
      model: 'claude-sonnet-4-5'
    })

    let state = projectEvents(await bus.list(LEGACY_PROJECT_ID))
    expect(state.agents.dev).toMatchObject({
      name: 'Dev Frontend',
      mission: 'Focar em componentes acessíveis.',
      runtime: 'claude-code',
      model: 'claude-sonnet-4-5'
    })

    await expect(configureAgent(bus, {
      projectId: LEGACY_PROJECT_ID,
      agentId: 'human',
      name: 'Outro'
    })).rejects.toThrow(/agente humano/)

    await bus.publish({
      id: 'exec-run-1',
      type: 'execution.created',
      projectId: LEGACY_PROJECT_ID,
      actorId: 'maestro',
      correlationId: 'task-calculator',
      occurredAt: '2026-12-17T10:00:00.000Z',
      payload: {
        execution: {
          id: 'exec-1',
          projectId: LEGACY_PROJECT_ID,
          taskId: 'task-calculator',
          kind: 'implementation',
          agentId: 'dev',
          provider: 'claude-code',
          status: 'running',
          attempt: 1
        }
      }
    })

    await expect(configureAgent(bus, {
      projectId: LEGACY_PROJECT_ID,
      agentId: 'dev',
      provider: 'codex-cli'
    })).rejects.toThrow(/execução ativa/)

    // Editar apenas nome/missão enquanto executa continua permitido.
    await configureAgent(bus, {
      projectId: LEGACY_PROJECT_ID,
      agentId: 'dev',
      name: 'Dev UI'
    })
    state = projectEvents(await bus.list(LEGACY_PROJECT_ID))
    expect(state.agents.dev.name).toBe('Dev UI')
  })

  it('salva e lê .worktreeinclude sanitizado no repositório do projeto (Onda 2)', async () => {
    const repoDir = mkdtempSync(join(tmpdir(), 'mirante-wt-include-'))
    try {
      execFileSync('git', ['init', repoDir], { stdio: 'ignore' })
      const bus = memoryBus()
      await bootstrapProject(bus, { squad: 'example' })
      await bus.publish({
        id: 'ws-select-1',
        type: 'project.workspace.selected',
        projectId: LEGACY_PROJECT_ID,
        actorId: 'human',
        correlationId: `project:${LEGACY_PROJECT_ID}`,
        occurredAt: '2026-12-17T10:00:00.000Z',
        payload: { workspacePath: repoDir }
      })

      const saved = await saveWorktreeInclude(bus, ['.env', '../segredo', '*.key', '.env.local', '.env'], LEGACY_PROJECT_ID)
      expect(saved).toEqual(['.env', '.env.local'])

      const settings = await getWorktreeSettings(bus, LEGACY_PROJECT_ID)
      expect(settings.hasGit).toBe(true)
      expect(settings.includeEntries).toEqual(['.env', '.env.local'])
    } finally {
      rmSync(repoDir, { recursive: true, force: true })
    }
  })

  it('persiste e recarrega preferências de notificações em disco (Onda 2)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-prefs-'))
    try {
      const prefsPath = join(dir, 'preferences.json')
      await loadNotificationPreferences(prefsPath)
      expect(getNotificationPreferences()).toEqual({ enabled: true, showBadge: true, mutedProjectIds: [], keepAwake: true })

      await saveNotificationPreferences({ enabled: false, showBadge: false, mutedProjectIds: ['proj-1', 'proj-1'] })
      const reloaded = await loadNotificationPreferences(prefsPath)
      expect(reloaded).toEqual({ enabled: false, showBadge: false, mutedProjectIds: ['proj-1'], keepAwake: true })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('patch nulo ou inválido vindo do IPC não derruba nem altera as preferências', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-prefs-'))
    try {
      await loadNotificationPreferences(join(dir, 'preferences.json'))
      const saved = await saveNotificationPreferences({ enabled: false, showBadge: false, mutedProjectIds: ['proj-1'] })
      for (const patch of [null, undefined, 'texto', 7, [], { enabled: 'sim', showBadge: null, mutedProjectIds: 'proj-2' }]) {
        expect(await saveNotificationPreferences(patch as never)).toEqual(saved)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('gravações concorrentes entram em fila: nenhuma falha, se perde ou inverte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-prefs-'))
    try {
      const prefsPath = join(dir, 'preferences.json')
      await loadNotificationPreferences(prefsPath)
      const results = await Promise.all([
        saveNotificationPreferences({ enabled: false }),
        saveNotificationPreferences({ showBadge: false }),
        ...Array.from({ length: 20 }, (_, index) => saveNotificationPreferences({ mutedProjectIds: [`proj-${index}`] }))
      ])
      expect(results[0]).toEqual({ enabled: false, showBadge: true, mutedProjectIds: [], keepAwake: true })
      expect(results.slice(2).map((item) => item.mutedProjectIds[0])).toEqual(Array.from({ length: 20 }, (_, index) => `proj-${index}`))
      const expected = { enabled: false, showBadge: false, mutedProjectIds: ['proj-19'], keepAwake: true }
      expect(getNotificationPreferences()).toEqual(expected)
      expect(JSON.parse(readFileSync(prefsPath, 'utf8'))).toEqual(expected)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('falha de gravação chega a quem chamou, não muda a memória e não trava a fila', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-prefs-'))
    try {
      const prefsPath = join(dir, 'preferences.json')
      await loadNotificationPreferences(prefsPath)
      mkdirSync(`${prefsPath}.tmp`) // pasta no lugar do temporário: writeFile falha com EISDIR
      await expect(saveNotificationPreferences({ enabled: false })).rejects.toThrow(/EISDIR/)
      expect(getNotificationPreferences().enabled).toBe(true)

      const failing = saveNotificationPreferences({ enabled: false })
      const next = failing.catch(() => rmSync(`${prefsPath}.tmp`, { recursive: true })).then(() => saveNotificationPreferences({ showBadge: false }))
      await expect(failing).rejects.toThrow(/EISDIR/)
      expect(await next).toEqual({ enabled: true, showBadge: false, mutedProjectIds: [], keepAwake: true })
      expect(JSON.parse(readFileSync(prefsPath, 'utf8'))).toEqual({ enabled: true, showBadge: false, mutedProjectIds: [], keepAwake: true })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('configureProject persiste prefixo de commit e autoCleanupWorktree (Onda 3)', async () => {
    const bus = memoryBus()
    await bootstrapProject(bus, { squad: 'example' })

    await configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Mirante Fictício',
      goal: 'Meta',
      commitPrefix: 'feat(squad)',
      autoCleanupWorktree: false
    })

    const state = projectEvents(await bus.list(LEGACY_PROJECT_ID))
    expect(state.projects[LEGACY_PROJECT_ID].commitPrefix).toBe('feat(squad)')
    expect(state.projects[LEGACY_PROJECT_ID].autoCleanupWorktree).toBe(false)

    await expect(configureProject(bus, {
      projectId: LEGACY_PROJECT_ID,
      name: 'Mirante Fictício',
      goal: 'Meta',
      commitPrefix: 'linha1\nlinha2'
    })).rejects.toThrow(/prefixo de commit/i)
  })
})
