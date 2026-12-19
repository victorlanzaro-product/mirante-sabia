import type { AdeAgentRow } from './ade-model'
import type { NeedsYou } from './project-attention'
import type { AppView } from './app-views'
import { compareRequests, type OperationalRequest } from './operational-projection'

/**
 * G5 · "Próximo que precisa de mim". Só navega: lê a fila já derivada dos eventos
 * (adeAgentRows → attentionQueue) e nunca decide, aprova ou muda permissão.
 */
export interface RequestItem {
  key: string; agentId: string; agentName: string; reason: string; needsYou: NeedsYou
  /** Presente quando a fila vem da projeção operacional (P2). */
  request?: OperationalRequest
}

/** Identidade do pedido: o mesmo agente com outro motivo, aprovação ou plano é outro pedido. */
export function requestKey(agentId: string, item: NeedsYou): string {
  return [agentId, item.reason, item.since, item.taskId ?? '', item.approvalId ?? '', item.planId ?? '', item.executionId ?? ''].concat(item.requestId ? [item.requestId] : []).join('|')
}

/**
 * A fila de pedidos, humano já fora.
 * - Linhas sem `requests` (forma legada): um pedido por agente, na ordem da lista lateral.
 * - Linhas com `requests` (P2, `adeAgentRows(..., projection)`): um item POR PEDIDO, inclusive
 *   vários do mesmo agente, mais antigo primeiro (`compareRequests`).
 */
export function requestQueue(rows: AdeAgentRow[]): RequestItem[] {
  const humanFree = rows.filter((row) => row.runtime !== 'human')
  if (humanFree.some((row) => row.requests)) {
    return humanFree.flatMap((row) => (row.requests ?? []).map((request) => ({ row, request })))
      .sort((a, b) => compareRequests(a.request, b.request))
      .map(({ row, request }) => ({ key: requestKey(row.id, request.needsYou), agentId: row.id, agentName: row.name, reason: request.label, needsYou: request.needsYou, request }))
  }
  return humanFree.filter((row) => row.needsYou).map((row) => ({
    key: requestKey(row.id, row.needsYou!), agentId: row.id, agentName: row.name, reason: row.reason ?? '', needsYou: row.needsYou!
  }))
}

export type NextRequestStep =
  | { kind: 'loading'; text: string }
  | { kind: 'empty'; text: string }
  | { kind: 'item'; item: RequestItem; index: number; total: number; only: boolean; order: string[]; text: string }

export const EMPTY_TEXT = 'Nenhum pedido neste projeto'
export const LOADING_TEXT = 'Carregando projeto'

/**
 * Próximo pedido a partir do atual. `previous` é a fila vista na chamada anterior: se o
 * pedido atual sumiu, segue ao primeiro sucessor dele que ainda existe; sem referência, o primeiro.
 */
export function nextRequest(queue: RequestItem[], loading: boolean, current?: { key: string; order: string[] }): NextRequestStep {
  if (loading) return { kind: 'loading', text: LOADING_TEXT }
  if (!queue.length) return { kind: 'empty', text: EMPTY_TEXT }
  const keys = queue.map((item) => item.key)
  let index = 0
  if (current) {
    const at = keys.indexOf(current.key)
    if (at >= 0) index = (at + 1) % keys.length
    else {
      const from = current.order.indexOf(current.key)
      const successor = from < 0 ? undefined : [...current.order.slice(from + 1), ...current.order.slice(0, from)].find((key) => keys.includes(key))
      index = successor ? keys.indexOf(successor) : 0
    }
  }
  const item = queue[index]
  const only = queue.length === 1 && current?.key === item.key
  return { kind: 'item', item, index, total: queue.length, only, order: keys, text: only ? `Único pedido · ${item.agentName} · ${item.reason}` : `${item.agentName} · ${item.reason} · pedido ${index + 1} de ${queue.length}` }
}

/**
 * Revalida o pedido escolhido que ainda espera foco. `null`: continua na fila, nada muda.
 * Senão o passo que o substitui: o próximo válido na ordem vista, ou a fila vazia.
 */
export function revalidatePending(queue: RequestItem[], pending: { key: string; order: string[] }): NextRequestStep | null {
  if (queue.some((item) => item.key === pending.key)) return null
  return nextRequest(queue, false, pending)
}

/**
 * O aviso "Pedido não está mais pendente" guarda o projeto e as chaves da fila do momento em que apareceu.
 * Continua enquanto nada novo entra na fila; some quando entra um pedido que não estava nela ou o projeto muda.
 * A fila que só encolhe ou se refaz não apaga o aviso.
 */
export function requestNoticeSurvives(notice: { projectId?: string; keys: readonly string[] }, projectId: string | undefined, queueKeys: readonly string[]): boolean {
  if (notice.projectId !== projectId) return false
  return queueKeys.every((key) => notice.keys.includes(key))
}

/** Atalho de próximo pedido (padrão F8, ou Alt+N / Alt+J), sem repetição e fora de composição de texto. */
export function isNextRequestKey(
  event: { type?: string; key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat: boolean; isComposing?: boolean; keyCode?: number; defaultPrevented?: boolean },
  shortcut: 'F8' | 'Alt+N' | 'Alt+J' = 'F8'
): boolean {
  if (event.type && event.type !== 'keydown') return false
  if (event.repeat || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return false
  if (shortcut === 'F8') {
    return event.key === 'F8' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey
  }
  const expectedKey = shortcut === 'Alt+N' ? 'n' : 'j'
  return event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && event.key.toLowerCase() === expectedKey
}

/** Campos, seletores, conteúdo editável e o terminal inteiro ficam com a tecla. */
const PROTECTED = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="listbox"], [role="spinbutton"], .ade-terminal, .xterm'

export interface FocusContext { target: Element | null; modalOpen: boolean }
export function focusAllowsShortcut({ target, modalOpen }: FocusContext): boolean {
  if (modalOpen) return false
  return !target?.closest?.(PROTECTED)
}

/** F8 vale nas três formas de ver a sessão. */
export const shortcutViews: ReadonlyArray<AppView> = ['ade', 'office', 'split']

/** Onde o foco deve pousar para o pedido: plano abre a proposta; o resto fica no título do cartão. */
export function focusTargetFor(item: NeedsYou, pendingPlanId?: string): 'plan' | 'request' {
  return item.action === 'review_plan' && item.planId && item.planId === pendingPlanId ? 'plan' : 'request'
}
