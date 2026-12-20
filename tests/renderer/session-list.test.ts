import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AgentSessionItem, SessionAgent } from '../../src/shared/domain'
import { SessionList } from '../../src/renderer/src/SessionList'
import { defaultSessionWorktreeId, lastSessionAgent, rememberSessionAgent, sessionRows, sessionTabIndex } from '../../src/renderer/src/session-list-model'
import { TerminalController, type TerminalBridge, type TerminalPhase } from '../../src/renderer/src/terminal-controller'

const session = (patch: Partial<AgentSessionItem> & Pick<AgentSessionItem, 'sessionId' | 'agent' | 'state'>): AgentSessionItem => ({
  worktreeId: 'wt-ficticio', folder: '/projeto-ficticio/entrega', openedAt: '2026-12-19T12:00:00.000Z', canResume: true, ...patch
})

describe('lista de sessões', () => {
  it('monta título, detalhe e ação para sessão viva, encerrada, bloqueada e Codex', () => {
    const rows = sessionRows([
      session({ sessionId: 'viva', agent: 'claude-code', state: 'running' }),
      session({ sessionId: 'encerrada', agent: 'claude-code', state: 'closed' }),
      session({ sessionId: 'bloqueada', agent: 'claude-code', state: 'closed', canResume: false, blockReason: 'Claude Code não encontrado.' }),
      session({ sessionId: 'codex', agent: 'codex-cli', state: 'closed' })
    ])
    expect(rows[0]).toMatchObject({ id: 'viva', title: 'Claude Code · entrega', action: 'Abrir' })
    expect(rows[1]).toMatchObject({ id: 'encerrada', action: 'Retomar' })
    expect(rows[1].detail).toContain('19/12/2026')
    expect(rows[2]).toMatchObject({ action: 'Retomar', disabled: 'Claude Code não encontrado.' })
    expect(rows[3]).toMatchObject({ title: 'Codex · entrega', detail: 'Escolha a conversa na lista do Codex' })
  })

  it('o cartão começa com agente e pasta já escolhidos e avisa quando usa a pasta do projeto', () => {
    const html = renderToStaticMarkup(createElement(SessionList, {
      items: [], worktrees: [{ id: 'wt-projeto', path: '/projeto-ficticio', sessionId: null }],
      selectedWorktreeId: 'wt-projeto', agent: 'codex-cli' as SessionAgent, newSessionOpen: true,
      projectPath: '/projeto-ficticio', starting: false, demo: false,
      onSelectWorktree: () => {}, onSelectAgent: () => {}, onNewSession: () => {}, onStart: () => {}, onOpenSession: () => {}
    }))
    expect(html).toContain('<option value="codex-cli" selected="">Codex</option>')
    expect(html).toContain('<option value="wt-projeto" selected="">Pasta do projeto</option>')
    expect(html).toContain('O agente vai alterar a pasta do projeto diretamente.')
    expect(html).toContain('Começar')
  })

  it('não oferece nova sessão na demonstração', () => {
    const html = renderToStaticMarkup(createElement(SessionList, {
      items: [], worktrees: [], selectedWorktreeId: '', agent: 'claude-code' as SessionAgent,
      newSessionOpen: false, projectPath: undefined, starting: false, demo: true,
      onSelectWorktree: () => {}, onSelectAgent: () => {}, onNewSession: () => {}, onStart: () => {}, onOpenSession: () => {}
    }))
    expect(html).not.toContain('Nova sessão')
    expect(html).not.toContain('Começar')
  })

  it('lembra o último agente só nesta aba', () => {
    let saved = ''
    const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value } }
    expect(lastSessionAgent(storage)).toBe('claude-code')
    rememberSessionAgent('codex-cli', storage)
    expect(lastSessionAgent(storage)).toBe('codex-cli')
  })

  it('prefere a pasta do projeto como escolha inicial e usa a pasta atual se ela não aparecer', () => {
    const folders = [{ id: 'wt-projeto', path: '/projeto-ficticio', sessionId: null }, { id: 'wt-entrega', path: '/projeto-ficticio/entrega', sessionId: null }]
    expect(defaultSessionWorktreeId(folders, '/projeto-ficticio', 'wt-entrega')).toBe('wt-projeto')
    expect(defaultSessionWorktreeId(folders.slice(1), '/projeto-ficticio', 'wt-entrega')).toBe('wt-entrega')
  })

  it('move pelas sessões com setas, Home e End', () => {
    expect(sessionTabIndex('ArrowRight', 2, 3)).toBe(0)
    expect(sessionTabIndex('ArrowLeft', 0, 3)).toBe(2)
    expect(sessionTabIndex('Home', 1, 3)).toBe(0)
    expect(sessionTabIndex('End', 1, 3)).toBe(2)
    expect(sessionTabIndex('Enter', 1, 3)).toBeUndefined()
  })
})

describe('TerminalController.connectTo', () => {
  it('troca de sessão sem duplicar a saída nem manter a assinatura anterior', () => {
    const calls: string[] = []
    const listeners = new Map<string, (data: string) => void>()
    const bridge = {
      worktrees: async () => [], sessions: async () => [], open: async () => ({ sessionId: 'shell', reused: false }),
      input: async () => {}, resize: async () => {}, close: async () => {}, status: async () => ({ state: 'running' as const }),
      subscribe: (id: string, listener: (data: string) => void) => { calls.push(id); listeners.set(id, listener); return () => { listeners.delete(id) } }
    } as TerminalBridge
    const output: string[] = []
    const changes: TerminalPhase[] = []
    const controller = new TerminalController(bridge, 'wt-ficticio', { write: (data) => output.push(data), clear: () => output.splice(0) }, (phase) => changes.push(phase))
    controller.connectTo('claude-1')
    listeners.get('claude-1')?.('SAIDA_A')
    controller.connectTo('codex-1')
    listeners.get('claude-1')?.('NAO_DEVE_APARECER')
    listeners.get('codex-1')?.('SAIDA_B')
    expect(output).toEqual(['SAIDA_B'])
    expect(calls).toEqual(['claude-1', 'codex-1'])
    expect(changes.at(-1)).toEqual({ phase: 'open', sessionId: 'codex-1' })
    controller.detach()
  })
})
