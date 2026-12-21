import type { OfficeSceneModel } from '../office-scene-model'
import type { RequestKind } from '../operational-projection'
import type { UiState } from '../ui'

const SPEAKING: ReadonlySet<UiState> = new Set(['needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed', 'running', 'reviewing'])

/** Uma linha para o balão. Corta no último espaço que ainda cabe; senão, no limite. */
export function oneLine(text: string, max = 42): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const room = max - 1
  const cut = flat.slice(0, room)
  const space = cut.lastIndexOf(' ')
  const head = (space > room / 2 ? cut.slice(0, space) : cut).trimEnd()
  return `${head}…`
}

/** Último trecho do alvo (arquivo ou comando) no tamanho do monitor. */
export function screenName(target: string | undefined): string | undefined {
  const trimmed = target?.replace(/\s+/g, ' ').trim()
  if (!trimmed) return undefined
  const base = trimmed.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? trimmed
  return oneLine(base, 14)
}

const REQUEST_BUBBLE: Partial<Record<RequestKind, { state: UiState; text: string }>> = {
  delivery_approval: { state: 'delivery_ready', text: 'Revisar entrega' },
  delivery_integration: { state: 'delivery_ready', text: 'Integrar entrega' },
  plan: { state: 'plan_pending', text: 'Revisar plano' },
  ci_fix: { state: 'needs_you', text: 'CI falhou' }
}

/**
 * Texto curto do balão para um pedido de decisão, pelo tipo real do pedido. Só vale para
 * entrega e plano, e só quando o estado do agente é o do mesmo pedido. Falha, bloqueio e
 * os outros estados seguem com o motivo. O motivo completo fica na placa e no nome acessível.
 */
export function requestBubbleText(state: UiState, kind: RequestKind | undefined): string | undefined {
  const entry = kind ? REQUEST_BUBBLE[kind] : undefined
  return entry && entry.state === state ? entry.text : undefined
}

/**
 * Frase do balão. Sem sinal é fixo. Falha e bloqueio preferem o motivo.
 * Pendência usa o detalhe, a última instrução ou o rótulo. Trabalhando, só a instrução.
 */
export function deskLine(input: { state: UiState; reason?: string; detail?: string; instruction?: string; requestKind?: RequestKind }): string | undefined {
  if (input.state === 'no_signal') return 'Sem sinal'
  if (!SPEAKING.has(input.state)) return undefined
  const short = requestBubbleText(input.state, input.requestKind)
  if (short) return short
  const text = input.state === 'failed' || input.state === 'blocked'
    ? input.detail || input.reason
    : input.state === 'running' || input.state === 'reviewing'
      ? input.instruction
      : input.detail || input.instruction || input.reason
  return text ? oneLine(text) : undefined
}

/** Arquivo no monitor só enquanto o agente trabalha ou revisa e há um alvo. */
export function deskScreen(state: UiState, target?: string): string | undefined {
  if (state !== 'running' && state !== 'reviewing') return undefined
  return screenName(target)
}

/** O balão acompanha o sprite: na mesa do anfitrião, some da mesa vazia. */
export function visibleBubble(line: string | undefined, away: boolean, hostOnThisPage: boolean): string | undefined {
  if (!line || (away && hostOnThisPage)) return undefined
  return line
}

/** Depois disto a digitação desacelera. Antes dos dois minutos de "Sem sinal". */
export const FATIGUE_TIRING_MS = 40_000
/** Depois disto o ombro cai e o monitor enfraquece. */
export const FATIGUE_SLUMPED_MS = 80_000

export type DeskFatigue = 'tiring' | 'slumped'

/**
 * Cansaço de quem ainda está em execução. `undefined` é digitação firme
 * (ou um estado que não trabalha). O corte de "Sem sinal" continua em dois minutos.
 */
export function deskFatigue(input: { state: UiState; lastSignalAt?: string; now: number }): DeskFatigue | undefined {
  if (input.state !== 'running' && input.state !== 'reviewing') return undefined
  const elapsed = input.now - Date.parse(input.lastSignalAt ?? '')
  if (!input.lastSignalAt || Number.isNaN(elapsed) || elapsed < FATIGUE_TIRING_MS) return undefined
  return elapsed < FATIGUE_SLUMPED_MS ? 'tiring' : 'slumped'
}

const ATTENTION_STATES: ReadonlySet<UiState> = new Set(['needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed'])

export interface DeskCue {
  agentId: string
  state: UiState
  since?: string
  fatigue?: DeskFatigue
  mirante?: boolean
}

function oldest(items: readonly DeskCue[]): DeskCue | undefined {
  return [...items].sort((left, right) => (left.since ?? '\uffff').localeCompare(right.since ?? '\uffff') || left.agentId.localeCompare(right.agentId))[0]
}

/** A mesa que espera há mais tempo vem para a frente. */
export function forwardDesk(seats: readonly DeskCue[]): string | undefined {
  return oldest(seats.filter((seat) => !seat.mirante && ATTENTION_STATES.has(seat.state)))?.agentId
}

/** O sabiá pousa em quem precisa de você; se ninguém precisa, em quem está calado há mais tempo. */
export function miranteWatch(seats: readonly DeskCue[]): { id: string; agentId: string } | undefined {
  const people = seats.filter((seat) => !seat.mirante)
  const attention = oldest(people.filter((seat) => ATTENTION_STATES.has(seat.state)))
  if (attention) return { id: `attention:${attention.agentId}`, agentId: attention.agentId }
  const quiet = oldest(people.filter((seat) => seat.fatigue === 'tiring' || seat.fatigue === 'slumped'))
  if (quiet) return { id: `quiet:${quiet.agentId}:${quiet.fatigue}`, agentId: quiet.agentId }
  return undefined
}

export function needsApproach(state: UiState): boolean {
  return ATTENTION_STATES.has(state)
}

export interface DeskBounds { x: number; y: number; width: number; height: number }
export interface CardSize { width: number; height: number }
export interface RoomBounds { width: number; height: number }
export type CardPlacement = { x: number; y: number; side: 'above' | 'below' | 'left' | 'right' } | { side: 'panel' }

function validRect(rect: DeskBounds): boolean {
  return [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) && rect.x >= 0 && rect.y >= 0 && rect.width > 0 && rect.height > 0
}

function overlaps(left: DeskBounds, right: DeskBounds): boolean {
  return left.x < right.x + right.width && left.x + left.width > right.x &&
    left.y < right.y + right.height && left.y + left.height > right.y
}

/** Escolhe um dos quatro lados livres da mesa; se nenhum couber sem colisão, usa painel fixo. */
export function cardPlacement(input: {
  desk: DeskBounds
  otherDesks: readonly DeskBounds[]
  card: CardSize
  room: RoomBounds
  gap?: number
}): CardPlacement {
  const { desk, otherDesks, card, room } = input
  const gap = input.gap ?? 12
  if (!validRect(desk) || ![card.width, card.height, room.width, room.height, gap].every(Number.isFinite) ||
      card.width <= 0 || card.height <= 0 || room.width <= 0 || room.height <= 0 || gap < 0 ||
      desk.x + desk.width > room.width || desk.y + desk.height > room.height || otherDesks.some((other) => !validRect(other))) {
    return { side: 'panel' }
  }

  const centeredX = desk.x + (desk.width - card.width) / 2
  const centeredY = desk.y + (desk.height - card.height) / 2
  const candidates: readonly CardPlacement[] = [
    { x: centeredX, y: desk.y - card.height - gap, side: 'above' },
    { x: centeredX, y: desk.y + desk.height + gap, side: 'below' },
    { x: desk.x + desk.width + gap, y: centeredY, side: 'right' },
    { x: desk.x - card.width - gap, y: centeredY, side: 'left' }
  ]

  return candidates.find((candidate) => {
    if (candidate.side === 'panel') return false
    const rect: DeskBounds = { x: candidate.x, y: candidate.y, width: card.width, height: card.height }
    return rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= room.width && rect.y + rect.height <= room.height &&
      !overlaps(rect, desk) && otherDesks.every((other) => !overlaps(rect, other))
  }) ?? { side: 'panel' }
}

export type VisitPhase = 'waiting' | 'joined'

export interface DeskVisit {
  guestId: string
  hostId: string
  kind: 'consultation' | 'review'
  /** `waiting`: execução na fila, parado ao lado. `joined`: já entrou na mesa. */
  phase: VisitPhase
}

/**
 * Quem está em consulta ou revisão aparece na mesa do responsável pela tarefa.
 * Na fila, fica parado ao lado; quando a execução começa, entra. Ninguém visita a própria mesa.
 */
export function collaborationVisits(
  scene: Pick<OfficeSceneModel, 'rooms' | 'agents'>,
  assigneeByTask: ReadonlyMap<string, string>,
  executionStatus: ReadonlyMap<string, string> = new Map()
): DeskVisit[] {
  const visits: DeskVisit[] = []
  for (const room of scene.rooms) {
    const hostId = assigneeByTask.get(room.taskId)
    if (!hostId) continue
    for (const guestId of room.participantAgentIds) {
      if (guestId === hostId) continue
      const guest = scene.agents.find((agent) => agent.id === guestId)
      if (!guest || (guest.visualState !== 'reviewing' && guest.visualState !== 'consulting')) continue
      const phase: VisitPhase = guest.executionId && executionStatus.get(guest.executionId) === 'queued' ? 'waiting' : 'joined'
      visits.push({ guestId, hostId, kind: room.sessionKind, phase })
    }
  }
  return visits
}
