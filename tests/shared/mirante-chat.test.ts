import { describe, expect, it } from 'vitest'
import { AGENT_SUGGESTION_IDS, actionProtocolInstructions, miranteActionLabel, parseMiranteReply, sanitizeMiranteActions, visibleReplyText } from '../../src/shared/mirante-chat'
import { AGENT_SUGGESTIONS } from '../../src/renderer/src/agent-suggestions'
import { projectEvents } from '../../src/core/projector'
import type { DomainEvent } from '../../src/shared/domain'

const fence = (json: string) => '```mirante-actions\n' + json + '\n```'

describe('protocolo de botões de ação do Mirante', () => {
  it('separa o texto dos botões e valida cada ação contra a lista fechada', () => {
    const raw = `Você ainda não tem agentes. Que tal começar por um desenvolvedor?\n\n${fence('{"actions":[{"type":"create_agent","suggestion":"desenvolvedor"},{"type":"open_office"}]}')}`
    expect(parseMiranteReply(raw)).toEqual({
      text: 'Você ainda não tem agentes. Que tal começar por um desenvolvedor?',
      actions: [{ type: 'create_agent', suggestion: 'desenvolvedor' }, { type: 'open_office' }]
    })
  })

  it('ignora ação desconhecida, malformada, repetida e a troca de ferramenta vinda do modelo', () => {
    const actions = sanitizeMiranteActions([
      { type: 'delete_project' }, 'open_office', null, { type: 'propose_plan' }, { type: 'propose_plan', goal: '   ' },
      { type: 'switch_tool', provider: 'codex-cli' }, { type: 'create_agent', suggestion: 'hacker' },
      { type: 'open_settings' }, { type: 'open_settings' }, { type: 'propose_plan', goal: ' Criar   login ' }
    ])
    expect(actions).toEqual([{ type: 'create_agent' }, { type: 'open_settings' }, { type: 'propose_plan', goal: 'Criar login' }])
  })

  it('aceita a troca de ferramenta só quando o próprio app oferece', () => {
    expect(sanitizeMiranteActions([{ type: 'switch_tool', provider: 'claude-code' }], { allowSystem: true })).toEqual([{ type: 'switch_tool', provider: 'claude-code' }])
    expect(sanitizeMiranteActions([{ type: 'switch_tool', provider: 'outra' }], { allowSystem: true })).toEqual([])
  })

  it('JSON inválido não gera botão e o bloco some do texto', () => {
    expect(parseMiranteReply(`Oi.\n${fence('{"actions": [ {"type": "open_office"')}`)).toEqual({ text: 'Oi.', actions: [] })
    expect(parseMiranteReply('Sem bloco nenhum.')).toEqual({ text: 'Sem bloco nenhum.', actions: [] })
  })

  it('limita a quantidade de botões e o tamanho do objetivo', () => {
    const many = Array.from({ length: 9 }, (_, index) => ({ type: 'propose_plan', goal: `Objetivo ${index}` }))
    expect(sanitizeMiranteActions(many)).toHaveLength(4)
    const [plan] = sanitizeMiranteActions([{ type: 'propose_plan', goal: 'x'.repeat(900) }])
    expect(plan).toEqual({ type: 'propose_plan', goal: 'x'.repeat(500) })
  })

  it('enquanto a resposta chega, esconde o bloco mesmo pela metade', () => {
    expect(visibleReplyText('Vamos lá.\n```mirante-actions\n{"actions":[')).toBe('Vamos lá.')
    expect(visibleReplyText('Vamos lá.\n```mira')).toBe('Vamos lá.')
    expect(visibleReplyText('Código: `x`')).toBe('Código: `x`')
  })

  it('rótulos dos botões vêm do app, não do modelo', () => {
    expect(miranteActionLabel({ type: 'create_agent', suggestion: 'revisor' }, (id) => AGENT_SUGGESTIONS.find((item) => item.id === id)?.name)).toBe('Criar agente: Revisor de código')
    expect(miranteActionLabel({ type: 'switch_tool', provider: 'codex-cli' })).toBe('Usar o Codex')
    expect(miranteActionLabel({ type: 'propose_plan', goal: 'qualquer' })).toBe('Propor um plano')
    expect(sanitizeMiranteActions([{ type: 'quick_task', goal: ' Ajustar  texto ' }, { type: 'quick_task' }])).toEqual([{ type: 'quick_task', goal: 'Ajustar texto' }])
    expect(miranteActionLabel({ type: 'quick_task', goal: 'qualquer' })).toBe('Fazer no Rápido')
  })

  it('os ids aceitos são exatamente as sugestões do catálogo e aparecem nas instruções', () => {
    expect([...AGENT_SUGGESTION_IDS].sort()).toEqual(AGENT_SUGGESTIONS.map((item) => item.id).sort())
    for (const id of AGENT_SUGGESTION_IDS) expect(actionProtocolInstructions()).toContain(id)
  })

  it('o projetor guarda botões validados e a resposta que falhou sem texto', () => {
    const base = { projectId: 'p', actorId: 'maestro', correlationId: 'c', occurredAt: '2026-01-01T00:00:00.000Z', type: 'message.sent' as const }
    const events: DomainEvent[] = [
      { ...base, id: 'm1', payload: { from: 'maestro', to: 'human', body: 'Ok', threadId: 'maestro', actions: [{ type: 'open_office' }, { type: 'rm_rf' }] } },
      { ...base, id: 'm2', payload: { from: 'maestro', to: 'human', body: '', threadId: 'maestro', outcome: 'failed', failureReason: 'O Codex está sem login.' } },
      { ...base, id: 'm3', payload: { from: 'maestro', to: 'human', body: '', threadId: 'maestro' } }
    ]
    const { messages } = projectEvents(events)
    expect(messages.m1.actions).toEqual([{ type: 'open_office' }])
    expect(messages.m2).toMatchObject({ body: '', outcome: 'failed', failureReason: 'O Codex está sem login.' })
    expect(messages.m3).toBeUndefined()
  })
})
