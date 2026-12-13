import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { onboardingPending, WelcomeOnboarding } from '../../src/renderer/src/WelcomeOnboarding'

const noop = () => {}
const render = () => renderToStaticMarkup(createElement(WelcomeOnboarding, { busy: false, onComplete: noop, onDismiss: noop }))

describe('onboarding não bloqueia a ADE (A1a, critério 9)', () => {
  it('primeira abertura: mostra o onboarding; retorno depois de concluir: não mostra', () => {
    expect(onboardingPending('', null)).toBe(true)
    expect(onboardingPending('', 'complete')).toBe(false)
    expect(onboardingPending('?demo=12', null)).toBe(false)
  })

  it('é uma faixa dentro da página, sem modal nem fundo que cubra a ADE', () => {
    const markup = render()
    expect(markup).not.toContain('aria-modal')
    expect(markup).not.toContain('role="dialog"')
    expect(markup).not.toContain('welcome-backdrop')
    expect(markup).toContain('role="region"')
  })

  it('deixa escolher a autonomia ou decidir depois, num passo só', () => {
    const markup = render()
    expect(markup).toContain('Executar sozinho')
    expect(markup).toContain('Sempre pedir minha aprovação')
    expect(markup).toContain('Decidir depois')
    expect(markup).not.toContain('1 de 2')
  })
})
