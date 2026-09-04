import { describe, expect, it } from 'vitest'
import { codexSettingsStatus } from '../../src/renderer/src/codex-settings-status'

const runtimeHint = 'codex exec · único runtime'

describe('codexSettingsStatus', () => {
  it('shows the demo fixture as available without probing', () => {
    expect(codexSettingsStatus({ demoMode: true, hasBridge: false, availability: null })).toEqual({
      label: 'Disponível',
      detail: runtimeHint
    })
  })

  it('tells the web preview that Codex does not run', () => {
    expect(codexSettingsStatus({ demoMode: false, hasBridge: false, availability: null })).toEqual({
      label: 'Preview no navegador',
      detail: 'Este preview não executa o Codex.'
    })
  })

  it('shows in-flight copy while the Electron probe has not returned', () => {
    expect(codexSettingsStatus({ demoMode: false, hasBridge: true, availability: null })).toEqual({
      label: 'Verificando…',
      detail: runtimeHint
    })
  })

  it('prefers the reported version when Codex is available', () => {
    expect(codexSettingsStatus({
      demoMode: false,
      hasBridge: true,
      availability: { available: true, version: '0.9.1' }
    })).toEqual({
      label: '0.9.1',
      detail: runtimeHint
    })
  })

  it('falls back to Disponível when the version is omitted', () => {
    expect(codexSettingsStatus({
      demoMode: false,
      hasBridge: true,
      availability: { available: true }
    })).toEqual({
      label: 'Disponível',
      detail: runtimeHint
    })
  })

  it('reports a missing Codex with the default runtime hint', () => {
    expect(codexSettingsStatus({
      demoMode: false,
      hasBridge: true,
      availability: { available: false }
    })).toEqual({
      label: 'Não encontrado',
      detail: runtimeHint
    })
  })

  it('surfaces the probe error when Codex is missing', () => {
    expect(codexSettingsStatus({
      demoMode: false,
      hasBridge: true,
      availability: { available: false, error: 'codex: command not found' }
    })).toEqual({
      label: 'Não encontrado',
      detail: 'codex: command not found'
    })
  })
})
