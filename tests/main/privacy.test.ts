import { describe, expect, it, vi } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createTask } from '../../src/main/command-service'
import { MAX_REPORT_URL_BYTES, createFeedbackService, type FeedbackDependencies } from '../../src/main/feedback-service'
import { deleteProjectHistory } from '../../src/main/history-service'
import { registerPrivacyIpc } from '../../src/main/privacy-ipc'
import { MAX_REPORT_CHARS } from '../../src/shared/privacy'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

// Projeto e relatos fictícios.
const projectId = 'project-calculator'
const setupProject = async () => {
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus, { squad: 'example' })
  const { taskId } = await createTask(bus, { title: 'Tarefa fictícia', objective: 'Ajustar botão', acceptanceCriteria: ['ok'] })
  return { bus, taskId, state: async () => projectEvents(await bus.list(projectId)) }
}

describe('apagar histórico do projeto', () => {
  it('some com as tarefas e mantém o projeto e os agentes', async () => {
    const { bus, state } = await setupProject()
    const before = await state()
    expect(Object.keys(before.tasks)).toHaveLength(1)
    await expect(deleteProjectHistory(bus, projectId, () => false)).resolves.toEqual({ ok: true, oldCopies: [] })
    const after = await state()
    expect(after.tasks).toEqual({})
    expect(after.project).toEqual(before.project)
    expect(Object.keys(after.agents)).toEqual(Object.keys(before.agents))
  })

  it('não apaga nada enquanto há trabalho em andamento', async () => {
    const { bus, taskId } = await setupProject()
    const before = await bus.list(projectId)
    await expect(deleteProjectHistory(bus, projectId, (id) => id === projectId)).resolves.toEqual({ ok: false, reason: 'busy' })
    await expect(bus.list(projectId)).resolves.toEqual(before)

    await bus.publish({ id: 'run', type: 'execution.created', projectId, actorId: 'system', correlationId: 'run', occurredAt: '2026-12-25T12:00:00.000Z', payload: { execution: { id: 'run', projectId, taskId, agentId: 'dev', provider: 'codex-cli', status: 'running', attempt: 1 } } })
    await expect(deleteProjectHistory(bus, projectId, () => false)).resolves.toEqual({ ok: false, reason: 'busy' })
    await expect(bus.list(projectId)).resolves.toHaveLength(before.length + 1)
  })
})

const feedback = (overrides: Partial<FeedbackDependencies> = {}) => {
  const openExternal = vi.fn(async (_url: string) => {})
  const copy = vi.fn()
  return { openExternal, copy, service: createFeedbackService({ appVersion: '0.1.0', platform: 'darwin', systemVersion: '26.1', openExternal, copy, ...overrides }) }
}
const report = (text: string, extra = {}) => ({ kind: 'problem', text, includeVersions: false, language: 'pt-BR', ...extra })
const sentText = (url: string) => new URL(url).searchParams.get('relato')

describe('relato pelo app', () => {
  it('só abre com clique, e o que sai é exatamente o texto preparado', async () => {
    const { service, openExternal, copy } = feedback()
    const prepared = service.prepare(report('Cliquei em "aprovar" & a tela parou.\nAção: 100% #travada + nada', { includeVersions: true }))
    expect(prepared.text).toBe('[Problema] Cliquei em "aprovar" & a tela parou.\nAção: 100% #travada + nada\n\nMirante 0.1.0 · macOS 26.1')
    expect(openExternal).not.toHaveBeenCalled()

    await expect(service.open(prepared.id)).resolves.toEqual({ textIncluded: true })
    const url = new URL(openExternal.mock.calls[0][0])
    expect(url.origin + url.pathname).toBe('https://github.com/victorlanzaro-product/mirante-sabia/issues/new')
    expect([...url.searchParams]).toEqual([['template', 'relato.yml'], ['relato', prepared.text]])
    expect(copy).not.toHaveBeenCalled()
  })

  it('sem marcar a versão, ela não aparece; em inglês o rótulo muda', () => {
    const { service } = feedback()
    expect(service.prepare(report('Uma sugestão', { kind: 'idea' })).text).toBe('[Ideia] Uma sugestão')
    expect(service.prepare(report('A suggestion', { kind: 'idea', language: 'en' })).text).toBe('[Idea] A suggestion')
  })

  it('esconde o que parece senha antes de mostrar e de enviar', async () => {
    const { service, openExternal } = feedback()
    const prepared = service.prepare(report('Falhou com API_KEY=valor-ficticio-123 na tela'))
    expect(prepared.maskedCount).toBe(1)
    expect(prepared.text).toContain('[trecho escondido]')
    expect(prepared.text).not.toContain('valor-ficticio-123')
    await service.open(prepared.id)
    expect(sentText(openExternal.mock.calls[0][0])).toBe(prepared.text)
  })

  it('esconde a senha escrita em frase, e só o que está na tela sai', async () => {
    const { service, openExternal } = feedback()
    const prepared = service.prepare(report('A tela de senha travou. Minha senha é batata'))
    expect(prepared).toMatchObject({ text: '[Problema] A tela de senha travou. Minha senha é [trecho escondido]', maskedCount: 1 })
    await service.open(prepared.id)
    expect(sentText(openExternal.mock.calls[0][0])).toBe(prepared.text)
  })

  it('texto que não cabe no endereço é copiado inteiro, nunca cortado', async () => {
    const { service, openExternal, copy } = feedback()
    const prepared = service.prepare(report('ã'.repeat(MAX_REPORT_CHARS)))
    await expect(service.open(prepared.id)).resolves.toEqual({ textIncluded: false })
    expect(copy).toHaveBeenCalledExactlyOnceWith(prepared.text)
    expect(sentText(openExternal.mock.calls[0][0])).toBeNull()
    const common = service.prepare(report('a tela parou '.repeat(150)))
    await expect(service.open(common.id)).resolves.toEqual({ textIncluded: true })
    expect(Buffer.byteLength(openExternal.mock.calls[1][0])).toBeLessThanOrEqual(MAX_REPORT_URL_BYTES)
  })

  it('clique duplo abre uma página só; depois, "Abrir de novo" abre outra', async () => {
    let now = 0
    const { service, openExternal } = feedback({ now: () => now })
    const { id } = service.prepare(report('Travou'))
    await Promise.all([service.open(id), service.open(id)])
    expect(openExternal).toHaveBeenCalledTimes(1)
    now = 2_000
    await service.open(id)
    expect(openExternal).toHaveBeenCalledTimes(2)
  })

  it('se o navegador não abre, tentar de novo vale na hora', async () => {
    const openExternal = vi.fn(async (_url: string) => {}).mockRejectedValueOnce(new Error('sem navegador'))
    const { service } = feedback({ openExternal, now: () => 0 })
    const { id } = service.prepare(report('Travou'))
    await expect(service.open(id)).rejects.toThrow('sem navegador')
    await expect(service.open(id)).resolves.toEqual({ textIncluded: true })
  })

  it('recusa relato vazio, longo demais, de tipo desconhecido ou que não é o da tela', async () => {
    const { service, openExternal } = feedback()
    for (const input of [undefined, report('  \n '), report('a'.repeat(MAX_REPORT_CHARS + 1)), report('ok', { kind: 'outro' })]) expect(() => service.prepare(input)).toThrow()
    const old = service.prepare(report('primeiro'))
    service.prepare(report('segundo'))
    await expect(service.open(old.id)).rejects.toThrow()
    await expect(service.open(undefined)).rejects.toThrow()
    expect(openExternal).not.toHaveBeenCalled()
  })
})

describe('canais de privacidade', () => {
  const setup = async (openPath = async () => '') => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
    const openExternal = vi.fn(async (_url: string) => {})
    const { bus } = await setupProject()
    const onDeleted = vi.fn()
    registerPrivacyIpc({ handle: (channel, handler) => { handlers.set(channel, handler as never) } }, {
      bus, onDeleted, isWorking: () => false, feedback: feedback().service, dataFolder: '/ficticio/dados', openPath, openExternal,
      projectId: (value) => { if (value !== projectId) throw new Error('Outro projeto.'); return projectId }
    })
    return { bus, onDeleted, openExternal, call: (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args) }
  }

  it('abre só as regras de ferramentas conhecidas', async () => {
    const { call, openExternal } = await setup()
    await call('mirante:privacy:open-rules', 'claude-code')
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://www.anthropic.com/legal/privacy')
    for (const provider of ['toString', 'https://exemplo.test', undefined]) await expect(call('mirante:privacy:open-rules', provider)).rejects.toThrow()
    expect(openExternal).toHaveBeenCalledTimes(1)
  })

  it('avisa quando a pasta não abre', async () => {
    const openPath = vi.fn(async (_path?: string) => '')
    await (await setup(openPath)).call('mirante:privacy:open-data-folder')
    expect(openPath).toHaveBeenCalledWith('/ficticio/dados')
    await expect((await setup(async () => 'sem permissão')).call('mirante:privacy:open-data-folder')).rejects.toThrow('sem permissão')
  })

  it('não apaga o histórico de um projeto que não é o da tela', async () => {
    const { bus, onDeleted, call } = await setup()
    const before = await bus.list(projectId)
    await expect(call('mirante:privacy:delete-history', 'outro')).rejects.toThrow('Outro projeto.')
    await expect(bus.list(projectId)).resolves.toEqual(before)
    expect(onDeleted).not.toHaveBeenCalled()
    await expect(call('mirante:privacy:delete-history', projectId)).resolves.toEqual({ ok: true, oldCopies: [] })
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith(projectId)
  })
})
