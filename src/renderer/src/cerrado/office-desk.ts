import type { OfficeSceneModel } from '../office-scene-model'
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

/**
 * Frase do balão. Sem sinal é fixo. Falha e bloqueio preferem o motivo.
 * Pendência usa o detalhe, a última instrução ou o rótulo. Em execução, só a instrução.
 */
export function deskLine(input: { state: UiState; reason?: string; detail?: string; instruction?: string }): string | undefined {
  if (input.state === 'no_signal') return 'Sem sinal'
  if (!SPEAKING.has(input.state)) return undefined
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

export interface DeskVisit {
  guestId: string
  hostId: string
  kind: 'consultation' | 'review'
}

/**
 * Quem está em consulta ou revisão aparece na mesa do responsável pela tarefa.
 * Sem execução ativa não há visita, e ninguém visita a própria mesa.
 */
export function collaborationVisits(
  scene: Pick<OfficeSceneModel, 'rooms' | 'agents'>,
  assigneeByTask: ReadonlyMap<string, string>
): DeskVisit[] {
  const visits: DeskVisit[] = []
  for (const room of scene.rooms) {
    const hostId = assigneeByTask.get(room.taskId)
    if (!hostId) continue
    for (const guestId of room.participantAgentIds) {
      if (guestId === hostId) continue
      const guest = scene.agents.find((agent) => agent.id === guestId)
      if (!guest || (guest.visualState !== 'reviewing' && guest.visualState !== 'consulting')) continue
      visits.push({ guestId, hostId, kind: room.sessionKind })
    }
  }
  return visits
}
