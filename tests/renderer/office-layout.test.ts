import { describe, expect, it } from 'vitest'
import { ACTIVITY_BUBBLE_RENDER_HEIGHT, ACTIVITY_BUBBLE_RENDER_WIDTH, OFFICE_STATE_FONT_SIZE, OFFICE_STATE_LINE_HEIGHT, activityBubblePosition, findOfficeRoute, initialOfficePosition, instructionBubblePosition, layoutOfficeOverlays, maestroVisitorPosition, officeStaticLabelRects, orchestratorDesk, pointInOffice, restPosition, roomPosition, stationPosition, stationSeatPosition, targetForAgent, circulationPosition, officeTextWidth, type OfficeOverlayPlacement, type OfficeOverlayRequest } from '../../src/renderer/src/office-layout'
import type { OfficeAgent, OfficeSceneModel } from '../../src/renderer/src/office-scene-model'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { projectOfficeScene } from '../../src/renderer/src/office-scene-model'
import { projectAttention } from '../../src/renderer/src/project-attention'

interface Rect { x: number; y: number; width: number; height: number }

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

function demoPositions(model: OfficeSceneModel, elapsedMs: number): Map<string, { x: number; y: number }> {
  const restIndexByAgent = new Map(model.agents.filter((agent) => agent.zone === 'rest-area').map((agent, index) => [agent.id, index]))
  const agents = model.agents.map((item, index) => {
    const targetIndex = item.zone === 'rest-area' ? (restIndexByAgent.get(item.id) ?? index) : index
    const target = targetForAgent(item, model, targetIndex)
    const initial = initialOfficePosition(item, target, index)
    const viaOrchestrator = item.role !== 'maestro' && item.zone === 'hot-desk'
    return { item, index, current: { ...initial }, rendered: { x: Math.round(initial.x), y: Math.round(initial.y) }, route: findOfficeRoute(initial, target, item, viaOrchestrator), routeIndex: 0, target }
  })
  const frames = Math.ceil(elapsedMs / (1000 / 60))
  for (let frame = 0; frame < frames; frame += 1) {
    for (const entry of agents) {
      const destination = entry.route[entry.routeIndex]
      let moving = false
      if (destination) {
        const dx = destination.x - entry.current.x
        const dy = destination.y - entry.current.y
        const distance = Math.hypot(dx, dy)
        if (distance <= 2) {
          entry.current = { ...destination }
          entry.routeIndex += 1
        } else {
          const step = Math.min(distance, 2.15)
          entry.current.x += dx / distance * step
          entry.current.y += dy / distance * step
          moving = true
        }
      }
      const lastTime = (frame + 1) * (1000 / 60)
      const active = ['working', 'consulting', 'reviewing'].includes(entry.item.visualState)
      const ambient = moving || active ? Math.sin(lastTime / (moving ? 95 : 180)) * (moving ? 1.4 : 0.6) : 0
      entry.rendered = { x: Math.round(entry.current.x), y: Math.round(entry.current.y + ambient) }
    }
  }
  return new Map(agents.map(({ item, target, rendered }) => [item.id, rendered ?? target]))
}

function renderedDemoRects(count: 6 | 12, elapsedMs: number, previous?: Map<string, OfficeOverlayPlacement>): { rectangles: Array<{ id: string; kind: string; rect: Rect }>; layout: Map<string, OfficeOverlayPlacement>; fixedRects: Rect[] } {
  const events = createDemoOfficeEvents(count)
  const projected = projectEvents(events)
  const attention = projectAttention(events)
  const model = projectOfficeScene({ agents: Object.values(projected.agents), tasks: Object.values(projected.tasks), executions: Object.values(projected.executions), connections: [], approvals: Object.values(projected.approvals), attention, events, offlineAgentIds: count === 12 ? ['demo-agent-11'] : [], now: '2026-08-28T10:01:10.000Z' })
  const positions = demoPositions(model, elapsedMs)
  const now = Date.parse('2026-08-28T10:01:10.000Z')
  const requests: OfficeOverlayRequest[] = model.agents.map((agent, index) => {
    const point = positions.get(agent.id)!
    const sideLabel = agent.zone === 'hot-desk'
    const name = agent.name.replace(/^Specialist\s+/i, 'S').replace(/^Reviewer\s+/i, 'R')
    const showName = agent.zone !== 'rest-area' || ['blocked', 'failed', 'awaiting_human'].includes(agent.visualState)
    const minutes = Math.max(0, Math.floor((now - Date.parse(agent.stateSince ?? '')) / 60000))
    const since = !agent.stateSince ? 'sem horário' : minutes < 1 ? 'agora' : minutes < 60 ? `há ${minutes} min` : `há ${Math.floor(minutes / 60)} h`
    const state = `${agent.readableState === 'desconhecido' ? 'sem sinal do provider' : agent.readableState} · ${since}`
    return { id: agent.id, anchor: point, index, sideLabel, maestro: agent.role === 'maestro', name: showName ? (agent.role === 'maestro' ? agent.name : name) : undefined, state, activity: Boolean(agent.currentActivity), speech: model.pulses.some((item) => item.agentId === agent.id) }
  })
  const fixedRects = officeStaticLabelRects(model)
  const layout = layoutOfficeOverlays(requests, previous, fixedRects)
  const requestById = new Map(requests.map((request) => [request.id, request]))
  const rectangles = requests.flatMap(({ id }) => {
    const request = requestById.get(id)!
    const placement = layout.get(id)!
    return [
      { id, kind: 'labels background', rect: placement.labels.rect },
      { id, kind: 'state', rect: { ...placement.labels.state, width: officeTextWidth(request.state, OFFICE_STATE_FONT_SIZE), height: OFFICE_STATE_LINE_HEIGHT } },
      ...(placement.labels.name ? [{ id, kind: 'name', rect: { ...placement.labels.name, width: officeTextWidth(request.name!, request.maestro ? 10 : 9), height: 11 } }] : []),
      ...(placement.activity ? [{ id, kind: 'activity', rect: placement.activity }] : []),
      ...(placement.speech ? [{ id, kind: 'Maestro speech', rect: placement.speech }] : [])
    ]
  })
  return { rectangles, layout, fixedRects }
}

const appearance = { skin: '#fff', hair: '#111', shirt: '#0ff', trousers: '#222', accessory: 'none' as const, badge: 'developer' as const }
const command = { kind: 'inspect' as const, label: 'Inspecionar', enabled: true }
const agent = (overrides: Partial<OfficeAgent> = {}): OfficeAgent => ({
  id: 'dev', name: 'Dev', role: 'developer', visualState: 'working', zone: 'hot-desk', destinationId: 'station-task',
  taskId: 'task', taskLabel: 'Tarefa', executionId: 'run', appearance, secondaryConsultations: 0, commands: [command], ...overrides
})
const scene = (officeAgent: OfficeAgent): OfficeSceneModel => ({
  agents: [officeAgent],
  stations: [{ id: 'station-task', slot: 0, taskId: 'task', taskLabel: 'Tarefa', status: 'in_progress', occupantAgentId: 'dev', executionId: 'run', alert: 'none' }],
  rooms: [], summary: { working: 1, blocked: 0, activeTasks: 1 }
})

describe('Pixel Office safe layout', () => {
  it('keeps rendered callouts, Maestro speech and readable labels clear at rest and sampled movement', () => {
    const collisions: string[] = []
    const samples = Array.from({ length: 181 }, (_, index) => index * 100)
    for (const count of [6, 12] as const) {
      let previous: Map<string, OfficeOverlayPlacement> | undefined
      for (const elapsedMs of samples) {
        const { rectangles, layout, fixedRects } = renderedDemoRects(count, elapsedMs, previous)
        previous = layout
        for (let left = 0; left < rectangles.length; left += 1) for (let right = left + 1; right < rectangles.length; right += 1) {
          const a = rectangles[left], b = rectangles[right]
          if (a.id === b.id && a.kind !== 'activity' && a.kind !== 'Maestro speech' && b.kind !== 'activity' && b.kind !== 'Maestro speech') continue
          if (!overlaps(a.rect, b.rect)) continue
          if (collisions.length < 80) collisions.push(`demo ${count} at ${elapsedMs}ms: ${a.id} ${a.kind} ${JSON.stringify(a.rect)} intersects ${b.id} ${b.kind} ${JSON.stringify(b.rect)}`)
        }
        for (const item of rectangles) for (const fixed of fixedRects) {
          if (overlaps(item.rect, fixed) && collisions.length < 80) collisions.push(`demo ${count} at ${elapsedMs}ms: ${item.id} ${item.kind} intersects fixed label ${JSON.stringify(fixed)}`)
        }
        for (const item of rectangles) {
          const { x, y, width, height } = item.rect
          if ((x < 16 || y < 16 || x + width > 944 || y + height > 524) && collisions.length < 80) collisions.push(`demo ${count} at ${elapsedMs}ms: ${item.id} ${item.kind} leaves the office bounds`)
        }
      }
    }
    expect(collisions, collisions.join('\n')).toEqual([])
  })

  it('keeps callouts in place while agents move slightly if the current placement remains clear', () => {
    const requests: OfficeOverlayRequest[] = [
      { id: 'agent-a', anchor: { x: 360, y: 220 }, index: 0, sideLabel: true, maestro: false, name: 'Specialist 1', state: 'trabalhando · agora', activity: true },
      { id: 'agent-b', anchor: { x: 620, y: 220 }, index: 1, sideLabel: false, maestro: false, name: 'Reviewer 2', state: 'aguardando você · agora', speech: true }
    ]
    const first = layoutOfficeOverlays(requests)
    const shifted = layoutOfficeOverlays(requests.map((request) => ({ ...request, anchor: { x: request.anchor.x + 1, y: request.anchor.y + 1 } })), first)
    for (const [id, placement] of first) {
      expect(shifted.get(id)?.labels.rect.x).toBe(placement.labels.rect.x)
      expect(shifted.get(id)?.labels.rect.y).toBe(placement.labels.rect.y)
      if (placement.activity) expect(shifted.get(id)?.activity).toMatchObject({ x: placement.activity.x, y: placement.activity.y })
      if (placement.speech) expect(shifted.get(id)?.speech).toMatchObject({ x: placement.speech.x, y: placement.speech.y })
    }
  })

  it('keeps activity bubbles clear of name labels for both desk orientations', () => {
    for (const sideLabel of [false, true]) {
      const bubble = activityBubblePosition(sideLabel)
      const label = { x: sideLabel ? -62 : -12, y: sideLabel ? 0 : 24, width: 80, height: 12 }
      const overlaps = bubble.x < label.x + label.width && bubble.x + 152 > label.x && bubble.y < label.y + label.height && bubble.y + 34 > label.y
      expect(overlaps).toBe(false)
    }
  })
  it('keeps activity bubbles above the task caption attached to a desk', () => {
    const bubble = activityBubblePosition(true)
    const deskCaption = { x: 4, y: -34, width: 96, height: 14 }
    const overlaps = bubble.x < deskCaption.x + deskCaption.width && bubble.x + 152 > deskCaption.x && bubble.y < deskCaption.y + deskCaption.height && bubble.y + 34 > deskCaption.y
    expect(overlaps).toBe(false)
  })
  it.each(['6', '12'])('keeps demo %s activity callouts clear of the Maestro speech bubble', (demo) => {
    expect(['6', '12']).toContain(demo)
    const activity = activityBubblePosition(true)
    const speech = instructionBubblePosition(false)
    const overlaps = activity.x < speech.x + 158 && activity.x + ACTIVITY_BUBBLE_RENDER_WIDTH > speech.x && activity.y < speech.y + 38 && activity.y + ACTIVITY_BUBBLE_RENDER_HEIGHT > speech.y
    expect(overlaps).toBe(false)
  })
  it.each([1, 2])('keeps demo 6 activity lane %i clear of instruction and state labels', (lane) => {
    const activity = activityBubblePosition(true, lane)
    const bubble = { x: activity.x, y: activity.y, width: ACTIVITY_BUBBLE_RENDER_WIDTH, height: ACTIVITY_BUBBLE_RENDER_HEIGHT }
    const instruction = { x: 18, y: -58, width: 158, height: 38 }
    const name = { x: -62, y: 0, width: 80, height: 12 }
    const state = { x: -62, y: 12, width: 130, height: 12 }
    const intersects = (a: typeof bubble, b: typeof instruction) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
    expect(intersects(bubble, instruction), `lane ${lane} overlaps Maestro instruction`).toBe(false)
    expect(intersects(bubble, name), `lane ${lane} overlaps agent name`).toBe(false)
    expect(intersects(bubble, state), `lane ${lane} overlaps agent state`).toBe(false)
  })
  it('keeps the demo Specialist 1, Reviewer 2 and Maestro rendered activity bubbles separate', () => {
    const bubbles = [
      { name: 'Maestro', anchor: orchestratorDesk, sideLabel: false },
      { name: 'Specialist 1', anchor: stationSeatPosition({ slot: 0 }), sideLabel: true },
      { name: 'Reviewer 2', anchor: roomPosition({ slot: 0 }), sideLabel: false }
    ].map(({ name, anchor, sideLabel }) => {
      const offset = activityBubblePosition(sideLabel)
      return { name, x: anchor.x + offset.x - 0.5, y: anchor.y + offset.y - 2, width: ACTIVITY_BUBBLE_RENDER_WIDTH, height: ACTIVITY_BUBBLE_RENDER_HEIGHT + 4 }
    })
    for (let left = 0; left < bubbles.length; left += 1) {
      for (let right = left + 1; right < bubbles.length; right += 1) {
        const a = bubbles[left]
        const b = bubbles[right]
        const overlaps = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
        expect(overlaps, `${a.name} overlaps ${b.name}`).toBe(false)
      }
    }
  })
  it.each([6, 12])('keeps every pair of demo %s rendered activity bubbles separate at projected anchors', (count) => {
    const events = createDemoOfficeEvents(count)
    const projected = projectEvents(events)
    const model = projectOfficeScene({ agents: Object.values(projected.agents), tasks: Object.values(projected.tasks), executions: Object.values(projected.executions), connections: [], approvals: Object.values(projected.approvals), events, now: '2026-08-28T10:01:10.000Z' })
    const bubbles = model.agents.filter((item) => item.currentActivity).map((item) => {
      const index = model.agents.findIndex((agent) => agent.id === item.id)
      const anchor = targetForAgent(item, model, index)
      const offset = activityBubblePosition(item.zone === 'hot-desk', index)
      // Agents can drift by 1.4 px while moving/working; include that and the Pixi stroke.
      return { id: item.id, x: anchor.x + offset.x - 0.5, y: anchor.y + offset.y - 2, width: ACTIVITY_BUBBLE_RENDER_WIDTH, height: ACTIVITY_BUBBLE_RENDER_HEIGHT + 4 }
    })
    for (let left = 0; left < bubbles.length; left += 1) for (let right = left + 1; right < bubbles.length; right += 1) {
      const a = bubbles[left], b = bubbles[right]
      expect(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y, `${a.id} overlaps ${b.id}`).toBe(false)
    }
  })
  it('keeps twelve modular station slots inside the complete office view', () => {
    for (let slot = 0; slot < 12; slot += 1) {
      expect(pointInOffice(stationPosition({ slot }))).toBe(true)
      expect(pointInOffice(stationSeatPosition({ slot }))).toBe(true)
    }
  })

  it('packs the maximum idle roster into the rest area without leaving the room', () => {
    for (let index = 0; index < 6; index += 1) expect(pointInOffice(restPosition(index))).toBe(true)
    expect(restPosition(5).y).toBeLessThan(500)
  })

  it('routes delegation through the orchestrator visitor point and declared corridors', () => {
    const worker = agent()
    const model = scene(worker)
    const target = targetForAgent(worker, model, 0)
    const route = findOfficeRoute({ x: 72, y: 446 }, target, worker, true)
    expect(route).toContainEqual({ x: 292, y: 132 })
    expect(route.at(-1)).toEqual(target)
    expect(route.every(pointInOffice)).toBe(true)
  })

  it('does not route the orchestrator outside the private office', () => {
    const maestro = agent({ id: 'maestro', role: 'maestro', visualState: 'orchestrating', zone: 'orchestrator-office', destinationId: 'orchestrator-desk' })
    expect(findOfficeRoute({ x: 142, y: 112 }, { x: 142, y: 112 }, maestro, true)).toEqual([{ x: 142, y: 112 }])
  })

  it('keeps the Maestro visitor queue in front of the desk without entering the office', () => {
    for (let slot = 0; slot < 3; slot += 1) {
      const point = maestroVisitorPosition(slot)
      expect(pointInOffice(point)).toBe(true)
      expect(point.x).toBeGreaterThan(orchestratorDesk.x)
    }
    const visitor = agent({ visualState: 'delegating', zone: 'circulation', destinationId: 'maestro-visitor-1' })
    expect(targetForAgent(visitor, scene(visitor), 0)).toEqual(maestroVisitorPosition(1))
  })
})
