import { describe, expect, it } from 'vitest'
import { canStartClone, cloneDraft, cloneStatusText, emptyCloneDraft } from '../../src/renderer/src/clone-project-model'
import { needsPreparation } from '../../src/renderer/src/prepare-project-model'

describe('baixar um projeto', () => {
  it('mostra o erro adequado para cada tipo de endereço e nunca ecoa credencial', () => {
    const cases = [
      ['-uploadpack=x', 'A URL não pode começar com'],
      ['file:///tmp/repo', 'Só aceito endereços do GitHub'],
      ['https://gitlab.com/a/b', 'Por enquanto só baixo projetos do github.com.'],
      ['https://user:segredo-ficticio@github.com/a/b', 'Tire usuário, senha ou token']
    ] as const
    for (const [url, message] of cases) {
      const state = cloneDraft(emptyCloneDraft(), { type: 'url_changed', value: url })
      expect(state.urlError).toContain(message)
      expect(state.urlError).not.toContain('segredo-ficticio')
    }
  })

  it('só habilita Baixar com endereço válido e pasta escolhida', () => {
    let state = cloneDraft(emptyCloneDraft(), { type: 'url_changed', value: 'https://github.com/o/r' })
    expect(canStartClone(state)).toBe(false)
    state = cloneDraft(state, { type: 'parent_chosen', name: 'Projetos' })
    expect(canStartClone(state)).toBe(true)
  })

  it('limpa endereço com credencial ao sair do campo', () => {
    let state = cloneDraft(emptyCloneDraft(), { type: 'url_changed', value: 'https://user:segredo-ficticio@github.com/a/b' })
    state = cloneDraft(state, { type: 'url_blurred' })
    expect(state.url).toBe('')
    expect(state.urlError).toBe('Tire usuário, senha ou token do endereço. O app nunca guarda isso.')
    expect(JSON.stringify(state)).not.toContain('segredo-ficticio')
  })

  it('traduz os quatro passos de andamento', () => {
    expect(cloneStatusText({ cloneId: 'x', phase: 'preparing' })).toContain('Preparando')
    expect(cloneStatusText({ cloneId: 'x', phase: 'receiving', percent: 42 })).toBe('Recebendo arquivos… 42%')
    expect(cloneStatusText({ cloneId: 'x', phase: 'resolving', percent: 80 })).toBe('Organizando arquivos… 80%')
    expect(cloneStatusText({ cloneId: 'x', phase: 'checking_out', percent: 100 })).toBe('Montando o projeto… 100%')
  })

  it('cancela, volta ao início e avisa para conferir a pasta parcial', () => {
    let state = cloneDraft(emptyCloneDraft(), { type: 'url_changed', value: 'https://github.com/o/r' })
    state = cloneDraft(state, { type: 'parent_chosen', name: 'Projetos' })
    state = cloneDraft(state, { type: 'start_started' })
    state = cloneDraft(state, { type: 'started', cloneId: 'x' })
    state = cloneDraft(state, { type: 'progress', progress: { cloneId: 'x', phase: 'cancelled' } })
    expect(state).toMatchObject({ url: '', parentName: 'Projetos', phase: 'idle', notice: 'Download cancelado. A pasta incompleta pode ter ficado no destino; confira antes de tentar de novo.' })
  })

  it('guarda o erro do Main e permite tentar de novo', () => {
    let state = cloneDraft(emptyCloneDraft(), { type: 'url_changed', value: 'https://github.com/o/r' })
    state = cloneDraft(state, { type: 'parent_chosen', name: 'Projetos' })
    state = cloneDraft(state, { type: 'start_started' })
    state = cloneDraft(state, { type: 'started', cloneId: 'x' })
    state = cloneDraft(state, { type: 'progress', progress: { cloneId: 'x', phase: 'failed', message: 'Sem conexão com o GitHub agora.' } })
    expect(state).toMatchObject({ phase: 'failed', error: 'Sem conexão com o GitHub agora.' })
    expect(cloneDraft(state, { type: 'retry' })).toMatchObject({ phase: 'idle', url: 'https://github.com/o/r', parentName: 'Projetos' })
  })

  it('aplica evento de sucesso que chega antes da resposta do pedido e deixa o fluxo pronto para preparação', () => {
    let state = cloneDraft(emptyCloneDraft(), { type: 'url_changed', value: 'https://github.com/o/r' })
    state = cloneDraft(state, { type: 'parent_chosen', name: 'Projetos' })
    state = cloneDraft(state, { type: 'start_started' })
    state = cloneDraft(state, { type: 'progress', progress: { cloneId: 'x', phase: 'done' } })
    state = cloneDraft(state, { type: 'started', cloneId: 'x' })
    expect(state.phase).toBe('done')
    expect(needsPreparation({ hasFolder: true, hasDeveloper: false, hasReviewer: false, miranteProvider: undefined, profiles: {} })).toBe(true)
  })
})
