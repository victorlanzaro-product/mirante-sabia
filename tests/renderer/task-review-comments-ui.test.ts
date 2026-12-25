import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Evidence, Execution, Task } from '../../src/shared/domain'
import { taskReview } from '../../src/renderer/src/task-review-model'
import { TaskReviewDialog, type ReviewDecision } from '../../src/renderer/src/TaskReviewDialog'
import { TEXTS, type Language } from '../../src/renderer/src/idiomas/textos'
import { LanguageContext } from '../../src/renderer/src/idiomas/useTexts'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'

// Fixture fictícia.
const at = '2026-12-13T10:00:00.000Z'
const patch = [
  'diff --git a/src/ficticio.ts b/src/ficticio.ts',
  '--- a/src/ficticio.ts',
  '+++ b/src/ficticio.ts',
  '@@ -1,2 +1,2 @@',
  ' export const a = 1',
  '-export const b = 2',
  '+export const b = 3'
].join('\n')
const task: Task = { id: 't1', projectId: 'p', title: 'Tarefa fictícia', objective: 'o', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev', status: 'in_review', artifactIds: [], executionIds: ['i1'], createdAt: at, updatedAt: at }
const execution: Execution = { id: 'i1', projectId: 'p', taskId: 't1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, isolation: 'git_worktree', commitSha: 'a'.repeat(40) }
const evidence: Evidence = { id: 'evidence:i1:git-diff', projectId: 'p', taskId: 't1', executionId: 'i1', kind: 'file', label: 'Diff fictício', content: patch, createdAt: at }
const review = taskReview({ projectId: 'p', task, executions: [execution], evidence: [evidence], agents: [] })!

let doc: MiniDocument
let container: MiniElement
let root: Root
const onDecide = vi.fn<ReviewDecision['onDecide']>()
const onClose = vi.fn()

const mount = (decision?: ReviewDecision) => act(() => root.render(createElement(TaskReviewDialog, { review, onClose, decision })))
const one = (selector: string) => {
  const found = container.querySelectorAll(selector)
  expect(found, selector).toHaveLength(1)
  return found[0]
}
const line = (text: string) => one('.task-review-diff').querySelectorAll('span').find((item) => item.textContent === `${text}\n`)!
const button = (label: string) => container.querySelectorAll('button').find((item) => item.textContent === label)!
/** Texto do compositor, ou undefined quando ele está fechado. */
const composer = () => container.querySelector('.task-review-line-composer')?.textContent
const draft = () => one('[aria-label="Comentário para esta linha"]')
const hasFocus = (element: MiniElement) => doc.activeElement === element
const click = (element: MiniElement) => act(() => { element.dispatchEvent(new MiniEvent('click', { button: 0 })) })
const press = (element: MiniElement, key: string) => {
  const event = new MiniEvent('keydown', { key })
  act(() => { element.dispatchEvent(event) })
  return event
}
const type = (element: MiniElement, value: string) => act(() => {
  // Escreve pelo setter do protótipo, como o navegador: o React compara com o último valor que ele mesmo definiu.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')!.set!.call(element, value)
  element.dispatchEvent(new MiniEvent('input'))
})
const comment = (text: string, body: string) => { click(line(text)); type(draft(), body); click(button('Adicionar comentário')) }

beforeEach(async () => {
  doc = new MiniDocument()
  const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
  doc.defaultView = view
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { createRoot } = await import('react-dom/client')
  container = doc.createElement('div')
  doc.body.appendChild(container)
  root = createRoot(container as unknown as Element)
})
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals() })

describe('Pedir ajustes · aviso de uso da IA', () => {
  it.each<[Language, RegExp]>([['pt-BR', /volta a trabalhar na hora e usa a sua conta de IA/], ['en', /goes back to work right away and uses your AI account/]])('avisa antes do clique, ligado ao botão (%s)', (language, notice) => {
    act(() => root.render(createElement(LanguageContext.Provider, { value: language }, createElement(TaskReviewDialog, { review, onClose, decision: { busy: false, onDecide } }))))
    expect(TEXTS[language].review.adjustNotice).toMatch(notice)
    expect(button('Pedir ajustes').getAttribute('aria-describedby')).toBe('review-adjust-notice')
    expect(one('[id="review-adjust-notice"]').textContent).toBe(TEXTS[language].review.adjustNotice)
  })

  it('sem decisão pendente não há aviso', () => {
    mount()
    expect(container.querySelector('[id="review-adjust-notice"]')).toBeNull()
  })
})

describe('Comentários no diff · fluxo da interface', () => {
  it('clicar em uma linha a seleciona e abre o compositor com arquivo e trecho', () => {
    mount({ busy: false, onDecide })
    expect(composer()).toBeUndefined()

    click(line('+export const b = 3'))

    expect(line('+export const b = 3').getAttribute('class')).toContain('is-selected')
    expect(composer()).toContain('src/ficticio.ts · linha 7')
    expect(composer()).toContain('+export const b = 3')
    expect(button('Adicionar comentário').disabled).toBe(true)
  })

  it('cabeçalhos do diff não abrem o compositor', () => {
    mount({ busy: false, onDecide })
    click(line('+++ b/src/ficticio.ts'))
    expect(composer()).toBeUndefined()
  })

  it('adicionar comentário fecha o compositor, marca a linha e lista o comentário', () => {
    mount({ busy: false, onDecide })
    comment('+export const b = 3', '  Explique o valor.  ')

    expect(composer()).toBeUndefined()
    expect(line('+export const b = 3').getAttribute('class')).toContain('has-comment')
    const list = one('.task-review-comments').textContent
    expect(list).toContain('Comentários no diff (1)')
    expect(list).toContain('src/ficticio.ts')
    expect(list).toContain('Explique o valor.')
  })

  it('cancelar descarta o rascunho sem criar comentário', () => {
    mount({ busy: false, onDecide })
    click(line('+export const b = 3'))
    type(draft(), 'Rascunho')
    click(button('Cancelar'))
    expect(composer()).toBeUndefined()
    expect(container.querySelectorAll('.task-review-comments')).toHaveLength(0)

    click(line('+export const b = 3'))
    expect(draft().value).toBe('')
  })

  it('remover tira só o comentário escolhido da lista, da marcação e do pedido', () => {
    mount({ busy: false, onDecide })
    comment('-export const b = 2', 'Primeiro.')
    comment('+export const b = 3', 'Segundo.')

    click(container.querySelectorAll('button').filter((item) => item.textContent === 'Remover')[0])

    expect(one('.task-review-comments').textContent).not.toContain('Primeiro.')
    expect(line('-export const b = 2').getAttribute('class')).not.toContain('has-comment')
    expect(line('+export const b = 3').getAttribute('class')).toContain('has-comment')
    click(button('Pedir ajustes (1)'))
    expect(onDecide).toHaveBeenCalledExactlyOnceWith(false, 'Comentários no diff:\n- `src/ficticio.ts` (`+export const b = 3`): Segundo.')
  })

  it('pede ajustes só com comentários no diff, sem texto geral', () => {
    mount({ busy: false, onDecide })
    comment('+export const b = 3', 'Explique o valor.')
    expect(one('[id="review-reason"]').value).toBe('')

    click(button('Pedir ajustes (1)'))

    expect(onDecide).toHaveBeenCalledExactlyOnceWith(false, 'Comentários no diff:\n- `src/ficticio.ts` (`+export const b = 3`): Explique o valor.')
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })

  it('sem texto geral nem comentário, pede o motivo e não decide', () => {
    mount({ busy: false, onDecide })
    click(button('Pedir ajustes'))
    expect(onDecide).not.toHaveBeenCalled()
    expect(one('[role="alert"]').textContent).toContain('adicione um comentário no diff')
  })
})

describe('Comentários no diff · teclado e leitor de tela', () => {
  it.each([['Enter', 'Enter'], ['Espaço', ' ']])('%s na linha focada abre o compositor e leva o foco ao campo', (_name, key) => {
    mount({ busy: false, onDecide })
    const target = line('+export const b = 3')
    expect(target.getAttribute('role')).toBe('button')
    act(() => target.focus())
    expect(hasFocus(target)).toBe(true)

    const event = press(target, key)

    expect(event.defaultPrevented).toBe(true)
    expect(composer()).toContain('linha 7')
    expect(hasFocus(draft())).toBe(true)
  })

  it('abre com o foco no título e mantém a ordem de Tab: Fechar, corpo e, por fim, a decisão', () => {
    mount({ busy: false, onDecide })
    expect(hasFocus(one('[id="task-review-title"]'))).toBe(true)
    expect(container.querySelectorAll('button').map((item) => item.textContent)).toEqual(['Fechar', 'Aprovar entrega', 'Pedir ajustes'])
    expect(one('footer').querySelectorAll('textarea')).toHaveLength(1)
  })

  it('outras teclas não abrem o compositor e Escape continua fechando o painel', () => {
    mount({ busy: false, onDecide })
    const target = line('+export const b = 3')
    expect(press(target, 'a').defaultPrevented).toBe(false)
    expect(composer()).toBeUndefined()
    press(target, 'Escape')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('escolher outra linha com o compositor aberto leva o foco ao campo novo', () => {
    mount({ busy: false, onDecide })
    press(line('-export const b = 2'), 'Enter')
    const next = line('+export const b = 3')
    act(() => next.focus())
    press(next, 'Enter')
    expect(composer()).toContain('linha 7')
    expect(hasFocus(draft())).toBe(true)
  })

  it.each(['Adicionar comentário', 'Cancelar'])('%s devolve o foco à linha, sem perdê-lo fora do painel', (label) => {
    mount({ busy: false, onDecide })
    press(line('+export const b = 3'), 'Enter')
    type(draft(), 'Explique o valor.')
    click(button(label))
    expect(composer()).toBeUndefined()
    expect(hasFocus(line('+export const b = 3'))).toBe(true)
  })

  it('com decisão pendente, só linhas comentáveis são botões e a região não se diz somente leitura', () => {
    mount({ busy: false, onDecide })
    const diff = one('.task-review-diff')
    expect(diff.getAttribute('aria-label')).toBe('Diff registrado, linhas comentáveis')
    expect(diff.querySelectorAll('[role="button"][tabindex="0"]').map((item) => item.textContent.trim())).toEqual(['export const a = 1', '-export const b = 2', '+export const b = 3'])
  })

  it('sem decisão pendente, o diff segue somente leitura e nenhuma linha recebe foco', () => {
    mount()
    const diff = one('.task-review-diff')
    expect(diff.getAttribute('aria-label')).toBe('Diff registrado, somente leitura')
    expect(diff.querySelectorAll('[role="button"]')).toHaveLength(0)
    expect(diff.querySelectorAll('[tabindex="0"]')).toHaveLength(0)
    click(line('+export const b = 3'))
    expect(composer()).toBeUndefined()
  })
})
