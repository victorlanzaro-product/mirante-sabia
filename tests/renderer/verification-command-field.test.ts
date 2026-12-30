import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VERIFICATION_COMMAND_NOTICE, VERIFICATION_COMMAND_NOTICE_TITLE, VerificationCommandField, verificationFieldState } from '../../src/renderer/src/VerificationCommandField'

const noop = () => {}

describe('VerificationCommandField (Item 6)', () => {
  it('começa vazio por padrão mesmo quando há sugestão de package.json', () => {
    const state = verificationFieldState('', undefined, 'npm test')
    expect(state.effectiveValue).toBe('')
    expect(state.showSuggestion).toBe(true)
    expect(state.valid).toBe(true)
    expect(state.dirty).toBe(false)

    const html = renderToStaticMarkup(createElement(VerificationCommandField, {
      savedCommand: undefined,
      suggestedCommand: 'npm test',
      busy: false,
      onSave: noop
    }))
    expect(html).toContain('Comando de verificação')
    expect(html).toContain('value=""')
    expect(html).toContain('npm test')
    expect(html).toContain('Usar sugestão')
    expect(html).toContain(VERIFICATION_COMMAND_NOTICE_TITLE)
    expect(html).toContain(VERIFICATION_COMMAND_NOTICE)
    expect(html).toContain('fora do isolamento')
    expect(html).toContain('chaves SSH')
    expect(html).toContain('Deixe vazio para não rodar nada')
  })

  it('rejeita comando inválido (encadeamento / shell) e permite vazio para retirar permissão', () => {
    expect(verificationFieldState('npm test && rm -rf /', undefined).valid).toBe(false)
    expect(verificationFieldState('npm test; echo ok', undefined).valid).toBe(false)
    expect(verificationFieldState('npm test', undefined).valid).toBe(true)
    expect(verificationFieldState('', 'npm test')).toMatchObject({ valid: true, dirty: true, willRevoke: true })
  })

  it('mostra botão de retirar permissão quando há comando salvo', () => {
    const html = renderToStaticMarkup(createElement(VerificationCommandField, {
      savedCommand: 'npm test',
      busy: false,
      onSave: noop
    }))
    expect(html).toContain('value="npm test"')
    expect(html).toContain('Retirar permissão')
  })
})
