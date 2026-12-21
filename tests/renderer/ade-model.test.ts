import { describe, expect, it } from 'vitest'
import type { Agent, DomainEvent, Execution, Message, Task } from '../../src/shared/domain'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { projectAttention } from '../../src/renderer/src/project-attention'
import { adeAgentRows, adeSession, adeStateFor, adeStates, boardFor, usageRows } from '../../src/renderer/src/ade-model'

// Fixtures fictícias.
const agent = (id: string, status: string, runtime: Agent['runtime'] = 'codex-cli'): Agent =>
  ({ id, projectId: 'p-ficticio', name: `Agente ${id}`, role: 'developer', runtime, status: status as Agent['status'] })
const activity = (id: string, agentId: string, target: string): DomainEvent =>
  ({ id, type: 'execution.activity', projectId: 'p-ficticio', actorId: agentId, correlationId: id, occurredAt: `2026-12-12T10:00:0${id.slice(-1)}.000Z`, payload: { executionId: `run-${agentId}`, agentId, taskId: 't', kind: 'tool_started', tool: 'shell', target } })
const message = (id: string, from: string, to: string, body: string): Message =>
  ({ id, projectId: 'p-ficticio', taskId: 't', threadId: 't', from, to, act: 'inform', body, occurredAt: '2026-12-12T10:00:00.000Z' })

describe('estado da ADE (item 13 e borda de estado desconhecido)', () => {
  it('mapeia cada status conhecido para um dos quatro estados', () => {
    expect(['working', 'reviewing', 'blocked', 'idle', 'waiting'].map((status) => adeStateFor(status))).toEqual(['working', 'working', 'blocked', 'idle', 'idle'])
  })
  it('status desconhecido de log antigo usa a cor de ocioso e o texto "desconhecido"', () => {
    const state = adeStateFor('hibernando')
    expect(state).toBe('unknown')
    expect(adeStates[state]).toEqual({ label: 'desconhecido', token: 'stateIdle', mark: '–' })
    expect(adeStates[state].token).toBe(adeStates.idle.token)
  })
  it('cada estado conhecido tem cor própria e texto, nunca só cor', () => {
    const known = (['working', 'needs_you', 'blocked', 'idle'] as const).map((state) => adeStates[state])
    // 5c: rótulos vêm de stateMeta; "Trabalhando" passa a "Em execução", como no plano.
    expect(known.map((item) => item.label)).toEqual(['Em execução', 'Aguardando você', 'Bloqueado', 'Ocioso'])
    expect(new Set(known.map((item) => item.token)).size).toBe(4)
  })
})

describe('coluna esquerda (item 3 e borda dos dois "precisa de você")', () => {
  it('mostra dois agentes que precisam de você, os dois, na ordem do G1, antes dos demais', () => {
    const events = createDemoOfficeEvents(12)
    const rows = adeAgentRows(Object.values(projectEvents(events).agents), projectAttention(events))
    expect(rows.slice(0, 2).map((row) => [row.id, row.state, row.reason])).toEqual([
      ['demo-agent-4', 'needs_you', 'aprovação de entrega pendente'],
      ['maestro', 'needs_you', 'plano proposto aguardando decisão']
    ])
    expect(rows.map((row) => row.id)).toEqual(['demo-agent-4', 'maestro', 'demo-agent-6', 'demo-agent-7', 'demo-agent-8', 'demo-agent-9', 'demo-agent-3', 'demo-agent-1', 'demo-agent-2', 'demo-agent-5', 'demo-agent-10', 'demo-agent-11'])
  })
  it('não lista o operador humano nem agentes de outro projeto', () => {
    const rows = adeAgentRows([agent('a', 'idle'), agent('humano', 'idle', 'human'), { ...agent('b', 'idle'), projectId: 'outro' }], {}, 'p-ficticio')
    expect(rows.map((row) => row.id)).toEqual(['a'])
  })
})

describe('sessão no centro (item 4 e borda de troca A→B)', () => {
  const events = [activity('e1', 'A', 'npm test'), activity('e2', 'B', 'git status'), activity('e3', 'A', 'npm run build')]
  const messages = [message('m1', 'A', 'humano', 'pronto para revisão'), message('m2', 'humano', 'B', 'olhe o log')]
  const attention = { A: { reason: 'gate' as const, since: '2026-12-12T10:00:00.000Z', action: 'decide' as const } }
  const rows = adeAgentRows([agent('A', 'working'), agent('B', 'working')], attention)

  it('trocar de A para B não deixa atividade, mensagem nem selo de A', () => {
    const a = adeSession(rows.find((row) => row.id === 'A'), events, messages)!
    const b = adeSession(rows.find((row) => row.id === 'B'), events, messages)!
    expect(a.activity.map((item) => item.text)).toEqual(['Comando começou: npm test', 'Comando começou: npm run build'])
    expect(b).toEqual({
      agent: { id: 'B', name: 'Agente B', runtime: 'codex-cli', state: 'working' },
      activity: [{ id: 'e2', at: '2026-12-12T10:00:02.000Z', text: 'Comando começou: git status' }],
      messages: [{ id: 'm2', at: '2026-12-12T10:00:00.000Z', text: 'Recebeu: olhe o log' }]
    })
  })
})

describe('tarefas à direita (item 5) e quadro da cena (item 12)', () => {
  it('agrupa em Ideias, Em curso, Revisão e Entregue', () => {
    const task = (id: string, status: Task['status']) => ({ id, status }) as Task
    const board = boardFor([task('a', 'queued'), task('b', 'in_progress'), task('c', 'awaiting_human'), task('d', 'completed'), task('e', 'failed'), task('f', 'draft')])
    expect(board.map((column) => [column.title, column.tasks.map((item) => item.id)])).toEqual([
      ['Ideias', ['a', 'f']], ['Em curso', ['b', 'e']], ['Revisão', ['c']], ['Entregue', ['d']]
    ])
  })
})

describe('barra "Uso" (item 7)', () => {
  const execution = (provider: Execution['provider'], usage?: Execution['usage']) => ({ provider, usage }) as Execution
  it('mostra "sem dado" quando não há execução', () => {
    expect(usageRows([])).toEqual([
      { provider: 'codex-cli', label: 'Codex', inputTokens: 'sem dado', outputTokens: 'sem dado', cost: 'sem dado' },
      { provider: 'claude-code', label: 'Claude', inputTokens: 'sem dado', outputTokens: 'sem dado', cost: 'sem dado' },
      { provider: 'cursor-agent', label: 'Cursor', inputTokens: 'sem dado', outputTokens: 'sem dado', cost: 'sem dado' }
    ])
  })
  it('soma só o que o provider informa e nunca mostra custo do Codex, que não o envia', () => {
    const rows = usageRows([
      execution('codex-cli', { outputBytes: 1, outputLines: 1, inputTokens: 1200, outputTokens: 300, estimatedCostUsd: 9 }),
      execution('codex-cli', { outputBytes: 1, outputLines: 1, inputTokens: 800 }),
      execution('claude-code', { outputBytes: 1, outputLines: 1, outputTokens: 50, estimatedCostUsd: 0.125 }),
      execution('cursor-agent', { outputBytes: 1, outputLines: 1, inputTokens: 10, outputTokens: 4, estimatedCostUsd: 99 })
    ])
    expect(rows).toEqual([
      { provider: 'codex-cli', label: 'Codex', inputTokens: '2.000 tokens', outputTokens: '300 tokens', cost: 'sem dado' },
      { provider: 'claude-code', label: 'Claude', inputTokens: 'sem dado', outputTokens: '50 tokens', cost: 'US$ 0.13' },
      { provider: 'cursor-agent', label: 'Cursor', inputTokens: '10 tokens', outputTokens: '4 tokens', cost: 'sem dado' }
    ])
  })
  it('zero reportado continua 0; métrica ausente continua "sem dado"', () => {
    const rows = usageRows([execution('claude-code', { outputBytes: 1, outputLines: 1, inputTokens: 0, estimatedCostUsd: 0 })])
    expect(rows[1]).toEqual({ provider: 'claude-code', label: 'Claude', inputTokens: '0 tokens', outputTokens: 'sem dado', cost: 'US$ 0.00' })
  })
})
