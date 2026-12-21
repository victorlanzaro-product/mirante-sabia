import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_PREFERENCES_STORAGE_KEY, DEFAULT_APP_PREFERENCES, loadAppPreferences, normalizeAppPreferences, saveAppPreferences } from '../../src/renderer/src/app-preferences'
import { conversationTabForSelection, isTaskExecutionActive, taskForAgentSelection, warnsBeforeSending } from '../../src/renderer/src/conversation-mode'

describe('preferência de conversa com agentes', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('abre Chat para uma pessoa agente e Terminal quando essa preferência está salva', () => {
    expect(conversationTabForSelection('chat', false)).toBe('chat')
    expect(conversationTabForSelection('terminal', false)).toBe('terminal')
  })

  it('mantém a conversa do Mirante no Chat em qualquer preferência', () => {
    expect(conversationTabForSelection('chat', true)).toBe('chat')
    expect(conversationTabForSelection('terminal', true)).toBe('chat')
  })

  it('usa Chat para instalações antigas sem essa preferência', () => {
    const { conversationMode: _conversationMode, ...legacy } = DEFAULT_APP_PREFERENCES
    expect(normalizeAppPreferences(legacy).conversationMode).toBe('chat')
  })

  it('persiste e restaura a preferência sem depender da sessão atual', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value)
    } })
    const preferences = { ...DEFAULT_APP_PREFERENCES, conversationMode: 'terminal' as const }
    saveAppPreferences(preferences)
    expect(values.get(APP_PREFERENCES_STORAGE_KEY)).toContain('"conversationMode":"terminal"')
    expect(loadAppPreferences().conversationMode).toBe('terminal')
  })

  it('abre na ADE quando a vista salva não existe mais', () => {
    const values = new Map([[APP_PREFERENCES_STORAGE_KEY, JSON.stringify({ ...DEFAULT_APP_PREFERENCES, defaultView: 'split' })]])
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => values.get(key) ?? null } })
    expect(loadAppPreferences().defaultView).toBe('ade')
  })

  it('mostra o aviso antes de enviar no Chat enquanto o agente trabalha', () => {
    expect(warnsBeforeSending(false, true)).toBe(true)
    expect(warnsBeforeSending(false, false)).toBe(false)
    expect(warnsBeforeSending(true, true)).toBe(false)
  })

  it('ao abrir um agente ocupado seleciona a tarefa ativa quando não há pedido pendente', () => {
    const tasks = [
      { id: 'task-active', assigneeId: 'agent-a', status: 'in_progress' as const },
      { id: 'task-other', assigneeId: 'agent-a', status: 'queued' as const }
    ]
    const executions = [{ agentId: 'agent-a', taskId: 'task-active', status: 'running' as const }]

    expect(taskForAgentSelection('agent-a', undefined, tasks, executions)).toBe('task-active')
  })

  it('preserva o pedido pendente e distingue execução na tarefa selecionada da execução em outra tarefa', () => {
    const tasks = [
      { id: 'task-active', assigneeId: 'agent-a', status: 'in_progress' as const },
      { id: 'task-other', assigneeId: 'agent-a', status: 'queued' as const }
    ]
    const executions = [{ agentId: 'agent-a', taskId: 'task-active', status: 'running' as const }]

    expect(taskForAgentSelection('agent-a', 'task-other', tasks, executions)).toBe('task-other')
    expect(isTaskExecutionActive('agent-a', 'task-active', executions)).toBe(true)
    expect(isTaskExecutionActive('agent-a', 'task-other', executions)).toBe(false)
  })
})
