import { describe, expect, it } from 'vitest'
import { timelineFor } from '../../src/renderer/src/cerrado/session-model'
import type { DomainEvent, Evidence, Execution, Message } from '../../src/shared/domain'

const at = '2026-01-01T10:00:00.000Z'
const execution = { id: 'run', projectId: 'p', taskId: 't', kind: 'implementation', agentId: 'dev', provider: 'claude-code', status: 'succeeded', attempt: 1, startedAt: at, finishedAt: at } as Execution
const activity = (id: string, payload: Record<string, unknown>) => ({ id, type: 'execution.activity', projectId: 'p', actorId: 'dev', correlationId: 'run', occurredAt: at, payload: { executionId: 'run', agentId: 'dev', taskId: 't', tool: 'shell', target: 'npm', ...payload } }) as DomainEvent
const message = (id: string, body: string) => ({ id, projectId: 'p', taskId: 't', threadId: 't', from: 'dev', to: 'maestro', act: 'inform', body, occurredAt: at }) as Message
const timeline = (input: { messages?: Message[]; events?: DomainEvent[]; evidence?: Evidence[] }) => timelineFor('dev', { messages: [], events: [], evidence: [], executions: [execution], now: Date.parse(at), ...input })
const commands = (items: ReturnType<typeof timeline>) => items.flatMap((item) => item.kind === 'work' ? item.commands : [])

describe('Conversa com execução real', () => {
  it('separa comandos completos e mostra falha como falha', () => {
    expect(commands(timeline({ events: [
      activity('1', { kind: 'tool_finished', command: 'npm run build', status: 'ok' }),
      activity('2', { kind: 'tool_started', command: 'npm run lint' }),
      activity('3', { kind: 'tool_finished', command: 'npm test', status: 'error' })
    ] }))).toEqual([{ text: 'npm run build', ok: true }, { text: 'npm run lint' }, { text: 'npm test', ok: false }])
  })

  it('usa o resultado da evidência e mantém eventos antigos, que só têm o alvo curto', () => {
    const evidence = [{ id: 'e', projectId: 'p', taskId: 't', executionId: 'run', kind: 'test', label: 'Comando executado', command: 'npm test', status: 'ok', createdAt: at }] as Evidence[]
    expect(commands(timeline({ evidence }))).toEqual([{ text: 'npm test', ok: true }])
    expect(commands(timeline({ events: [activity('old', { kind: 'tool_finished', status: 'ok' })] }))).toEqual([{ text: 'npm', ok: true }])
  })

  it('não mostra como fala as linhas de protocolo gravadas por versões antigas', () => {
    const items = timeline({ messages: [message('raw', '{"type":"system","subtype":"hook_started"}'), message('real', 'Corrigi a soma.')] })
    expect(items.filter((item) => item.kind === 'message').map((item) => item.id)).toEqual(['real'])
  })
})
