import type { OperationalRequest, RequestKind } from './operational-projection'

export type CurrentRequestDiffLine = { kind: 'add' | 'del' | 'ctx'; text: string }
export type CurrentRequestActionLabels = Record<RequestKind, string>

export interface CurrentRequestInput {
  requests: OperationalRequest[]
  /** O pedido desse agente tem prioridade; sem ele, a primeira solicitação da fila aparece. */
  focusAgentId?: string
  /** Só é fornecido quando o agente em foco está trabalhando ou revisando. */
  activeAgent?: { id: string; name: string; state: 'running' | 'reviewing'; liveActivity: string }
  /** Quantos agentes estão trabalhando ou revisando, para a mensagem de espera. */
  workingAgentCount?: number
  review?: { testSummary?: string; diff?: CurrentRequestDiffLine[] }
  /** Rótulos já usados em `Workspace.tsx`; o modelo recebe esse mapa, sem duplicá-lo. */
  requestAction: CurrentRequestActionLabels
}

export type CurrentRequestView =
  | {
      kind: 'request'
      title: string
      subtitle?: string
      facts: Array<{ text: string; tone: 'positive' | 'neutral' }>
      diff: CurrentRequestDiffLine[]
      diffHasMore: boolean
      primary: { label: string; requestId: string }
      secondary: Array<{ label: string; id: string }>
    }
  | { kind: 'active'; title: string; detail: string; stop: { label: 'Parar'; agentId: string } }
  | { kind: 'idle'; title: 'Nada espera por você'; detail: string }

const MAX_DIFF_LINES = 12

/** Projeta o pedido em foco; se não houver, mostra o próximo da fila ou o estado ativo. */
export function currentRequestView(input: CurrentRequestInput): CurrentRequestView {
  const focusedRequest = input.focusAgentId
    ? input.requests.find((request) => request.agentId === input.focusAgentId)
    : undefined
  const selected = focusedRequest ?? input.requests[0]

  if (selected) {
    const diff = input.review?.diff ?? []
    return {
      kind: 'request',
      title: selected.label,
      ...(selected.detail ? { subtitle: selected.detail } : {}),
      facts: input.review?.testSummary ? [{ text: input.review.testSummary, tone: 'neutral' }] : [],
      diff: diff.slice(0, MAX_DIFF_LINES),
      diffHasMore: diff.length > MAX_DIFF_LINES,
      primary: { label: input.requestAction[selected.kind], requestId: selected.id },
      secondary: input.requests
        .filter((request) => request.id !== selected.id)
        .map((request) => ({ label: input.requestAction[request.kind], id: request.id }))
    }
  }

  const active = input.activeAgent
  if (active && active.id === input.focusAgentId) {
    return {
      kind: 'active',
      title: `${active.name} está ${active.state === 'reviewing' ? 'revisando' : 'trabalhando'}`,
      detail: active.liveActivity,
      stop: { label: 'Parar', agentId: active.id }
    }
  }

  const count = input.workingAgentCount ?? 0
  return {
    kind: 'idle',
    title: 'Nada espera por você',
    detail: `${count} ${count === 1 ? 'agente segue' : 'agentes seguem'} trabalhando. O Mirante avisa quando algo precisar de decisão.`
  }
}
