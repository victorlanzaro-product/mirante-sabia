import { Application, extend, useTick } from '@pixi/react'
import { Container, Graphics, Text } from 'pixi.js'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useAppStore } from './store'
import { projectOfficeScene, type OfficeAgent, type OfficeCommandKind, type OfficeSceneModel, type OfficeVisualState } from './office-scene-model'
import {
  ACTIVITY_BUBBLE_RENDER_HEIGHT, ACTIVITY_BUBBLE_RENDER_WIDTH, OFFICE_HEIGHT, OFFICE_STATE_FONT_SIZE, OFFICE_WIDTH, findOfficeRoute, initialOfficePosition, layoutOfficeOverlays, officeStaticLabelRects, stationPosition,
  roomPosition, targetForAgent, type OfficeOverlayPlacement, type OfficeOverlayRequest, type OfficePoint, type OfficeSpeechPlacement
} from './office-layout'
import { projectOfficeHud } from './office-hud'
import { attentionQueue, attentionReasonLabel, projectAttention } from './project-attention'
import { nextOfficeAgentIndex, officeCommandFromKeyboardEvent } from './office-interactions'

extend({ Container, Graphics, Text })

const stateLabels: Record<OfficeVisualState, string> = {
  orchestrating: 'Orquestrando', available: 'Disponível', idle: 'Ocioso', delegating: 'Recebendo tarefa', starting: 'Iniciando', working: 'Trabalhando',
  consulting: 'Consultando', reviewing: 'Revisando', blocked: 'Bloqueado', awaiting_human: 'Aguarda decisão', failed: 'Falhou', completed: 'Concluído', offline: 'Indisponível'
}

const stateColors: Record<OfficeVisualState, string> = {
  orchestrating: '#E8B923', available: '#5C6B7A', idle: '#8A97A6', delegating: '#009B3A', starting: '#009B3A', working: '#009B3A',
  consulting: '#009B3A', reviewing: '#5C6B7A', blocked: '#E23D28', awaiting_human: '#B8860B', failed: '#E23D28', completed: '#009B3A', offline: '#8A97A6'
}

const uiFont = 'system-ui, sans-serif'
const relativeSince = (value?: string, now = Date.now()) => {
  if (!value) return 'sem horário'
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000))
  return minutes < 1 ? 'agora' : minutes < 60 ? `há ${minutes} min` : minutes < 1440 ? `há ${Math.floor(minutes / 60)} h` : `há ${Math.floor(minutes / 1440)} d`
}

function compactLabel(value: string, limit = 18): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

function compactAgentName(agent: OfficeAgent): string {
  const label = agent.role === 'maestro' ? agent.name : agent.name
    .replace(/^Specialist\s+/i, 'S')
    .replace(/^Reviewer\s+/i, 'R')
    .replace(/^Developer\s+/i, 'D')
  return compactLabel(label, agent.role === 'maestro' ? 14 : 9)
}

const useReducedMotion = () => {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    update()
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])
  return reduced
}

function drawFloor(g: Graphics) {
  g.clear().rect(0, 0, OFFICE_WIDTH, OFFICE_HEIGHT).fill('#EEF1F6')
  for (let y = 16; y < OFFICE_HEIGHT - 16; y += 32) {
    for (let x = 16; x < OFFICE_WIDTH - 16; x += 32) {
      g.rect(x, y, 32, 32).fill((x / 32 + y / 32) % 2 ? '#F4F6FA' : '#EEF1F6')
    }
  }
  g.rect(16, 16, OFFICE_WIDTH - 32, OFFICE_HEIGHT - 32).stroke({ color: '#D2D2D7', width: 1 })
  g.moveTo(286, 28).lineTo(286, 194).stroke({ color: '#D5DEE8', width: 1 })
  g.moveTo(674, 28).lineTo(674, 194).stroke({ color: '#D5DEE8', width: 1 })
  g.moveTo(286, 194).lineTo(674, 194).stroke({ color: '#D5DEE8', width: 1 })
  g.moveTo(286, 350).lineTo(674, 350).stroke({ color: '#E1E8F0', width: 1 })
}

function drawArchitecture(g: Graphics) {
  g.clear()
  g.rect(28, 28, 244, 154).fill('#F7FAFC').stroke({ color: '#D2D2D7', width: 1 })
  g.rect(42, 45, 216, 118).fill('#EDF3F8')
  for (let x = 56; x < 250; x += 42) g.rect(x, 50, 1, 105).fill('#D5DEE8')
  g.rect(86, 104, 116, 34).fill('#C5CED8').stroke({ color: '#B7C6D6', width: 1 })
  g.rect(118, 82, 48, 26).fill('#0A1F44').stroke({ color: '#EEF1F6', width: 1 })
  g.rect(261, 112, 18, 50).fill('#E1E8F0')
  g.rect(688, 28, 244, 154).fill('#F7FAFC').stroke({ color: '#D2D2D7', width: 1 })
  g.moveTo(770, 28).lineTo(770, 182).moveTo(852, 28).lineTo(852, 182).stroke({ color: '#D5DEE8', width: 1 })
  for (let x = 700; x <= 864; x += 82) {
    g.rect(x, 82, 62, 34).fill('#C5CED8').stroke({ color: '#B7C6D6', width: 1 })
    g.rect(x + 18, 54, 26, 14).fill('#D7E6F7')
  }
  g.rect(28, 386, 244, 126).fill('#F7FAFC').stroke({ color: '#D2D2D7', width: 1 })
  g.rect(48, 438, 194, 48).fill('#DCE4ED').stroke({ color: '#D2D2D7', width: 1 })
  g.rect(48, 438, 48, 48).stroke({ color: '#E1E8F0', width: 1 })
  g.rect(194, 438, 48, 48).stroke({ color: '#E1E8F0', width: 1 })
  g.rect(894, 430, 30, 62).fill('#C5CED8').rect(900, 402, 18, 32).fill('#8A97A6')
  g.rect(282, 448, 24, 48).fill('#C5CED8').rect(286, 424, 16, 28).fill('#8A97A6')
  g.rect(32, 200, 76, 154).fill('#F2F6FA').stroke({ color: '#D5DEE8', width: 1 })
  for (let y = 214; y < 342; y += 30) g.rect(42, y, 56, 18).fill('#E1E8F0')
}

function SceneLabels() {
  const style = { fill: '#0A1F44', fontFamily: uiFont, fontSize: 11, fontWeight: '600' as const, letterSpacing: 0 }
  const small = { fill: '#5C6B7A', fontFamily: uiFont, fontSize: 9, letterSpacing: 0 }
  return <>
    <pixiText text="Sala do Maestro" x={44} y={40} style={style} />
    <pixiText text="Comando e delegação" x={44} y={57} style={small} />
    <pixiText text="Salas de colaboração" x={700} y={40} style={style} />
    <pixiText text="Consulta · review · handoff" x={700} y={57} style={small} />
    <pixiText text="Baias e tarefas" x={316} y={196} style={style} />
    <pixiText text="Área de descanso" x={44} y={400} style={style} />
    <pixiText text="Arquivo" x={48} y={212} style={small} />
  </>
}

function HotDesk({ station, selected }: { station?: OfficeSceneModel['stations'][number]; selected: boolean }) {
  const slot = station?.slot ?? 0
  const point = stationPosition({ slot })
  const alertColor = station?.alert === 'blocked' ? '#E23D28' : station?.alert === 'gate' ? '#E8B923' : '#009B3A'
  const label = compactLabel(station?.taskLabel || 'Estação livre')
  const status = station?.alert === 'blocked' ? 'Bloqueado' : station?.alert === 'gate' ? 'Aguarda decisão' : station ? station.status.replace('_', ' ') : 'Disponível'
  return <pixiContainer x={point.x} y={point.y}>
    <pixiGraphics draw={(g: Graphics) => {
      g.clear().rect(0, 18, 104, 34).fill('#C5CED8').stroke({ color: selected ? (station?.alert === 'gate' ? '#E8B923' : '#0A1F44') : '#B7C6D6', width: selected ? 2 : 1 })
      g.rect(24, 0, 56, 28).fill('#E8EEF6').stroke({ color: station?.taskId ? alertColor : '#D5DEE8', width: 2 })
      g.rect(48, 28, 8, 10).fill('#8A97A6')
      g.rect(10, 52, 10, 26).fill('#9AA7B5').rect(84, 52, 10, 26).fill('#9AA7B5')
      if (station?.alert === 'blocked') for (let x = 0; x < 104; x += 14) g.moveTo(x, 84).lineTo(x + 7, 84).stroke({ color: '#E23D28', width: 2 })
    }} />
    <pixiText text={label} x={4} y={-22} style={{ fill: '#0A1F44', fontFamily: uiFont, fontSize: 10 }} />
    <pixiText text={status} x={4} y={-10} style={{ fill: station?.taskId ? alertColor : '#5C6B7A', fontFamily: uiFont, fontSize: station?.alert === 'gate' || station?.alert === 'blocked' ? 11 : 9 }} />
  </pixiContainer>
}

function CollaborationRooms({ scene }: { scene: OfficeSceneModel }) {
  return <>{[0, 1, 2].map((slot) => {
    const room = scene.rooms.find((item) => item.slot === slot)
    return <pixiContainer key={slot}>
      <pixiText text={room ? compactLabel(room.taskLabel, 14) : `Sala ${String.fromCharCode(65 + slot)} · livre`} x={698 + slot * 82} y={148}
        style={{ fill: room ? '#0A1F44' : '#5C6B7A', fontFamily: uiFont, fontSize: 9, wordWrap: true, wordWrapWidth: 74 }} />
      {room && <pixiText text={room.sessionKind === 'review' ? 'Review' : 'Consulta'} x={698 + slot * 82} y={166}
        style={{ fill: room.sessionKind === 'review' ? '#5C6B7A' : '#009B3A', fontFamily: uiFont, fontSize: 9 }} />}
    </pixiContainer>
  })}</>
}

const roleBadgeColors: Record<OfficeAgent['role'], string> = {
  maestro: '#E8B923',
  developer: '#0A1F44',
  reviewer: '#009B3A',
  human: '#0A1F44'
}

const personOutline = '#0A1F44'

function drawPerson(g: Graphics, agent: OfficeAgent, selected: boolean) {
  const { appearance, visualState } = agent
  const sleeping = visualState === 'idle'
  const offline = visualState === 'offline'
  const seated = ['working', 'reviewing', 'blocked', 'awaiting_human', 'failed', 'orchestrating'].includes(visualState)
  const attention = ['blocked', 'failed', 'awaiting_human'].includes(visualState)
  g.clear()
  if (selected) g.rect(-19, -29, 38, 52).stroke({ color: agent.role === 'maestro' ? '#E8B923' : '#0A1F44', width: 2 })
  if (sleeping) {
    // Resting sprite: a compact side profile that reads clearly on the sofa.
    g.ellipse(0, 12, 22, 6).fill({ color: personOutline, alpha: 0.18 })
    g.rect(-17, -2, 20, 15).fill(appearance.shirt).stroke({ color: personOutline, width: 2 })
    g.rect(-13, 1, 5, 4).fill('#EEF1F6')
    g.rect(2, -3, 14, 14).fill(appearance.skin).stroke({ color: personOutline, width: 2 })
    g.rect(6, -6, 10, 5).fill(appearance.hair)
    g.rect(14, -2, 3, 5).fill(appearance.hair)
    g.rect(-20, 1, 5, 7).fill(appearance.trousers)
    g.rect(-19, 8, 8, 4).fill('#6B5848')
    g.rect(7, 8, 7, 4).fill('#6B5848')
    g.rect(7, 1, 2, 2).fill(personOutline)
    g.rect(10, 1, 2, 2).fill(personOutline)
    g.rect(0, -1, 4, 4).fill(roleBadgeColors[appearance.badge])
    return
  }

  const shade = offline ? '#8A97A6' : appearance.trousers
  const tint = offline ? '#9AA7B5' : appearance.shirt
  const skin = offline ? '#C5CED8' : appearance.skin
  const hair = offline ? '#7A8794' : appearance.hair

  g.ellipse(0, 21, 18, 5).fill({ color: personOutline, alpha: 0.22 })

  // Legs and shoes: the seated silhouette tucks under a desk, while the
  // standing silhouette leaves a small gap so movement is easy to read.
  if (seated) {
    g.rect(-8, 8, 7, 9).fill(shade)
    g.rect(1, 8, 7, 9).fill(shade)
    g.rect(-12, 15, 10, 4).fill('#4B4D49')
    g.rect(2, 15, 10, 4).fill('#4B4D49')
  } else {
    g.rect(-9, 7, 7, 13).fill(shade)
    g.rect(2, 7, 7, 13).fill(shade)
    g.rect(-11, 19, 10, 4).fill('#4B4D49')
    g.rect(1, 19, 10, 4).fill('#4B4D49')
  }

  // Jacket/shirt, sleeves, collar and a role badge create a readable 24x32
  // pixel silhouette without relying on text labels alone.
  g.rect(-11, -7, 22, 19).fill(tint).stroke({ color: personOutline, width: 2 })
  g.rect(-14, -4, 4, 8).fill(tint).stroke({ color: personOutline, width: 1 })
  g.rect(10, -4, 4, 8).fill(tint).stroke({ color: personOutline, width: 1 })
  g.moveTo(-5, -7).lineTo(0, -3).lineTo(5, -7).stroke({ color: '#EEF1F6', width: 2 })
  g.rect(-7, -2, 3, 8).fill({ color: '#EEF1F6', alpha: 0.38 })
  g.rect(5, -5, 4, 4).fill(roleBadgeColors[appearance.badge])

  // Arms change slightly for blocked/gated work: the crossed shape is a
  // visual cue even when the status caption is hidden at normal zoom.
  if (attention) {
    g.rect(-12, 1, 8, 4).fill(skin)
    g.rect(4, -1, 8, 4).fill(skin)
  } else if (seated) {
    g.rect(-14, 1, 6, 4).fill(skin)
    g.rect(8, 1, 6, 4).fill(skin)
  } else {
    g.rect(-14, -1, 4, 9).fill(tint)
    g.rect(10, -1, 4, 9).fill(tint)
    g.rect(-14, 6, 4, 3).fill(skin)
    g.rect(10, 6, 4, 3).fill(skin)
  }

  // Head, hair fringe and two-pixel eyes keep each agent legible as a person.
  g.rect(-8, -22, 16, 16).fill(skin).stroke({ color: personOutline, width: 2 })
  g.rect(-10, -18, 2, 5).fill(skin)
  g.rect(8, -18, 2, 5).fill(skin)
  g.rect(-9, -25, 18, 6).fill(hair)
  g.rect(-9, -21, 4, 5).fill(hair)
  g.rect(5, -21, 4, 3).fill(hair)
  if (!offline) {
    g.rect(-5, -15, 2, 2).fill(personOutline)
    g.rect(3, -15, 2, 2).fill(personOutline)
  }
  if (appearance.accessory === 'glasses') {
    g.rect(-7, -17, 6, 4).stroke({ color: personOutline, width: 1 })
    g.rect(1, -17, 6, 4).stroke({ color: personOutline, width: 1 })
    g.moveTo(-1, -15).lineTo(1, -15).stroke({ color: personOutline, width: 1 })
  }
  if (appearance.accessory === 'headphones') {
    g.moveTo(-10, -20).lineTo(-11, -12).moveTo(10, -20).lineTo(11, -12).stroke({ color: '#0A1F44', width: 2 })
    g.rect(-12, -13, 3, 5).fill('#0A1F44')
    g.rect(9, -13, 3, 5).fill('#0A1F44')
  }
  if (appearance.accessory === 'lanyard') {
    g.moveTo(0, -4).lineTo(0, 5).stroke({ color: '#0A1F44', width: 2 })
    g.rect(-2, 4, 4, 4).fill('#0A1F44')
  }
}

type OfficePositionRegistry = { current: Map<string, OfficePoint> }
type OfficeOverlayRegistry = { current: Map<string, { labels?: Container | null; activity?: Container | null; speech?: Container | null }> }

function AnimatedAgent({ agent, scene, index, selected, reducedMotion, positions }: { agent: OfficeAgent; scene: OfficeSceneModel; index: number; selected: boolean; reducedMotion: boolean; positions: OfficePositionRegistry }) {
  const target = targetForAgent(agent, scene, index)
  const initial = initialOfficePosition(agent, target, index)
  const container = useRef<Container>(null)
  const current = useRef<OfficePoint>({ ...initial })
  const route = useRef<OfficePoint[]>([])
  const routeIndex = useRef(0)
  const previousDestination = useRef<string | undefined>(undefined)
  const targetKey = `${agent.destinationId}:${target.x}:${target.y}`

  useEffect(() => {
    const firstArrival = previousDestination.current === undefined
    const viaOrchestrator = agent.role !== 'maestro' && agent.zone === 'hot-desk' && firstArrival
    route.current = reducedMotion ? [target] : findOfficeRoute(current.current, target, agent, viaOrchestrator)
    routeIndex.current = 0
    previousDestination.current = targetKey
    if (reducedMotion) current.current = { ...target }
  }, [agent, reducedMotion, target.x, target.y, targetKey])

  useTick((ticker) => {
    const node = container.current
    if (!node) return
    const destination = route.current[routeIndex.current]
    let moving = false
    if (destination) {
      const dx = destination.x - current.current.x
      const dy = destination.y - current.current.y
      const distance = Math.hypot(dx, dy)
      if (distance <= 2 || reducedMotion) {
        current.current = { ...destination }
        routeIndex.current += 1
      } else {
        const step = Math.min(distance, 2.15 * ticker.deltaTime)
        current.current.x += dx / distance * step
        current.current.y += dy / distance * step
        moving = true
      }
    }
    const ambient = !reducedMotion && (moving || ['working', 'consulting', 'reviewing'].includes(agent.visualState))
      ? Math.sin(ticker.lastTime / (moving ? 95 : 180)) * (moving ? 1.4 : 0.6) : 0
    node.x = Math.round(current.current.x)
    node.y = Math.round(current.current.y + ambient)
    positions.current.set(agent.id, { x: node.x, y: node.y })
  })

  return <pixiContainer ref={container} x={initial.x} y={initial.y}>
    <pixiGraphics draw={(g: Graphics) => drawPerson(g, agent, selected)} />
    {agent.visualState === 'offline' && <pixiText text="Off" x={12} y={-18} style={{ fill: '#5C6B7A', fontFamily: uiFont, fontSize: 9 }} />}
    {['blocked', 'failed'].includes(agent.visualState) && <pixiText text="!" x={12} y={-28} style={{ fill: '#E23D28', fontFamily: uiFont, fontSize: 16, fontWeight: 'bold' }} />}
  </pixiContainer>
}

function overlayRequest(agent: OfficeAgent, index: number, anchor: OfficePoint, selectedAgentId: string | undefined, now: number, speech: boolean): OfficeOverlayRequest {
  const showName = agent.id === selectedAgentId || agent.zone !== 'rest-area' || ['blocked', 'failed', 'awaiting_human'].includes(agent.visualState)
  return {
    id: agent.id,
    anchor,
    index,
    sideLabel: agent.zone === 'hot-desk',
    maestro: agent.role === 'maestro',
    ...(showName ? { name: compactAgentName(agent) } : {}),
    state: `${agent.readableState === 'desconhecido' ? 'sem sinal do provider' : agent.readableState} · ${relativeSince(agent.stateSince, now)}`,
    ...(agent.id === selectedAgentId && agent.secondaryConsultations > 0 ? { secondary: `+${agent.secondaryConsultations} consulta` } : {}),
    activity: Boolean(agent.currentActivity),
    speech
  }
}

function drawSpeechBubble(g: Graphics, speech: OfficeSpeechPlacement) {
  g.clear().rect(0, 0, speech.width - 1, speech.height - 1).fill('#FFFFFF').stroke({ color: '#E8B923', width: 1 })
  if (speech.tailSide === 'bottom') g.moveTo(speech.tailOffset - 7, speech.height - 4).lineTo(speech.tailOffset, speech.height - 1).lineTo(speech.tailOffset + 7, speech.height - 4).fill('#FFFFFF')
  else if (speech.tailSide === 'top') g.moveTo(speech.tailOffset - 7, 4).lineTo(speech.tailOffset, 0).lineTo(speech.tailOffset + 7, 4).fill('#FFFFFF')
  else if (speech.tailSide === 'left') g.moveTo(4, speech.tailOffset - 6).lineTo(0, speech.tailOffset).lineTo(4, speech.tailOffset + 6).fill('#FFFFFF')
  else g.moveTo(speech.width - 4, speech.tailOffset - 6).lineTo(speech.width - 1, speech.tailOffset).lineTo(speech.width - 4, speech.tailOffset + 6).fill('#FFFFFF')
}

function drawLabelBackground(g: Graphics, width: number, height: number) {
  g.clear().roundRect(0, 0, width, height, 2).fill({ color: '#FFFFFF', alpha: 0.92 })
    .roundRect(0, 0, width, height, 2).stroke({ color: '#D2D2D7', width: 1 })
}

function OfficeOverlayLayer({ scene, positions, overlayContainers, selectedAgentId, now }: { scene: OfficeSceneModel; positions: OfficePositionRegistry; overlayContainers: OfficeOverlayRegistry; selectedAgentId?: string; now: number }) {
  const restIndexByAgent = new Map(scene.agents.filter((agent) => agent.zone === 'rest-area').map((agent, index) => [agent.id, index]))
  const lastLayout = useRef(new Map<string, OfficeOverlayPlacement>())
  const fixedObstacles = officeStaticLabelRects(scene)
  const initialRequests = scene.agents.map((agent, index) => {
    const targetIndex = agent.zone === 'rest-area' ? (restIndexByAgent.get(agent.id) ?? index) : index
    const initial = initialOfficePosition(agent, targetForAgent(agent, scene, targetIndex), index)
    return overlayRequest(agent, index, positions.current.get(agent.id) ?? initial, selectedAgentId, now, scene.pulses.some((pulse) => pulse.agentId === agent.id))
  })
  const initialLayout = layoutOfficeOverlays(initialRequests, lastLayout.current, fixedObstacles)
  lastLayout.current = initialLayout

  useTick(() => {
    const requests = scene.agents.map((agent, index) => overlayRequest(
      agent, index, positions.current.get(agent.id) ?? initialRequests[index].anchor, selectedAgentId, now, scene.pulses.some((pulse) => pulse.agentId === agent.id)
    ))
    const layout = layoutOfficeOverlays(requests, lastLayout.current, fixedObstacles)
    lastLayout.current = layout
    for (const [id, placement] of layout) {
      const refs = overlayContainers.current.get(id)
      if (refs?.labels && placement.labels) { refs.labels.x = placement.labels.rect.x; refs.labels.y = placement.labels.rect.y }
      if (refs?.activity && placement.activity) { refs.activity.x = placement.activity.x; refs.activity.y = placement.activity.y }
      if (refs?.speech && placement.speech) { refs.speech.x = placement.speech.x; refs.speech.y = placement.speech.y }
    }
  })

  return <>{scene.agents.map((agent, index) => {
    const request = initialRequests[index]
    const placement: OfficeOverlayPlacement = initialLayout.get(agent.id)!
    const pulse = scene.pulses.find((item) => item.agentId === agent.id)
    const showName = Boolean(request.name)
    const statusColor = stateColors[agent.visualState]
    const refs = overlayContainers.current.get(agent.id) ?? {}
    overlayContainers.current.set(agent.id, refs)
    return <pixiContainer key={agent.id}>
      <pixiContainer ref={(node: Container | null) => { refs.labels = node }} x={placement.labels.rect.x} y={placement.labels.rect.y}>
        <pixiGraphics draw={(g: Graphics) => drawLabelBackground(g, placement.labels.rect.width, placement.labels.rect.height)} />
        {showName && placement.labels.name && <pixiText text={request.name!} x={placement.labels.name.x - placement.labels.rect.x} y={placement.labels.name.y - placement.labels.rect.y} style={{ fill: '#0A1F44', fontFamily: uiFont, fontSize: agent.role === 'maestro' ? 10 : 9 }} />}
        <pixiText text={request.state} x={placement.labels.state.x - placement.labels.rect.x} y={placement.labels.state.y - placement.labels.rect.y} style={{ fill: statusColor, fontFamily: uiFont, fontSize: OFFICE_STATE_FONT_SIZE }} />
        {request.secondary && placement.labels.secondary && <pixiText text={request.secondary} x={placement.labels.secondary.x - placement.labels.rect.x} y={placement.labels.secondary.y - placement.labels.rect.y} style={{ fill: '#0A1F44', fontFamily: uiFont, fontSize: 9 }} />}
      </pixiContainer>
      {pulse && placement.speech && <pixiContainer ref={(node: Container | null) => { refs.speech = node }} x={placement.speech.x} y={placement.speech.y}>
        <pixiGraphics draw={(g: Graphics) => drawSpeechBubble(g, placement.speech!)} />
        <pixiText text="Grito do Maestro" x={7} y={5} style={{ fill: '#B8860B', fontFamily: uiFont, fontSize: 9 }} />
        <pixiText text={compactLabel(pulse.body, 34)} x={7} y={16} style={{ fill: '#0A1F44', fontFamily: uiFont, fontSize: 9, wordWrap: true, wordWrapWidth: 142 }} />
      </pixiContainer>}
      {agent.currentActivity && <pixiContainer ref={(node: Container | null) => { refs.activity = node }} x={placement.activity?.x} y={placement.activity?.y}>
        <pixiGraphics draw={(g: Graphics) => g.clear().roundRect(0, 0, ACTIVITY_BUBBLE_RENDER_WIDTH - 1, ACTIVITY_BUBBLE_RENDER_HEIGHT - 1, 4).fill('#FFFDF5').stroke({ color: '#0A1F44', width: 1 })} />
        <pixiText text={`${agent.currentActivity.tool} · ${compactLabel(agent.currentActivity.target, 24)}`} x={5} y={5} style={{ fill: '#0A1F44', fontFamily: uiFont, fontSize: 8, wordWrap: true, wordWrapWidth: 142 }} />
        <pixiText text={`Ações: ${agent.activityCount}`} x={5} y={20} style={{ fill: '#287A62', fontFamily: uiFont, fontSize: 8 }} />
      </pixiContainer>}
    </pixiContainer>
  })}</>
}

function DelegationPulse({ active }: { active: boolean }) {
  const graphic = useRef<Graphics>(null)
  useTick((ticker) => {
    if (!graphic.current) return
    graphic.current.alpha = active ? 0.45 + Math.sin(ticker.lastTime / 180) * 0.25 : 0
  })
  return <pixiGraphics ref={graphic} draw={(g: Graphics) => {
    g.clear().moveTo(174, 120).lineTo(292, 132).lineTo(480, 204).stroke({ color: '#E8B923', width: 2 })
    g.circle(174, 120, 6).stroke({ color: '#E8B923', width: 2 })
  }} />
}

function FloorScene({ scene, selectedAgentId, selectedTaskId, reducedMotion, now }: { scene: OfficeSceneModel; selectedAgentId?: string; selectedTaskId?: string; reducedMotion: boolean; now: number }) {
  const emptySlots = Math.max(0, 5 - scene.stations.length)
  const restIndexByAgent = new Map(scene.agents.filter((agent) => agent.zone === 'rest-area').map((agent, index) => [agent.id, index]))
  const positions = useRef(new Map<string, OfficePoint>())
  const overlayContainers = useRef(new Map<string, { labels?: Container | null; activity?: Container | null; speech?: Container | null }>())
  scene.agents.forEach((agent, index) => {
    const targetIndex = agent.zone === 'rest-area' ? (restIndexByAgent.get(agent.id) ?? index) : index
    if (!positions.current.has(agent.id)) positions.current.set(agent.id, initialOfficePosition(agent, targetForAgent(agent, scene, targetIndex), index))
    if (!overlayContainers.current.has(agent.id)) overlayContainers.current.set(agent.id, {})
  })
  return <>
    <pixiGraphics draw={drawFloor} />
    <pixiGraphics draw={drawArchitecture} />
    <SceneLabels />
    <DelegationPulse active={!reducedMotion && scene.agents.some((agent) => agent.visualState === 'starting' || agent.visualState === 'delegating')} />
    <CollaborationRooms scene={scene} />
    {scene.stations.map((station) => <HotDesk key={station.id} station={station} selected={station.taskId === selectedTaskId} />)}
    {Array.from({ length: emptySlots }, (_, index) => <HotDesk key={`empty-${index}`} station={{ id: `empty-${index}`, slot: scene.stations.length + index, taskId: '', taskLabel: '', status: 'draft', alert: 'none' }} selected={false} />)}
    {scene.agents.map((agent, index) => <AnimatedAgent key={agent.id} agent={agent} scene={scene} index={agent.zone === 'rest-area' ? (restIndexByAgent.get(agent.id) ?? index) : index} selected={agent.id === selectedAgentId} reducedMotion={reducedMotion} positions={positions} />)}
    <OfficeOverlayLayer scene={scene} positions={positions} overlayContainers={overlayContainers} selectedAgentId={selectedAgentId} now={now} />
  </>
}

export interface OfficeProps {
  selectedAgentId?: string
  selectedTaskId?: string
  offlineAgentIds?: string[]
  onSelectAgent: (agentId: string, taskId?: string) => void
  onSelectTask: (taskId: string) => void
  onClearSelection?: () => void
  onCommand?: (kind: OfficeCommandKind, agent: OfficeAgent) => void
  events?: import('../../shared/domain').DomainEvent[]
  onAttentionAction?: (agent: OfficeAgent) => void
  now?: string
}

export function Office({ selectedAgentId, selectedTaskId, offlineAgentIds, onSelectAgent, onSelectTask, onClearSelection, onCommand, events = [], onAttentionAction, now: suppliedNow }: OfficeProps) {
  const { agents, tasks, executions, connections, approvals, messages, policy } = useAppStore()
  const reducedMotion = useReducedMotion()
  const [showQueue, setShowQueue] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer) }, [])
  const attention = useMemo(() => projectAttention(events), [events])
  const scene = useMemo(() => projectOfficeScene({ agents, tasks, executions, connections, approvals, messages, policy, offlineAgentIds, attention, now: suppliedNow ?? new Date(now).toISOString() }), [agents, tasks, executions, connections, approvals, messages, policy, offlineAgentIds, attention, now, suppliedNow])
  const hud = useMemo(() => projectOfficeHud(scene), [scene])
  const restIndexByAgent = useMemo(() => new Map(scene.agents.filter((agent) => agent.zone === 'rest-area').map((agent, index) => [agent.id, index])), [scene])

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
    const next = nextOfficeAgentIndex(index, direction, scene.agents.length)
    if (next < 0) return
    document.getElementById(`office-agent-${next}`)?.focus()
  }

  const handleOfficeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      onClearSelection?.()
      return
    }
    const selected = scene.agents.find((agent) => agent.id === selectedAgentId)
    const kind = officeCommandFromKeyboardEvent(event.key, (event.target as HTMLElement | null)?.tagName)
    if (!kind || !selected || !onCommand) return
    const command = selected.commands.find((item) => item.kind === kind)
    if (!command?.enabled) return
    event.preventDefault()
    onCommand(kind, selected)
  }

  return <div className="office" tabIndex={0} onKeyDown={handleOfficeKeyDown}>
    <div className="office-stage-wrap">
      <div className="office-hud" aria-label="Resumo operacional">
        <button type="button" className="is-turn" aria-expanded={showQueue} aria-controls="attention-queue" onClick={() => setShowQueue((open) => !open)}><span>Precisa de você</span><strong>{hud.needsYou}</strong></button>
        <div className={hud.blocked ? 'has-alert' : ''}><span>Bloqueados</span><strong>{hud.blocked}</strong></div>
        <div><span>Tarefas</span><strong>{hud.tasks}</strong></div>
      </div>
      {/* Pixi's application is remounted when the projected roster/desk
          cardinality changes. This keeps async event hydration from leaving a
          canvas with the initial empty scene in browser renderers. */}
      <Application key={`${scene.agents.length}:${scene.stations.length}:${scene.rooms.length}`} width={OFFICE_WIDTH} height={OFFICE_HEIGHT} background="#EEF1F6" antialias={false} resolution={1}>
        <FloorScene scene={scene} selectedAgentId={selectedAgentId} selectedTaskId={selectedTaskId} reducedMotion={reducedMotion} now={suppliedNow ? Date.parse(suppliedNow) : now} />
      </Application>
      {showQueue && <section id="attention-queue" className="attention-queue" tabIndex={-1} aria-label="Fila Precisa de você">
        {attentionQueue(attention).map(({ agentId, needsYou }) => { const agent = scene.agents.find((item) => item.id === agentId); return agent ? <article key={agentId}><strong>{agent.name}</strong><span>{attentionReasonLabel(needsYou.reason)}</span><time>{new Date(needsYou.since).toLocaleString('pt-BR')}</time><button type="button" onClick={() => onAttentionAction?.(agent)}>{needsYou.action === 'decide' ? 'Decidir' : needsYou.action === 'review_plan' ? 'Revisar plano' : needsYou.action === 'open_settings' ? 'Abrir Configurações' : needsYou.action === 'view_block' ? 'Ver bloqueio' : 'Ver erro'}</button></article> : null })}
      </section>}
    <div className="office-dom-layer" aria-label="Agentes no escritório">
        {scene.agents.map((agent, index) => {
          const point = targetForAgent(agent, scene, agent.zone === 'rest-area' ? (restIndexByAgent.get(agent.id) ?? index) : index)
          const taskText = agent.taskLabel ? `, tarefa ${agent.taskLabel}` : ''
          return <button id={`office-agent-${index}`} key={agent.id} type="button" className={`office-hit-target ${agent.id === selectedAgentId ? 'selected' : ''} ${agent.role === 'maestro' && agent.id === selectedAgentId ? 'is-maestro' : ''}`}
            style={{ left: `${point.x / OFFICE_WIDTH * 100}%`, top: `${point.y / OFFICE_HEIGHT * 100}%` }}
            aria-label={`${agent.name}, ${agent.readableState === 'desconhecido' ? 'sem sinal do provider' : agent.readableState}, ${relativeSince(agent.stateSince, suppliedNow ? Date.parse(suppliedNow) : now)}${taskText}`}
            aria-pressed={agent.id === selectedAgentId}
            onKeyDown={(event) => moveFocus(event, index)}
            onClick={() => onSelectAgent(agent.id, agent.taskId)}>
            <span>{agent.name}{agent.runtimeLabel ? ` · ${agent.runtimeLabel}` : ''}</span><small>{agent.readableState === 'desconhecido' ? 'sem sinal do provider' : agent.readableState} · {relativeSince(agent.stateSince, suppliedNow ? Date.parse(suppliedNow) : now)}</small>
          </button>
        })}
        {scene.stations.map((station) => {
          const point = stationPosition(station)
          return <button key={station.id} type="button" className={`office-task-target ${station.taskId === selectedTaskId ? 'selected' : ''} ${station.alert === 'gate' ? 'is-gate' : ''}`}
            style={{ left: `${(point.x + 52) / OFFICE_WIDTH * 100}%`, top: `${(point.y + 30) / OFFICE_HEIGHT * 100}%` }}
            aria-label={`Tarefa ${station.taskLabel}, ${station.alert === 'blocked' ? 'bloqueada' : station.status.replace('_', ' ')}`}
            aria-pressed={station.taskId === selectedTaskId}
            onClick={() => onSelectTask(station.taskId)}><span>{station.taskLabel}</span></button>
        })}
        {scene.rooms.map((room) => {
          const point = roomPosition(room)
          return <button key={room.id} type="button" className="office-room-target"
            style={{ left: `${point.x / OFFICE_WIDTH * 100}%`, top: `${point.y / OFFICE_HEIGHT * 100}%` }}
            aria-label={`Sala de ${room.sessionKind === 'review' ? 'review' : 'consulta'}, tarefa ${room.taskLabel}`}
            aria-pressed={room.taskId === selectedTaskId}
            onClick={() => onSelectTask(room.taskId)}><span>{room.taskLabel}</span></button>
        })}
      </div>
    </div>
    <div className="office-legend" aria-label="Legenda de estados">
      <span><i className="work" /> trabalhando</span><span><i className="gate" /> aguarda decisão</span><span><i className="blocked" /> bloqueado</span><span><i className="idle" /> ocioso</span>
      <small>{reducedMotion ? 'Movimento reduzido ativo' : 'Setas percorrem agentes · I/M/A/C comandam · Esc fecha seleção'}</small>
    </div>
  </div>
}

export { stateLabels }
