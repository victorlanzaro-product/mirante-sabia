import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Agent, Execution, Task } from '../../src/shared/domain'
import { KanbanBoard } from '../../src/renderer/src/KanbanBoard'
import { CURSOR_WRITE_BLOCK_MESSAGE } from '../../src/shared/provider-capabilities'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'

// Fixtures fictícias.
const at = '2026-12-17T10:00:00Z'
const agents: Agent[] = [
  { id: 'dev', projectId: 'p', name: 'Dev Fictício', role: 'developer', runtime: 'codex-cli', status: 'idle' },
  { id: 'leitor', projectId: 'p', name: 'Leitor Fictício', role: 'developer', runtime: 'cursor-agent', status: 'idle' }
]
const execution: Execution = {
  id: 'e', projectId: 'p', taskId: 'fazendo', agentId: 'dev', kind: 'implementation', provider: 'codex-cli', attempt: 1, status: 'running',
  usage: { outputBytes: 0, outputLines: 0, estimatedCostUsd: 0.02 }
}
const task = (id: string, status: Task['status']): Task => ({
  id, projectId: 'p', title: `Tarefa ${id}`, objective: 'Fictícia', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev',
  status, artifactIds: [], executionIds: [], createdAt: at, updatedAt: at
})
const calls = { onSelectTask: vi.fn(), onOpenAgentSession: vi.fn(), onStartTask: vi.fn(), onReviewTask: vi.fn() }

let doc: MiniDocument
let container: MiniElement
let root: Root
const labelled = (label: string) => container.querySelector(`[aria-label="${label}"]`)
const click = (label: string) => act(() => { labelled(label)!.dispatchEvent(new MiniEvent('click', { button: 0 })) })
// O mini-dom só move o foco; os eventos que o navegador dispara junto saem daqui.
const focus = (label: string) => act(() => {
  const next = labelled(label)!, previous = doc.activeElement
  previous.dispatchEvent(new MiniEvent('focusout', { relatedTarget: next }))
  next.focus()
  next.dispatchEvent(new MiniEvent('focusin', { relatedTarget: previous }))
})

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
  root = createRoot(container as never)
  act(() => root.render(createElement(KanbanBoard, {
    tasks: [task('fila', 'queued'), task('outra', 'queued'), { ...task('fazendo', 'in_progress'), executionIds: ['e'] }, task('pronta', 'awaiting_human'), task('falhou', 'failed'), task('fim', 'completed'), { ...task('leitura', 'queued'), assigneeId: 'leitor' }],
    agents, executions: [execution], approvals: [], awaitingIntegrationTaskIds: [], awaitingYou: 0, workspaceReady: true, ...calls
  })))
})
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('o foco mostra Começar só naquele cartão da fila', () => {
  focus('Tarefa fila: Escolher tarefa')
  expect(labelled('Começar: Tarefa fila')).toBeTruthy()
  expect(labelled('Começar: Tarefa outra')).toBeFalsy()
  focus('Tarefa outra: Escolher tarefa')
  expect(labelled('Começar: Tarefa fila')).toBeFalsy()
  click('Começar: Tarefa outra')
  expect(calls.onStartTask.mock.calls.map(([item]) => item.id)).toEqual(['outra'])
})

it('o cartão da fila só é escolhido: clicar nele nunca começa a tarefa', () => {
  click('Tarefa fila: Escolher tarefa')
  expect(calls.onSelectTask).toHaveBeenCalledWith('fila')
  for (const other of [calls.onStartTask, calls.onOpenAgentSession, calls.onReviewTask]) expect(other).not.toHaveBeenCalled()
})

it('clicar no cartão abre a sessão ou a revisão; tentar de novo fica só no botão', () => {
  click('Tarefa fazendo: Abrir sessão')
  click('Tarefa falhou: Abrir sessão')
  expect(calls.onOpenAgentSession.mock.calls).toEqual([['dev', 'fazendo'], ['dev', 'falhou']])
  click('Tarefa pronta: Abrir revisão')
  click('Tarefa fim: Ver entrega')
  expect(calls.onReviewTask.mock.calls.map(([item]) => item.id)).toEqual(['pronta', 'fim'])
  expect(calls.onStartTask).not.toHaveBeenCalled()
  click('Tentar de novo: Tarefa falhou')
  expect(calls.onStartTask.mock.calls.map(([item]) => item.id)).toEqual(['falhou'])
})

it('Começar fica no rodapé, longe do nome do agente, e o rodapé já existe antes dele', () => {
  const card = () => container.querySelectorAll('article')[0]
  expect(card().querySelector('.kanban-card-foot')).toBeTruthy()
  focus('Tarefa fila: Escolher tarefa')
  expect(card().querySelector('.kanban-card-foot')!.querySelector('.kanban-card-action')).toBeTruthy()
  expect(card().querySelector('.kanban-card-head')!.querySelector('.kanban-card-action')).toBeFalsy()
})

it('clicar no custo ou no ponto de trabalhando agora, que têm dica, também abre o cartão', () => {
  for (const title of ['Custo da tarefa', 'Agente trabalhando agora']) {
    act(() => { container.querySelector('.kanban-shell')!.querySelectorAll('p, span').find((item) => item.getAttribute('title') === title)!.dispatchEvent(new MiniEvent('click', { button: 0 })) })
  }
  expect(calls.onOpenAgentSession.mock.calls).toEqual([['dev', 'fazendo'], ['dev', 'fazendo']])
  expect(calls.onStartTask).not.toHaveBeenCalled()
})

it('o aviso de quem só lê tem ícone além do texto e trava o Começar', () => {
  focus('Tarefa leitura: Escolher tarefa')
  const warning = container.querySelector('.kanban-card-warning')!
  expect(warning.textContent).toBe(`!${CURSOR_WRITE_BLOCK_MESSAGE}`)
  expect(warning.querySelector('i')!.getAttribute('aria-hidden')).toBe('true')
  expect(labelled('Começar: Tarefa leitura')!.disabled).toBe(true)
})
