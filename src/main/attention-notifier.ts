import type { DomainEvent } from '../shared/domain'
import { stageInSentence } from '../renderer/src/stage-names'

export interface AttentionNotice { projectId: string; title: string; body: string }

export interface AttentionNotifierDeps {
  subscribe(listener: (event: DomainEvent) => void): () => void
  /** Projetos acompanhados (abertos na faixa). */
  projectIds(): string[]
  projectName(projectId: string): Promise<string | undefined>
  requests(projectId: string): Promise<Array<{ id: string; label: string }>>
  /** A pessoa já está olhando este projeto: janela em foco e projeto ativo. */
  isWatching(projectId: string): boolean
  notify(notice: AttentionNotice): void
  setBadge(count: number): void
  /** Agrupa rajadas de eventos de um projeto antes de recalcular. */
  delayMs?: number
}

/**
 * Avisa fora do app quando surge pedido novo em qualquer projeto aberto, inclusive os fora de foco.
 * Compara pelo id do pedido, não pela contagem: um pedido resolvido e outro novo no mesmo instante
 * ainda geram aviso. Os pedidos que já existiam ao abrir o app não geram aviso.
 */
export function createAttentionNotifier(deps: AttentionNotifierDeps) {
  const known = new Map<string, Set<string>>()
  const counts = new Map<string, number>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const delay = deps.delayMs ?? 500
  let stopped = false

  const updateBadge = () => {
    const open = new Set(deps.projectIds())
    deps.setBadge([...counts].filter(([id]) => open.has(id)).reduce((total, [, count]) => total + count, 0))
  }

  const check = async (projectId: string, announce: boolean) => {
    const requests = await deps.requests(projectId)
    // Primeira leitura de um projeto é a linha de base: o que ele já tinha não é novidade.
    if (!known.has(projectId)) announce = false
    const previous = known.get(projectId) ?? new Set<string>()
    const fresh = requests.filter((request) => !previous.has(request.id))
    known.set(projectId, new Set(requests.map((request) => request.id)))
    counts.set(projectId, requests.length)
    updateBadge()
    if (!announce || stopped || !fresh.length || deps.isWatching(projectId)) return
    const name = await deps.projectName(projectId) ?? 'Projeto'
    const body = fresh.length === 1 ? fresh[0].label : `${fresh[0].label} e mais ${fresh.length - 1}`
    deps.notify({ projectId, title: `${name} está ${stageInSentence('needsYou')}`, body })
  }

  const schedule = (projectId: string) => {
    if (stopped || timers.has(projectId) || !deps.projectIds().includes(projectId)) return
    timers.set(projectId, setTimeout(() => {
      timers.delete(projectId)
      void check(projectId, true).catch(() => undefined)
    }, delay))
  }

  const unsubscribe = deps.subscribe((event) => schedule(event.projectId))
  const ready = Promise.all(deps.projectIds().map((id) => check(id, false).catch(() => undefined))).then(() => undefined)

  return {
    ready,
    /** Recalcula sem avisar (ex.: projeto aberto ou fechado na faixa). */
    refresh: (projectId: string) => check(projectId, false).catch(() => undefined),
    stop() {
      stopped = true
      unsubscribe()
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }
}
