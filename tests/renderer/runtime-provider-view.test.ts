import { describe, expect, it } from 'vitest'
import { runtimeProviderRows, runtimeSelectorOptions } from '../../src/renderer/src/runtime-provider-view'

describe('runtime provider views', () => {
  const providers = [
    { provider: 'codex-cli' as const, available: true, version: '1.2.3' },
    { provider: 'claude-code' as const, available: false, error: 'Claude precisa de login' },
    { provider: 'cursor-agent' as const, available: false, error: 'Cursor CLI não encontrado' }
  ]
  it('models Configurações with status, version, reason, profile action and personal profile', () => {
    expect(runtimeProviderRows(providers, { 'codex-cli': 'codex-personal' })).toMatchObject([
      { label: 'Codex', status: 'Disponível', version: '1.2.3', profile: 'codex-personal', canDeclare: true },
      { label: 'Claude Code', status: 'Sem login', error: 'Claude precisa de login', canDeclare: false },
      { label: 'Cursor CLI', status: 'Não encontrado', error: 'Cursor CLI não encontrado', canDeclare: false }
    ])
  })
  it('models selector options with unavailable providers disabled and a reason', () => {
    expect(runtimeSelectorOptions(providers)).toEqual([
      { provider: 'codex-cli', label: 'Codex', disabled: false, reason: undefined },
      { provider: 'claude-code', label: 'Claude Code', disabled: true, reason: 'Claude precisa de login' },
      { provider: 'cursor-agent', label: 'Cursor CLI', disabled: true, reason: 'Cursor CLI não encontrado' }
    ])
    expect(runtimeSelectorOptions([{ provider: 'cursor-agent', available: true }])[0]).toMatchObject({ disabled: true, reason: 'Só conversa e leitura por enquanto.' })
  })
})
