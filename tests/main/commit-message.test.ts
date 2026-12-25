import { expect, it } from 'vitest'
import { commitMessageArgs } from '../../src/main/git-workspace'

it('título cortado leva a frase inteira para o corpo do commit', () => {
  expect(commitMessageArgs('mirante', 'Adicione um comentário…', 'Adicione um comentário  no topo\nsegunda linha')).toEqual(['-m', 'mirante: Adicione um comentário…', '-m', 'Adicione um comentário no topo'])
})

it('título inteiro não ganha corpo', () => {
  expect(commitMessageArgs('mirante', 'Somar itens', 'Criar a função que soma')).toEqual(['-m', 'mirante: Somar itens'])
})
