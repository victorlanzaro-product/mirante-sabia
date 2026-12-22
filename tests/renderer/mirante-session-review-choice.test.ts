import { describe, expect, it } from 'vitest'
import { miranteLogScrollTop, REVIEW_CHOICE_PLACEHOLDER } from '../../src/renderer/src/cerrado/Workspace'

describe('Sessão do Mirante com a escolha de revisão pendente', () => {
  it('rola para o alto, onde está a pergunta, enquanto a escolha está pendente', () => {
    expect(miranteLogScrollTop({ reviewChoicePending: true, scrollHeight: 1052 })).toBe(0)
  })

  it('sem escolha pendente, continua indo para a última mensagem', () => {
    expect(miranteLogScrollTop({ reviewChoicePending: false, scrollHeight: 1052 })).toBe(1052)
  })

  it('o aviso do campo cabe em uma linha na coluna estreita e aponta para a pergunta', () => {
    expect(REVIEW_CHOICE_PLACEHOLDER.length).toBeLessThanOrEqual(24)
    expect(REVIEW_CHOICE_PLACEHOLDER).toMatch(/revis/i)
  })
})
