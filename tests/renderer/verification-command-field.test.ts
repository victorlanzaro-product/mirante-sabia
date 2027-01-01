import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VerificationCommandField, verificationFieldState } from '../../src/renderer/src/VerificationCommandField'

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
    expect(html).toContain('ui-notice--warning')
    expect(html).toContain('Este comando roda no seu computador, fora do isolamento')
    expect(html).toContain('O Mirante roda este comando sozinho depois de cada entrega, antes da revisão. Ele executa código do projeto, inclusive o que o agente escreveu, com as suas permissões: esse código consegue ler seus arquivos, como chaves SSH e credenciais de nuvem. Só salve um comando em projetos em que você confia. Deixe vazio para não rodar nada.')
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
