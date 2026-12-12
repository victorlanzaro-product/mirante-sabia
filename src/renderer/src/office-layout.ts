import type { OfficeAgent, OfficeRoom, OfficeSceneModel, OfficeStation } from './office-scene-model'

export const OFFICE_WIDTH = 960
export const OFFICE_HEIGHT = 540
// Rendered bounds include the one pixel Pixi stroke around the callout shape.
export const ACTIVITY_BUBBLE_RENDER_WIDTH = 153
export const ACTIVITY_BUBBLE_RENDER_HEIGHT = 35
export const OFFICE_STATE_FONT_SIZE = 10
export const OFFICE_STATE_LINE_HEIGHT = 13
const OFFICE_LABEL_PADDING = 3

export interface OfficePoint { x: number; y: number }
export interface OfficeRect extends OfficePoint { width: number; height: number }

export interface OfficeOverlayRequest {
  id: string
  anchor: OfficePoint
  index: number
  sideLabel: boolean
  maestro: boolean
  name?: string
  state: string
  secondary?: string
  activity?: boolean
  speech?: boolean
}

export interface OfficeOverlayPlacement {
  labels: { rect: OfficeRect; name?: OfficePoint; state: OfficePoint; secondary?: OfficePoint }
  activity?: OfficeRect
  speech?: OfficeSpeechPlacement
}

export interface OfficeSpeechPlacement extends OfficeRect {
  tailSide: 'top' | 'right' | 'bottom' | 'left'
  tailOffset: number
}

/** Conservative system-ui text bounds used by both the Pixi overlay and layout QA. */
export function officeTextWidth(text: string, fontSize: number): number {
  return [...text].reduce((width, character) => width + (/[ilI.,:;'|! ]/.test(character) ? 0.28 : /[mwMW@%]/.test(character) ? 0.8 : 0.53) * fontSize, 0)
}

function officeShortLabel(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export function officeStaticLabelRects(scene: OfficeSceneModel): OfficeRect[] {
  const labels = [
    { text: 'Sala do Maestro', x: 44, y: 40, size: 11, height: 14 },
    { text: 'Comando e delegação', x: 44, y: 57, size: 9, height: 11 },
    { text: 'Salas de colaboração', x: 700, y: 40, size: 11, height: 14 },
    { text: 'Consulta · review · handoff', x: 700, y: 57, size: 9, height: 11 },
    { text: 'Baias e tarefas', x: 316, y: 196, size: 11, height: 14 },
    { text: 'Área de descanso', x: 44, y: 400, size: 11, height: 14 },
    { text: 'Arquivo', x: 48, y: 212, size: 9, height: 11 }
  ].map(({ text, x, y, size, height }) => ({ x, y, width: officeTextWidth(text, size) + 3, height }))
  const stations = scene.stations.flatMap((station) => {
    const point = stationPosition(station)
    const status = station.alert === 'blocked' ? 'Bloqueado' : station.alert === 'gate' ? 'Aguarda decisão' : station.status.replace('_', ' ')
    const statusSize = station.alert === 'gate' || station.alert === 'blocked' ? 11 : 9
    return [
      { x: point.x + 4, y: point.y - 22, width: officeTextWidth(officeShortLabel(station.taskLabel, 18), 10) + 3, height: 12 },
      { x: point.x + 4, y: point.y - 10, width: officeTextWidth(status, statusSize) + 3, height: 13 }
    ]
  })
  const rooms = [0, 1, 2].flatMap((slot) => {
    const room = scene.rooms.find((item) => item.slot === slot)
    const text = room ? officeShortLabel(room.taskLabel, 14) : `Sala ${String.fromCharCode(65 + slot)} · livre`
    return [
      { x: 698 + slot * 82, y: 148, width: Math.min(74, officeTextWidth(text, 9) + 3), height: 18 },
      ...(room ? [{ x: 698 + slot * 82, y: 166, width: officeTextWidth(room.sessionKind === 'review' ? 'Review' : 'Consulta', 9) + 3, height: 11 }] : [])
    ]
  })
  return [...labels, ...stations, ...rooms]
}

const overlayOffsets = (() => {
  const points: OfficePoint[] = []
  for (let y = -240; y <= 240; y += 12) for (let x = -240; x <= 240; x += 12) points.push({ x, y })
  return points.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || a.y - b.y || a.x - b.x)
})()

function withinOffice(rect: OfficeRect): boolean {
  return rect.x >= 16 && rect.y >= 16 && rect.x + rect.width <= OFFICE_WIDTH - 16 && rect.y + rect.height <= OFFICE_HEIGHT - 16
}

function rectsOverlap(left: OfficeRect, right: OfficeRect): boolean {
  return left.x < right.x + right.width && left.x + left.width > right.x && left.y < right.y + right.height && left.y + left.height > right.y
}

function speechTail(rect: OfficeRect, anchor: OfficePoint): Pick<OfficeSpeechPlacement, 'tailSide' | 'tailOffset'> {
  const dx = anchor.x - (rect.x + rect.width / 2)
  const dy = anchor.y - (rect.y + rect.height / 2)
  if (Math.abs(dx) / rect.width > Math.abs(dy) / rect.height) {
    return { tailSide: dx < 0 ? 'left' : 'right', tailOffset: Math.max(10, Math.min(rect.height - 10, anchor.y - rect.y)) }
  }
  return { tailSide: dy < 0 ? 'top' : 'bottom', tailOffset: Math.max(12, Math.min(rect.width - 12, anchor.x - rect.x)) }
}

function placeOverlay(preferred: OfficeRect, occupied: OfficeRect[], previous?: OfficeRect): OfficeRect {
  if (previous) {
    const stable = { ...preferred, x: previous.x, y: previous.y }
    if (withinOffice(stable) && occupied.every((rect) => !rectsOverlap(stable, rect))) return stable
  }
  for (const offset of overlayOffsets) {
    const candidate = { ...preferred, x: preferred.x + offset.x, y: preferred.y + offset.y }
    if (withinOffice(candidate) && occupied.every((rect) => !rectsOverlap(candidate, rect))) return candidate
  }
  return preferred
}

/** Place visible office overlays near the characters while avoiding occupied regions. */
export function layoutOfficeOverlays(requests: OfficeOverlayRequest[], previous?: Map<string, OfficeOverlayPlacement>, fixedObstacles: OfficeRect[] = []): Map<string, OfficeOverlayPlacement> {
  const occupied: OfficeRect[] = [...fixedObstacles, ...requests.map(({ anchor }) => ({ x: anchor.x - 18, y: anchor.y - 25, width: 36, height: 50 }))]
  const placements = new Map<string, OfficeOverlayPlacement>()
  const pending = requests.flatMap((request) => {
    const { anchor, index, sideLabel, maestro, name, state, secondary } = request
    const statusX = sideLabel ? -62 : -18
    const statusY = sideLabel ? 12 : 36
    const nameX = maestro ? -26 : sideLabel ? -62 : -12
    const nameY = sideLabel ? 0 : maestro ? 0 : 24
    const nameWidth = name ? officeTextWidth(name, maestro ? 10 : 9) : 0
    const stateWidth = officeTextWidth(state, OFFICE_STATE_FONT_SIZE)
    const secondaryWidth = secondary ? officeTextWidth(secondary, 9) : 0
    const left = Math.min(name ? nameX : statusX, statusX, secondary ? statusX : Number.POSITIVE_INFINITY)
    const top = Math.min(name ? nameY : statusY, statusY, secondary ? (sideLabel ? 24 : 47) : Number.POSITIVE_INFINITY)
    const right = Math.max(name ? nameX + nameWidth : 0, statusX + stateWidth, secondary ? statusX + secondaryWidth : 0)
    const bottom = Math.max(name ? nameY + 11 : 0, statusY + 10, secondary ? (sideLabel ? 24 : 47) + 11 : 0)
    const label = {
      preferred: { x: anchor.x + left - OFFICE_LABEL_PADDING, y: anchor.y + top - OFFICE_LABEL_PADDING, width: right - left + OFFICE_LABEL_PADDING * 2, height: bottom - top + OFFICE_LABEL_PADDING * 2 },
      relative: { left, top, nameX: nameX - left + OFFICE_LABEL_PADDING, nameY: nameY - top + OFFICE_LABEL_PADDING, stateX: statusX - left + OFFICE_LABEL_PADDING, stateY: statusY - top + OFFICE_LABEL_PADDING, secondaryX: statusX - left + OFFICE_LABEL_PADDING, secondaryY: (sideLabel ? 24 : 47) - top + OFFICE_LABEL_PADDING },
      request
    }
    const result: Array<{ id: string; kind: 'speech' | 'activity' | 'labels'; preferred: OfficeRect; request: OfficeOverlayRequest; relative?: typeof label.relative }> = []
    if (request.speech) {
      const offset = instructionBubblePosition(anchor.x > OFFICE_WIDTH - 190)
      result.push({ id: request.id, kind: 'speech', preferred: { x: anchor.x + offset.x - 0.5, y: anchor.y + offset.y - 0.5, width: 159, height: 39 }, request })
    }
    if (request.activity) {
      const offset = activityBubblePosition(sideLabel, index)
      result.push({ id: request.id, kind: 'activity', preferred: { x: anchor.x + offset.x - 0.5, y: anchor.y + offset.y - 2, width: ACTIVITY_BUBBLE_RENDER_WIDTH, height: ACTIVITY_BUBBLE_RENDER_HEIGHT + 4 }, request })
    }
    result.push({ id: request.id, kind: 'labels', preferred: label.preferred, request, relative: label.relative })
    return result
  }).sort((a, b) => ({ speech: 0, activity: 1, labels: 2 }[a.kind] - { speech: 0, activity: 1, labels: 2 }[b.kind]) || a.request.index - b.request.index || a.id.localeCompare(b.id))

  for (const item of pending) {
    const previousPlacement = previous?.get(item.id)
    const previousRect = item.kind === 'labels' ? previousPlacement?.labels.rect : previousPlacement?.[item.kind]
    const rect = placeOverlay(item.preferred, occupied, previousRect)
    occupied.push(rect)
    const placement = placements.get(item.id) ?? { labels: { rect, state: { x: 0, y: 0 } } }
    if (item.kind === 'labels' && item.relative) {
      const { anchor, name, secondary } = item.request
      placement.labels = {
        rect,
        ...(name ? { name: { x: rect.x + item.relative.nameX, y: rect.y + item.relative.nameY } } : {}),
        state: { x: rect.x + item.relative.stateX, y: rect.y + item.relative.stateY },
        ...(secondary ? { secondary: { x: rect.x + item.relative.secondaryX, y: rect.y + item.relative.secondaryY } } : {})
      }
    } else if (item.kind === 'activity') placement.activity = rect
    else if (item.kind === 'speech') placement.speech = { ...rect, ...speechTail(rect, item.request.anchor) }
    placements.set(item.id, placement)
  }
  return placements
}

/** Activity callouts stay above the name/state captions at every desk type. */
export function activityBubblePosition(sideLabel: boolean, lane = 0): OfficePoint {
  // Keep every hot-desk lane above Maestro instructions and the agent labels.
  // Free-standing agents use their own upper-left lane.
  return { x: sideLabel ? 18 : -150, y: sideLabel ? -100 - (lane % 3) * 42 : -112 + (lane % 3) * 38 }
}

export function instructionBubblePosition(nearRightEdge: boolean): OfficePoint { return { x: nearRightEdge ? -178 : 18, y: -58 } }

export const orchestratorDesk: OfficePoint = { x: 142, y: 112 }
export const orchestratorVisitor: OfficePoint = { x: 292, y: 132 }

export function maestroVisitorPosition(slot: number): OfficePoint {
  return { x: orchestratorVisitor.x + (slot % 3) * 22, y: orchestratorVisitor.y + (slot % 3) * 16 }
}

const routeNodes: Record<string, OfficePoint> = {
  'upper-left': { x: 304, y: 204 },
  hub: { x: 480, y: 204 },
  'room-lobby': { x: 660, y: 204 },
  'lower-left': { x: 300, y: 356 },
  'lower-hub': { x: 480, y: 356 },
  'lower-right': { x: 660, y: 356 },
  'rest-door': { x: 280, y: 438 },
  'maestro-door': orchestratorVisitor
}

const routeEdges: Record<string, string[]> = {
  'upper-left': ['hub', 'lower-left', 'maestro-door'],
  hub: ['upper-left', 'room-lobby', 'lower-hub'],
  'room-lobby': ['hub', 'lower-right'],
  'lower-left': ['upper-left', 'lower-hub', 'rest-door'],
  'lower-hub': ['lower-left', 'lower-right', 'hub'],
  'lower-right': ['lower-hub', 'room-lobby'],
  'rest-door': ['lower-left'],
  'maestro-door': ['upper-left']
}

export function stationPosition(station: Pick<OfficeStation, 'slot'>): OfficePoint {
  const column = station.slot % 4
  const row = Math.floor(station.slot / 4)
  // Keep the third row clear of the stage footer: labels and status captions
  // need a little more headroom than the furniture alone.
  return { x: 316 + column * 150, y: 234 + row * 82 }
}

export function stationSeatPosition(station: Pick<OfficeStation, 'slot'>): OfficePoint {
  const desk = stationPosition(station)
  return { x: desk.x + 48, y: desk.y + 64 }
}

export function roomPosition(room: Pick<OfficeRoom, 'slot'>, participantIndex = 0): OfficePoint {
  const roomColumn = room.slot % 3
  const roomRow = Math.floor(room.slot / 3)
  return { x: 720 + roomColumn * 82 + (participantIndex % 2) * 22, y: 118 + roomRow * 66 + Math.floor(participantIndex / 2) * 22 }
}

export function restPosition(index: number): OfficePoint {
  // The rest area is a compact 3x2 grid with a full label line between rows.
  // This prevents names/status captions from being cut or merged when all
  // twelve agents are present in the fixture.
  return { x: 62 + (index % 3) * 66, y: 434 + Math.floor(index / 3) * 36 }
}

export function circulationPosition(index: number): OfficePoint {
  const positions: OfficePoint[] = [
    { x: 330, y: 214 }, { x: 410, y: 214 }, { x: 540, y: 214 }, { x: 620, y: 214 },
    { x: 296, y: 348 }, { x: 470, y: 348 }, { x: 650, y: 348 }, { x: 820, y: 348 }
  ]
  return positions[index % positions.length]
}

export function targetForAgent(agent: OfficeAgent, scene: OfficeSceneModel, agentIndex: number): OfficePoint {
  if (agent.destinationId.startsWith('maestro-visitor-')) {
    return maestroVisitorPosition(Number(agent.destinationId.slice('maestro-visitor-'.length)) || 0)
  }
  if (agent.zone === 'orchestrator-office') return orchestratorDesk
  if (agent.zone === 'rest-area') return restPosition(agentIndex)
  if (agent.zone === 'circulation') return circulationPosition(agentIndex)
  if (agent.zone === 'hot-desk') {
    const station = scene.stations.find((item) => item.id === agent.destinationId)
    return station ? stationSeatPosition(station) : circulationPosition(agentIndex)
  }
  const room = scene.rooms.find((item) => item.id === agent.destinationId)
  if (!room) return circulationPosition(agentIndex)
  const participantIndex = Math.max(0, room.participantAgentIds.indexOf(agent.id))
  return roomPosition(room, participantIndex)
}

export function initialOfficePosition(agent: OfficeAgent, target: OfficePoint, agentIndex: number): OfficePoint {
  return agent.zone === 'orchestrator-office' ? orchestratorDesk : agent.zone === 'rest-area' ? target : circulationPosition(agentIndex)
}

function distance(left: OfficePoint, right: OfficePoint): number {
  return Math.hypot(left.x - right.x, left.y - right.y)
}

function nearestNode(point: OfficePoint, candidates = Object.keys(routeNodes)): string {
  return [...candidates].sort((left, right) => distance(point, routeNodes[left]) - distance(point, routeNodes[right]) || left.localeCompare(right))[0]
}

function targetAnchor(agent: OfficeAgent, target: OfficePoint): string {
  if (agent.zone === 'orchestrator-office') return 'maestro-door'
  if (agent.zone === 'rest-area') return 'rest-door'
  if (agent.zone === 'collaboration-room') return 'room-lobby'
  if (agent.zone === 'hot-desk') return target.y > 370 ? nearestNode(target, ['lower-left', 'lower-hub', 'lower-right']) : 'hub'
  return nearestNode(target)
}

function graphPath(fromId: string, toId: string): OfficePoint[] {
  if (fromId === toId) return [routeNodes[toId]]
  const queue = [fromId]
  const parent = new Map<string, string | undefined>([[fromId, undefined]])
  while (queue.length) {
    const current = queue.shift()!
    for (const neighbour of routeEdges[current] ?? []) {
      if (parent.has(neighbour)) continue
      parent.set(neighbour, current)
      if (neighbour === toId) {
        const ids: string[] = []
        let cursor: string | undefined = toId
        while (cursor) { ids.unshift(cursor); cursor = parent.get(cursor) }
        return ids.slice(1).map((id) => routeNodes[id])
      }
      queue.push(neighbour)
    }
  }
  return [routeNodes[toId]]
}

/**
 * Routes characters only through declared corridors. `viaOrchestrator` creates
 * the delegation choreography without changing the projected domain state.
 */
export function findOfficeRoute(start: OfficePoint, target: OfficePoint, agent: OfficeAgent, viaOrchestrator = false): OfficePoint[] {
  if (agent.zone === 'orchestrator-office') return [target]
  const from = nearestNode(start)
  const destination = targetAnchor(agent, target)
  const points: OfficePoint[] = []
  if (viaOrchestrator) {
    points.push(...graphPath(from, 'maestro-door'), orchestratorVisitor)
    points.push(...graphPath('maestro-door', destination))
  } else {
    points.push(...graphPath(from, destination))
  }
  points.push(target)
  return points.filter((point, index, all) => index === 0 || point.x !== all[index - 1].x || point.y !== all[index - 1].y)
}

export function pointInOffice(point: OfficePoint): boolean {
  return point.x >= 16 && point.x <= OFFICE_WIDTH - 16 && point.y >= 16 && point.y <= OFFICE_HEIGHT - 16
}
