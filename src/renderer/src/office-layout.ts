import type { OfficeAgent, OfficeRoom, OfficeSceneModel, OfficeStation } from './office-scene-model'

export const OFFICE_WIDTH = 960
export const OFFICE_HEIGHT = 540
// Rendered bounds include the one pixel Pixi stroke around the callout shape.
export const ACTIVITY_BUBBLE_RENDER_WIDTH = 153
export const ACTIVITY_BUBBLE_RENDER_HEIGHT = 35

export interface OfficePoint { x: number; y: number }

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
