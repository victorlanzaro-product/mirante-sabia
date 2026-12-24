import { describe, expect, it } from 'vitest'
import { quickTaskFromText } from '../../src/shared/quick-task'

describe('quickTaskFromText', () => {
  it('usa a primeira linha não vazia como título, com espaços juntados', () => {
    const task = quickTaskFromText('\n\n  Corrigir   o   botão \nDetalhes na segunda linha  ', true)
    expect(task.title).toBe('Corrigir o botão')
    expect(task.objective).toBe('Corrigir   o   botão \nDetalhes na segunda linha')
  })

  it('corta entre palavras, sem partir a última', () => {
    const { title } = quickTaskFromText('Adicione um comentário de uma linha acima da função removerItem em lista.js explicando o que ela faz', false)
    expect(title).toBe('Adicione um comentário de uma linha acima da função removerItem em lista.js…')
  })
  it('corta o título em 80 caracteres com reticências', () => {
    expect(quickTaskFromText('a'.repeat(80), false).title).toBe('a'.repeat(80))
    const cut = quickTaskFromText('b'.repeat(120), false).title
    expect(cut).toBe(`${'b'.repeat(79)}…`)
    expect(cut).toHaveLength(80)
  })

  it('monta os critérios conforme exista teste do projeto', () => {
    expect(quickTaskFromText('Algo', true).acceptanceCriteria).toEqual(['O pedido foi atendido.', 'O teste do projeto passa.'])
    expect(quickTaskFromText('Algo', false).acceptanceCriteria).toEqual(['O pedido foi atendido.'])
  })

  it('recusa texto vazio e texto longo demais', () => {
    expect(() => quickTaskFromText('  \n ', true)).toThrow('Escreva o que você precisa.')
    expect(() => quickTaskFromText('x'.repeat(8_001), true)).toThrow('O pedido é longo demais para o Modo Rápido.')
    expect(quickTaskFromText('x'.repeat(8_000), true).objective).toHaveLength(8_000)
  })
})
