import { describe, expect, it } from 'vitest'
import { canContinueToFolder, hasUsableTool, toolStatusRows } from '../../src/renderer/src/tool-status-model'
import type { ToolDetection, ToolState } from '../../src/shared/tool-detection'

const det = (provider: ToolDetection['provider'], state: ToolState): ToolDetection =>
  ({ provider, state, checkedAt: '2026-01-02T03:04:05.000Z', nextAction: `acao-${state}`, version: '1.0.0', executablePath: '/fake/x' })

describe('tool-status-model', () => {
  it('mapeia os cinco estados para rótulo e tom', () => {
    const states: ToolState[] = ['ready', 'signed_out', 'missing', 'incompatible', 'error']
    const rows = toolStatusRows(states.map((s, i) => det(i % 2 ? 'claude-code' : 'codex-cli', s)).slice(0, 2))
    expect(rows.map((r) => r.provider)).toEqual(['codex-cli', 'claude-code', 'cursor-agent'])
    const tones = states.map((s) => toolStatusRows([det('codex-cli', s)])[0])
    expect(tones.map((r) => [r.stateLabel, r.tone])).toEqual([['Pronto', 'ok'], ['Sem login', 'attention'], ['Não encontrado', 'danger'], ['Incompatível', 'danger'], ['Falha ao verificar', 'attention']])
    expect(tones[1].nextAction).toBe('acao-signed_out')
    expect(tones[0].ready).toBe(true)
    expect(tones[1].ready).toBe(false)
  })
  it('sem resultado: três linhas neutras, nada pronto', () => {
    const rows = toolStatusRows(null)
    expect(rows.map((row) => row.provider)).toEqual(['codex-cli', 'claude-code', 'cursor-agent'])
    expect(rows.every((r) => r.tone === 'neutral' && !r.ready)).toBe(true)
    expect(hasUsableTool(rows)).toBe(false)
  })
  it('mostra estado e comando de login do Cursor separadamente', () => {
    const rows = toolStatusRows([det('cursor-agent', 'signed_out')])
    expect(rows[2]).toMatchObject({ provider: 'cursor-agent', label: 'Cursor CLI', stateLabel: 'Sem login', loginCommand: 'agent login', capabilityNote: 'Só conversa e leitura por enquanto.' })
  })
  it('mantém o estado pronto do Cursor e informa claramente o limite de escrita', () => {
    expect(toolStatusRows([det('cursor-agent', 'ready')])[2]).toMatchObject({ ready: true, capabilityNote: 'Só conversa e leitura por enquanto.' })
  })
  it('ferramenta ausente na lista vira linha neutra', () => {
    expect(toolStatusRows([det('codex-cli', 'ready')])[1].stateLabel).toBe('Verificando…')
  })
  it('seguir para a pasta nunca depende de login', () => {
    expect(canContinueToFolder([det('codex-cli', 'signed_out'), det('claude-code', 'missing')])).toBe(true)
    expect(hasUsableTool(toolStatusRows([det('codex-cli', 'signed_out'), det('claude-code', 'ready')]))).toBe(true)
  })
  it('rótulo de verificação inválido não quebra', () => {
    expect(toolStatusRows([{ ...det('codex-cli', 'ready'), checkedAt: 'x' }])[0].checkedLabel).toBe('Ainda não verificado')
  })
})
