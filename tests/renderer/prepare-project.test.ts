import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PrepareProjectCard } from '../../src/renderer/src/cerrado/PrepareProjectCard'
import { buildPrepareInput, declaredToolProfilesForProject, initialPrepareDraft, chatScroll, needsPreparation, prepareEntry, mentionsPrepareCard, recordPrepareEdit, resolvePrepareDraft, toolAvailability, withoutProjectEntry, withProjectEntry } from '../../src/renderer/src/prepare-project-model'
import type { ToolDetection } from '../../src/shared/tool-detection'

const detection = (provider: ToolDetection['provider'], state: ToolDetection['state']): ToolDetection =>
  ({ provider, state, checkedAt: '2026-12-19T10:00:00.000Z', nextAction: 'Ação fictícia.' })

const ready = { hasFolder: true, hasDeveloper: true, hasReviewer: true, miranteProvider: 'claude-code', profiles: { 'claude-code': 'claude-personal' } as const }

describe('needsPreparation', () => {
  it('é verdadeiro com pasta e sem Dev ou sem perfil da ferramenta do Mirante', () => {
    expect(needsPreparation({ ...ready, hasDeveloper: false })).toBe(true)
    expect(needsPreparation({ ...ready, miranteProvider: 'codex-cli' })).toBe(true)
    expect(needsPreparation({ ...ready, profiles: {} })).toBe(true)
  })
  it('não exige Reviewer para considerar Cursor preparado quando há perfil', () => {
    expect(needsPreparation({ hasFolder: true, hasDeveloper: true, hasReviewer: false, miranteProvider: 'cursor-agent', profiles: { 'cursor-agent': 'cursor-personal' } })).toBe(false)
    expect(needsPreparation({ hasFolder: true, hasDeveloper: true, hasReviewer: false, miranteProvider: 'cursor-agent', profiles: {} })).toBe(true)
  })
  it('declara o perfil Cursor do projeto para o cartão de preparo', () => {
    expect(declaredToolProfilesForProject({ runtimeProfiles: { 'cursor-agent': 'cursor-personal' } })).toEqual({ 'cursor-agent': 'cursor-personal' })
  })
  it('é falso sem pasta ou com tudo pronto', () => {
    expect(needsPreparation({ ...ready, hasFolder: false, hasDeveloper: false })).toBe(false)
    expect(needsPreparation(ready)).toBe(false)
  })
})

describe('initialPrepareDraft', () => {
  it('usa a primeira ferramenta pronta', () => {
    const draft = initialPrepareDraft({ detections: [detection('codex-cli', 'ready'), detection('claude-code', 'missing')], autonomy: 'approval' })
    expect(draft).toMatchObject({ provider: 'codex-cli', model: '', autonomy: 'approval' })
    expect(initialPrepareDraft({ detections: [detection('cursor-agent', 'ready')], autonomy: 'approval' }).provider).toBeUndefined()
    expect(initialPrepareDraft({ detections: [detection('cursor-agent', 'ready'), detection('claude-code', 'ready')], autonomy: 'approval' }).provider).toBe('claude-code')
    expect(initialPrepareDraft({ detections: [detection('codex-cli', 'missing')], autonomy: 'approval' }).provider).toBeUndefined()
    expect(initialPrepareDraft({ detections: null, autonomy: 'approval' }).provider).toBeUndefined()
  })
  it('ignora uma escolha Cursor antiga salva quando resolve o preparo', () => {
    const draft = resolvePrepareDraft({ provider: 'cursor-agent' }, {
      detections: [detection('claude-code', 'ready'), detection('cursor-agent', 'ready')],
      autonomy: 'approval'
    })
    expect(draft.provider).toBe('claude-code')
  })
  it('prefere o teste salvo ao sugerido e devolve vazio sem nenhum', () => {
    const base = { detections: null, autonomy: 'autonomous' as const }
    expect(initialPrepareDraft({ ...base, savedCommand: 'npm run check', suggestedCommand: 'npm test' }).verificationCommand).toBe('npm run check')
    expect(initialPrepareDraft({ ...base, suggestedCommand: 'npm test' }).verificationCommand).toBe('npm test')
    expect(initialPrepareDraft(base).verificationCommand).toBe('')
  })
})

describe('PrepareProjectCard', () => {
  const draft = { provider: 'claude-code' as const, model: '', verificationCommand: 'npm test', autonomy: 'approval' as const }
  const element = (props: Partial<Parameters<typeof PrepareProjectCard>[0]> = {}) => createElement(PrepareProjectCard, {
    draft, readyTools: ['claude-code'], hasTestSuggestion: true, busy: false, onChange: () => undefined, onSubmit: () => undefined, ...props
  })
  const render = (props: Partial<Parameters<typeof PrepareProjectCard>[0]> = {}) => renderToStaticMarkup(element(props))

  it('mostra título, campos rotulados, autonomia e o botão Começar', () => {
    const html = render()
    for (const text of ['Preparar projeto', 'Ferramenta', 'Modelo (opcional)', 'Comando de teste', 'Como o Mirante deve agir', 'Sempre pedir minha aprovação', 'Executar sozinho', 'Começar',
      'Confira e clique em Começar. Eu crio um Desenvolvedor e um Revisor se ainda faltarem.',
      'O Mirante roda este comando no seu computador, com as suas permissões, na cópia de trabalho do agente. Ele roda antes da revisão.',
      'Perfil é declaração do usuário']) expect(html).toContain(text)
    expect(html).not.toContain('Conecte uma ferramenta')
    expect(html).not.toMatch(/<button[^>]*disabled/)
  })
  it('pasta sem Git explica como corrigir e oferece Conferir de novo', () => {
    const html = render({ notGit: true, onChooseOtherFolder: () => undefined })
    expect(html).toContain('Esta pasta não tem Git')
    expect(html).toContain('Escolha a raiz de um projeto Git existente')
    expect(html).toContain('Conferir de novo')
    expect(render({ notGit: false })).not.toContain('Conferir de novo')
  })
  it('sem teste avisa que o Revisor fica sem prova', () => {
    expect(render({ draft: { ...draft, verificationCommand: '' } })).toContain('Sem um comando de teste, o Revisor recebe a entrega sem prova de que ela funciona.')
    expect(render()).not.toContain('Sem um comando de teste')
  })
  it('sem ferramenta pronta desabilita o botão e orienta', () => {
    const html = render({ draft: { ...draft, provider: undefined }, readyTools: [] })
    expect(html).toContain('Conecte uma ferramenta para começar.')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Começar/)
  })
  it('não oferece Cursor no campo de preparo e explica que é preciso Claude ou Codex', () => {
    const onlyCursor = render({ draft: { ...draft, provider: undefined }, readyTools: ['cursor-agent'] })
    expect(onlyCursor).not.toContain('value="cursor-agent"')
    expect(onlyCursor).toContain('Cursor só conversa e lê')
    expect(onlyCursor).toContain('conecte Claude ou Codex')
    expect(onlyCursor).toMatch(/<button[^>]*disabled[^>]*>Começar/)
    const mixed = render({ readyTools: ['cursor-agent', 'codex-cli'] })
    expect(mixed).not.toContain('value="cursor-agent"')
    expect(mixed).toContain('value="codex-cli"')
  })
  it('mostra o erro e desabilita ao ocupar; ids são únicos entre cópias', () => {
    expect(render({ error: 'Falta algo.' })).toContain('Falta algo.')
    expect(render({ busy: true })).toMatch(/<button[^>]*disabled[^>]*>Começar/)
    const both = renderToStaticMarkup(createElement('div', null, element(), element()))
    const ids = [...both.matchAll(/ id="([^"]+)"/g)].map((match) => match[1])
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('rascunho por edição', () => {
  const defaults = { detections: null, autonomy: 'approval' as const }
  const late = { detections: [detection('claude-code', 'ready')], suggestedCommand: 'npm test', savedCommand: undefined, autonomy: 'approval' as const }

  it('padrões que chegam depois preenchem o que a pessoa não mexeu', () => {
    const edits = recordPrepareEdit(undefined, resolvePrepareDraft(undefined, defaults), { ...resolvePrepareDraft(undefined, defaults), model: 'haiku' })
    expect(edits).toEqual({ model: 'haiku' })
    expect(resolvePrepareDraft(edits, late)).toMatchObject({ provider: 'claude-code', verificationCommand: 'npm test', model: 'haiku' })
  })
  it('campo editado ou apagado de propósito é mantido', () => {
    const before = resolvePrepareDraft(undefined, late)
    const cleared = recordPrepareEdit(undefined, before, { ...before, verificationCommand: '' })
    expect(resolvePrepareDraft(cleared, late).verificationCommand).toBe('')
    const chosen = recordPrepareEdit(cleared, before, { ...before, provider: 'codex-cli', autonomy: 'autonomous' })
    expect(resolvePrepareDraft(chosen, late)).toMatchObject({ provider: 'codex-cli', autonomy: 'autonomous', verificationCommand: '' })
  })
  it('buildPrepareInput usa o mesmo rascunho do envio e exige ferramenta', () => {
    const draft = resolvePrepareDraft({ verificationCommand: ' npm run check ', model: ' x ' }, late)
    expect(buildPrepareInput(draft, 'p1')).toEqual({ projectId: 'p1', provider: 'claude-code', model: 'x', verificationCommand: 'npm run check', autonomy: 'approval' })
    expect(buildPrepareInput(resolvePrepareDraft(undefined, defaults), 'p1')).toBeUndefined()
  })
})

describe('ferramentas: verificando x nenhuma pronta', () => {
  it('distingue pendente, pronta, nenhuma e falha', () => {
    expect(toolAvailability({ detections: null, toolsFailed: false })).toBe('checking')
    expect(toolAvailability({ detections: null, toolsFailed: true })).toBe('none')
    expect(toolAvailability({ detections: [detection('codex-cli', 'missing')], toolsFailed: false })).toBe('none')
    expect(toolAvailability({ detections: [detection('codex-cli', 'ready')], toolsFailed: false })).toBe('ready')
  })
  it('o cartão mostra Verificando e mantém o botão desabilitado, sem pedir para conectar', () => {
    const html = renderToStaticMarkup(createElement(PrepareProjectCard, { draft: { model: '', verificationCommand: '', autonomy: 'approval' }, readyTools: [], checkingTools: true, hasTestSuggestion: false, busy: false, onChange: () => undefined, onSubmit: () => undefined }))
    expect(html).toContain('Verificando as ferramentas…')
    expect(html).not.toContain('Conecte uma ferramenta')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Começar/)
  })
})

describe('estado por projeto', () => {
  it('edições e erros ficam isolados por projeto e podem ser limpos', () => {
    const edits = withProjectEntry(withProjectEntry({}, 'a', { model: 'x' }), 'b', { model: 'y' })
    expect(edits).toEqual({ a: { model: 'x' }, b: { model: 'y' } })
    expect(withoutProjectEntry(edits, 'a')).toEqual({ b: { model: 'y' } })
    const errors = withProjectEntry<string>({}, 'a', 'Falhou.')
    expect(errors['b']).toBeUndefined()
    expect(withoutProjectEntry(errors, 'a')).toEqual({})
  })
})

describe('prepareEntry: onde o Preparar projeto aparece', () => {
  const base = { unprepared: true, demo: false, mode: 'ade' as const, miranteSelected: true }
  it('cartão só no centro com o Mirante selecionado', () => {
    expect(prepareEntry(base)).toEqual({ card: true, button: null })
    expect(prepareEntry({ ...base, mode: 'split' })).toEqual({ card: true, button: null })
  })
  it('outro agente: só o botão na coluna direita', () => {
    expect(prepareEntry({ ...base, miranteSelected: false })).toEqual({ card: false, button: 'right' })
    expect(prepareEntry({ ...base, mode: 'split', miranteSelected: false })).toEqual({ card: false, button: 'right' })
  })
  it('Escritório: botão na cena, nunca o cartão', () => {
    expect(prepareEntry({ ...base, mode: 'office' })).toEqual({ card: false, button: 'office' })
    expect(prepareEntry({ ...base, mode: 'office', miranteSelected: false })).toEqual({ card: false, button: 'office' })
  })
  it('preparado ou demonstração: nada', () => {
    expect(prepareEntry({ ...base, unprepared: false })).toEqual({ card: false, button: null })
    expect(prepareEntry({ ...base, demo: true })).toEqual({ card: false, button: null })
  })
})

describe('chatScroll: quando o cartão é trazido à vista', () => {
  const base = { cardShown: true, opened: false, profileErrors: 0, previousProfileErrors: 0 }
  it('ao abrir a conversa, chegar pelo botão ou o cartão aparecer: vai ao cartão', () => {
    expect(chatScroll({ ...base, opened: true })).toBe('card')
  })
  it('erro de perfil novo: vai ao cartão', () => {
    expect(chatScroll({ ...base, profileErrors: 1 })).toBe('card')
  })
  it('mensagem nova ou digitação com o cartão à mostra não rouba a rolagem', () => {
    expect(chatScroll(base)).toBe('keep')
    expect(chatScroll({ ...base, profileErrors: 1, previousProfileErrors: 1 })).toBe('keep')
  })
  it('projeto preparado mantém a rolagem de sempre', () => {
    expect(chatScroll({ ...base, cardShown: false, opened: true })).toBe('end')
    expect(chatScroll({ ...base, cardShown: false })).toBe('end')
  })
  it('reconhece o texto do erro que aponta para o cartão', () => {
    expect(mentionsPrepareCard('Falta preparar este projeto: confirme a conta do Codex em "Preparar projeto", na conversa com o Mirante.')).toBe(true)
    expect(mentionsPrepareCard('Outro erro.')).toBe(false)
  })
})

import { readPrepareEdits, savePrepareEdits } from '../../src/renderer/src/prepare-project-model'
it('restaura por projeto fictício e apaga somente após começar',()=>{
  const entries=new Map<string,string>()
  const storage={getItem:(k:string)=>entries.get(k)??null,setItem:(k:string,v:string)=>entries.set(k,v),removeItem:(k:string)=>entries.delete(k)}
  savePrepareEdits('a',{model:'ficticio',verificationCommand:'npm test'},storage)
  savePrepareEdits('b',{autonomy:'approval'},storage)
  savePrepareEdits('cursor',{provider:'cursor-agent'},storage)
  expect(readPrepareEdits('a',storage)).toEqual({model:'ficticio',verificationCommand:'npm test'})
  savePrepareEdits('a',undefined,storage)
  expect(readPrepareEdits('a',storage)).toBeUndefined()
  expect(readPrepareEdits('b',storage)).toEqual({autonomy:'approval'})
  expect(readPrepareEdits('cursor',storage)).toEqual({provider:'cursor-agent'})
  for(const invalid of ['{','null','[]','{"model":3}','{"provider":"x"}','{"autonomy":"x"}','{"outra":1}']){
    entries.set([...entries.keys()][0],invalid)
    expect(readPrepareEdits('b',storage)).toBeUndefined()
  }
})
