import { Application, extend, useTick } from '@pixi/react'
import { Container, Graphics, Text } from 'pixi.js'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useAppStore } from './store'
import { projectOfficeScene, type OfficeAgent, type OfficeSceneModel, type OfficeVisualState } from './office-scene-model'
import {
  OFFICE_HEIGHT, OFFICE_WIDTH, findOfficeRoute, orchestratorDesk, stationPosition,
  roomPosition, targetForAgent, type OfficePoint
} from './office-layout'
import { nextOfficeAgentIndex } from './office-interactions'

extend({ Container, Graphics, Text })

const stateLabels: Record<OfficeVisualState, string> = {
  orchestrating: 'Orquestrando', available: 'Disponível', idle: 'Ocioso', starting: 'Iniciando', working: 'Trabalhando',
  consulting: 'Consultando', reviewing: 'Revisando', blocked: 'Bloqueado', awaiting_human: 'Aguarda decisão', failed: 'Falhou', completed: 'Concluído', offline: 'Indisponível'
}

const stateColors: Record<OfficeVisualState, string> = {
  orchestrating: '#8B664A', available: '#6D776F', idle: '#8B948A', starting: '#5F8792', working: '#5F8792',
  consulting: '#6F8171', reviewing: '#7B8C91', blocked: '#B85A4D', awaiting_human: '#D0A052', failed: '#B85A4D', completed: '#6F8171', offline: '#8B948A'
}

function compactLabel(value: string, limit = 18): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

function compactAgentName(agent: OfficeAgent): string {
  if (agent.role === 'maestro') return agent.name
  return agent.name
    .replace(/^Specialist\s+/i, 'S')
    .replace(/^Reviewer\s+/i, 'R')
    .replace(/^Developer\s+/i, 'D')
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
  g.clear().rect(0, 0, OFFICE_WIDTH, OFFICE_HEIGHT).fill('#F4F0E7')
  for (let y = 16; y < OFFICE_HEIGHT - 16; y += 16) {
    for (let x = 16; x < OFFICE_WIDTH - 16; x += 16) {
      g.rect(x, y, 16, 16).fill((x / 16 + y / 16) % 2 ? '#9EAA98' : '#A8B2A2')
    }
  }
  g.rect(16, 16, OFFICE_WIDTH - 32, OFFICE_HEIGHT - 32).stroke({ color: '#7A877C', width: 4 })
  g.moveTo(286, 28).lineTo(286, 194).stroke({ color: '#D8D2C5', width: 4 })
  g.moveTo(674, 28).lineTo(674, 194).stroke({ color: '#D8D2C5', width: 4 })
  g.moveTo(286, 194).lineTo(674, 194).stroke({ color: '#C4BDB0', width: 2 })
  g.moveTo(286, 350).lineTo(674, 350).stroke({ color: '#C4BDB0', width: 1 })
}

function drawArchitecture(g: Graphics) {
  g.clear()
  g.rect(28, 28, 244, 154).fill('#E8E4DA').stroke({ color: '#7A877C', width: 3 })
  g.rect(42, 45, 216, 118).fill('#DCE6E1')
  for (let x = 56; x < 250; x += 42) g.rect(x, 50, 2, 105).fill('#B6C7C6')
  g.rect(86, 104, 116, 34).fill('#8B664A').stroke({ color: '#B28A62', width: 2 })
  g.rect(118, 82, 48, 26).fill('#5F8792').stroke({ color: '#F4F0E7', width: 2 })
  g.rect(261, 112, 18, 50).fill('#D8D2C5')
  g.rect(688, 28, 244, 154).fill('#E8E4DA').stroke({ color: '#7A877C', width: 3 })
  g.moveTo(770, 28).lineTo(770, 182).moveTo(852, 28).lineTo(852, 182).stroke({ color: '#C4BDB0', width: 2 })
  for (let x = 700; x <= 864; x += 82) {
    g.rect(x, 82, 62, 34).fill('#8B664A').stroke({ color: '#B28A62', width: 2 })
    g.rect(x + 18, 54, 26, 14).fill('#9BB4B7')
  }
  g.rect(28, 386, 244, 126).fill('#E8E4DA').stroke({ color: '#C4BDB0', width: 2 })
  g.rect(48, 438, 194, 48).fill('#A8B9B4').stroke({ color: '#7A877C', width: 2 })
  g.rect(48, 438, 48, 48).stroke({ color: '#D0D8D0', width: 2 })
  g.rect(194, 438, 48, 48).stroke({ color: '#D0D8D0', width: 2 })
  g.rect(894, 430, 30, 62).fill('#8B664A').rect(900, 402, 18, 32).fill('#6F8171')
  g.rect(282, 448, 24, 48).fill('#8B664A').rect(286, 424, 16, 28).fill('#6F8171')
  g.rect(32, 200, 76, 154).fill('#E0D9CD').stroke({ color: '#C4BDB0', width: 2 })
  for (let y = 214; y < 342; y += 30) g.rect(42, y, 56, 18).fill('#BBC2B9')
}

function SceneLabels() {
  const style = { fill: '#2F3631', fontFamily: 'DM Mono', fontSize: 10, fontWeight: '500' as const, letterSpacing: 1 }
  const small = { fill: '#6D776F', fontFamily: 'DM Mono', fontSize: 8, letterSpacing: 1 }
  return <>
    <pixiText text="SALA DO MAESTRO" x={44} y={40} style={style} />
    <pixiText text="COMANDO / DELEGAÇÃO" x={44} y={57} style={small} />
    <pixiText text="SALAS DE COLABORAÇÃO" x={700} y={40} style={style} />
    <pixiText text="CONSULTA  •  REVIEW  •  HANDOFF" x={700} y={57} style={small} />
    <pixiText text="HOT DESKS / TAREFAS" x={316} y={210} style={style} />
    <pixiText text="DESCANSO / OCIOSOS" x={44} y={400} style={style} />
    <pixiText text="ARQUIVO" x={48} y={212} style={small} />
  </>
}

function HotDesk({ station, selected }: { station?: OfficeSceneModel['stations'][number]; selected: boolean }) {
  const slot = station?.slot ?? 0
  const point = stationPosition({ slot })
  const alertColor = station?.alert === 'blocked' ? '#B85A4D' : station?.alert === 'gate' ? '#D0A052' : '#5F8792'
  const label = compactLabel(station?.taskLabel || 'Estação livre')
  const status = station?.alert === 'blocked' ? 'BLOQUEADO' : station?.alert === 'gate' ? 'AGUARDA DECISÃO' : station ? station.status.replace('_', ' ').toUpperCase() : 'DISPONÍVEL'
  return <pixiContainer x={point.x} y={point.y}>
    <pixiGraphics draw={(g: Graphics) => {
      g.clear().rect(0, 18, 104, 34).fill('#8B664A').stroke({ color: selected ? '#D0A052' : '#B28A62', width: selected ? 3 : 2 })
      g.rect(24, 0, 56, 28).fill('#DCE6E1').stroke({ color: station?.taskId ? alertColor : '#9EAA98', width: 3 })
      g.rect(48, 28, 8, 10).fill('#6F8171')
      g.rect(10, 52, 10, 26).fill('#725239').rect(84, 52, 10, 26).fill('#725239')
      if (station?.alert === 'blocked') for (let x = 0; x < 104; x += 14) g.moveTo(x, 84).lineTo(x + 7, 84).stroke({ color: '#B85A4D', width: 2 })
    }} />
    <pixiText text={label} x={4} y={-22} style={{ fill: '#2F3631', fontFamily: 'DM Mono', fontSize: 9 }} />
    <pixiText text={status} x={4} y={-10} style={{ fill: station?.taskId ? alertColor : '#6D776F', fontFamily: 'DM Mono', fontSize: 7 }} />
  </pixiContainer>
}

function CollaborationRooms({ scene }: { scene: OfficeSceneModel }) {
  return <>{[0, 1, 2].map((slot) => {
    const room = scene.rooms.find((item) => item.slot === slot)
    return <pixiContainer key={slot}>
      <pixiText text={room ? compactLabel(room.taskLabel, 14) : `SALA ${String.fromCharCode(65 + slot)} · LIVRE`} x={698 + slot * 82} y={148}
        style={{ fill: room ? '#5F8792' : '#6D776F', fontFamily: 'DM Mono', fontSize: 7, wordWrap: true, wordWrapWidth: 74 }} />
      {room && <pixiText text={room.sessionKind === 'review' ? 'REVIEW' : 'CONSULTA'} x={698 + slot * 82} y={166}
        style={{ fill: room.sessionKind === 'review' ? '#7B8C91' : '#6F8171', fontFamily: 'DM Mono', fontSize: 7 }} />}
    </pixiContainer>
  })}</>
}

function drawPerson(g: Graphics, agent: OfficeAgent, selected: boolean) {
  const { appearance, visualState } = agent
  const sleeping = visualState === 'idle'
  const offline = visualState === 'offline'
  const seated = ['working', 'reviewing', 'blocked', 'awaiting_human', 'failed', 'orchestrating'].includes(visualState)
  g.clear()
  if (selected) g.rect(-18, -27, 36, 48).stroke({ color: '#D0A052', width: 2 })
  if (sleeping) {
    g.ellipse(0, 11, 22, 6).fill({ color: '#2F3631', alpha: 0.18 })
    g.rect(-16, -3, 19, 16).fill(appearance.shirt).stroke({ color: '#2F3631', width: 2 })
    g.rect(2, -3, 13, 13).fill(appearance.skin).stroke({ color: '#2F3631', width: 2 })
    g.rect(6, -5, 9, 5).fill(appearance.hair)
    g.rect(-19, 0, 5, 7).fill(appearance.trousers)
    return
  }
  g.ellipse(0, 19, 17, 5).fill({ color: '#2F3631', alpha: 0.22 })
  g.rect(-9, seated ? 9 : 7, 7, seated ? 9 : 12).fill(appearance.trousers)
  g.rect(2, seated ? 9 : 7, 7, seated ? 9 : 12).fill(appearance.trousers)
  const tint = offline ? '#A9A69C' : appearance.shirt
  const skin = offline ? '#B7B2A7' : appearance.skin
  const hair = offline ? '#88877F' : appearance.hair
  g.rect(-11, -7, 22, 19).fill(tint).stroke({ color: '#2F3631', width: 2 })
  g.rect(-8, -22, 16, 16).fill(skin).stroke({ color: '#2F3631', width: 2 })
  g.rect(-9, -24, 18, 6).fill(hair)
  g.rect(-9, -20, 4, 5).fill(hair)
  if (appearance.accessory === 'glasses') g.moveTo(-7, -16).lineTo(-1, -16).moveTo(1, -16).lineTo(7, -16).stroke({ color: '#2F3631', width: 2 })
  if (appearance.accessory === 'headphones') g.moveTo(-10, -20).lineTo(10, -20).stroke({ color: '#F4F0E7', width: 2 })
  if (appearance.accessory === 'lanyard') g.rect(-2, -5, 4, 7).fill('#D0A052')
}

function AnimatedAgent({ agent, scene, index, selected, reducedMotion }: { agent: OfficeAgent; scene: OfficeSceneModel; index: number; selected: boolean; reducedMotion: boolean }) {
  const target = targetForAgent(agent, scene, index)
  const initial = agent.zone === 'orchestrator-office' ? orchestratorDesk : agent.zone === 'rest-area' ? target : { x: 82 + (index % 4) * 44, y: 462 }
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
  })

  const color = stateColors[agent.visualState]
  const displayName = compactAgentName(agent)
  const showStatus = selected || ['blocked', 'failed', 'awaiting_human', 'orchestrating'].includes(agent.visualState)
  return <pixiContainer ref={container} x={initial.x} y={initial.y}>
    <pixiGraphics draw={(g: Graphics) => drawPerson(g, agent, selected)} />
    <pixiText text={displayName} x={agent.role === 'maestro' ? -26 : -12} y={24} style={{ fill: '#2F3631', fontFamily: 'DM Mono', fontSize: agent.role === 'maestro' ? 9 : 8 }} />
    {showStatus && <pixiText text={stateLabels[agent.visualState].toUpperCase()} x={-18} y={36} style={{ fill: color, fontFamily: 'DM Mono', fontSize: 7 }} />}
    {selected && agent.secondaryConsultations > 0 && <pixiText text={`+${agent.secondaryConsultations} consulta`} x={-18} y={47} style={{ fill: '#5F8792', fontFamily: 'DM Mono', fontSize: 7 }} />}
    {agent.visualState === 'offline' && <pixiText text="OFF" x={12} y={-18} style={{ fill: '#6D776F', fontFamily: 'DM Mono', fontSize: 7 }} />}
    {['blocked', 'failed'].includes(agent.visualState) && <pixiText text="!" x={12} y={-28} style={{ fill: '#B85A4D', fontFamily: 'DM Mono', fontSize: 16, fontWeight: 'bold' }} />}
  </pixiContainer>
}

function DelegationPulse({ active }: { active: boolean }) {
  const graphic = useRef<Graphics>(null)
  useTick((ticker) => {
    if (!graphic.current) return
    graphic.current.alpha = active ? 0.45 + Math.sin(ticker.lastTime / 180) * 0.25 : 0
  })
  return <pixiGraphics ref={graphic} draw={(g: Graphics) => {
    g.clear().moveTo(174, 120).lineTo(292, 132).lineTo(480, 204).stroke({ color: '#D0A052', width: 3 })
    g.circle(174, 120, 6).stroke({ color: '#D0A052', width: 2 })
  }} />
}

function FloorScene({ scene, selectedAgentId, selectedTaskId, reducedMotion }: { scene: OfficeSceneModel; selectedAgentId?: string; selectedTaskId?: string; reducedMotion: boolean }) {
  const emptySlots = Math.max(0, 5 - scene.stations.length)
  const restIndexByAgent = new Map(scene.agents.filter((agent) => agent.zone === 'rest-area').map((agent, index) => [agent.id, index]))
  return <>
    <pixiGraphics draw={drawFloor} />
    <pixiGraphics draw={drawArchitecture} />
    <SceneLabels />
    <DelegationPulse active={!reducedMotion && scene.agents.some((agent) => agent.visualState === 'starting')} />
    <CollaborationRooms scene={scene} />
    {scene.stations.map((station) => <HotDesk key={station.id} station={station} selected={station.taskId === selectedTaskId} />)}
    {Array.from({ length: emptySlots }, (_, index) => <HotDesk key={`empty-${index}`} station={{ id: `empty-${index}`, slot: scene.stations.length + index, taskId: '', taskLabel: '', status: 'draft', alert: 'none' }} selected={false} />)}
    {scene.agents.map((agent, index) => <AnimatedAgent key={agent.id} agent={agent} scene={scene} index={agent.zone === 'rest-area' ? (restIndexByAgent.get(agent.id) ?? index) : index} selected={agent.id === selectedAgentId} reducedMotion={reducedMotion} />)}
  </>
}

export interface OfficeProps {
  selectedAgentId?: string
  selectedTaskId?: string
  offlineAgentIds?: string[]
  onSelectAgent: (agentId: string, taskId?: string) => void
  onSelectTask: (taskId: string) => void
  onClearSelection?: () => void
}

export function Office({ selectedAgentId, selectedTaskId, offlineAgentIds, onSelectAgent, onSelectTask, onClearSelection }: OfficeProps) {
  const { agents, tasks, executions, connections, approvals, policy } = useAppStore()
  const reducedMotion = useReducedMotion()
  const scene = useMemo(() => projectOfficeScene({ agents, tasks, executions, connections, approvals, policy, offlineAgentIds }), [agents, tasks, executions, connections, approvals, policy, offlineAgentIds])
  const restIndexByAgent = useMemo(() => new Map(scene.agents.filter((agent) => agent.zone === 'rest-area').map((agent, index) => [agent.id, index])), [scene])

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
    const next = nextOfficeAgentIndex(index, direction, scene.agents.length)
    if (next < 0) return
    document.getElementById(`office-agent-${next}`)?.focus()
  }

  return <div className="office" onKeyDown={(event) => { if (event.key === 'Escape') onClearSelection?.() }}>
    <div className="office-hud" aria-label="Resumo operacional">
      <div><span>Trabalhando</span><strong>{scene.summary.working}</strong></div>
      <div className={scene.summary.blocked ? 'has-alert' : ''}><span>Bloqueados</span><strong>{scene.summary.blocked}</strong></div>
      <div><span>Tarefas visíveis</span><strong>{scene.summary.activeTasks}</strong></div>
      <p>O escritório inteiro reflete o Event Log persistido.</p>
    </div>
    <div className="office-stage-wrap">
      {/* Pixi's application is remounted when the projected roster/desk
          cardinality changes. This keeps async event hydration from leaving a
          canvas with the initial empty scene in browser renderers. */}
      <Application key={`${scene.agents.length}:${scene.stations.length}:${scene.rooms.length}`} width={OFFICE_WIDTH} height={OFFICE_HEIGHT} background="#F4F0E7" antialias={false} resolution={1}>
        <FloorScene scene={scene} selectedAgentId={selectedAgentId} selectedTaskId={selectedTaskId} reducedMotion={reducedMotion} />
      </Application>
      <div className="office-dom-layer" aria-label="Agentes no escritório">
        {scene.agents.map((agent, index) => {
          const point = targetForAgent(agent, scene, agent.zone === 'rest-area' ? (restIndexByAgent.get(agent.id) ?? index) : index)
          const taskText = agent.taskLabel ? `, tarefa ${agent.taskLabel}` : ''
          return <button id={`office-agent-${index}`} key={agent.id} type="button" className={`office-hit-target ${agent.id === selectedAgentId ? 'selected' : ''}`}
            style={{ left: `${point.x / OFFICE_WIDTH * 100}%`, top: `${point.y / OFFICE_HEIGHT * 100}%` }}
            aria-label={`${agent.name}, ${stateLabels[agent.visualState]}${taskText}`}
            aria-pressed={agent.id === selectedAgentId}
            onKeyDown={(event) => moveFocus(event, index)}
            onClick={() => onSelectAgent(agent.id, agent.taskId)}>
            <span>{agent.name}</span>
          </button>
        })}
        {scene.stations.map((station) => {
          const point = stationPosition(station)
          return <button key={station.id} type="button" className={`office-task-target ${station.taskId === selectedTaskId ? 'selected' : ''}`}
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
      <small>{reducedMotion ? 'Movimento reduzido ativo' : 'Setas percorrem agentes · Esc fecha seleção'}</small>
    </div>
  </div>
}

export { stateLabels }
