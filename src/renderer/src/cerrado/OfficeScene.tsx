import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motionProps } from '../agent-motion'
import { STAGE_NAMES, stageInSentence } from '../stage-names'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { poseForState, sceneArt, spriteForPose, type AgentPose, type CastMember } from './cast'
import { cardPlacement, forwardDesk, quietText, type CardPlacement, type DeskBounds, visibleBubble, type DeskCue, type DeskFatigue } from './office-desk'
import { findMiranteSeat, isOfficeIdle, OFFICE_IDLE_CTA_SUBTITLE, OFFICE_IDLE_CTA_TEXT } from './office-idle-cta'
import './office-cta.css'
import './office-floor.css'
import { DEFAULT_OFFICE_CITY, OFFICE_CITIES, isOfficeCityId, type OfficeCityId } from './office-cities'
import { OfficeWindowView } from './OfficeWindowView'

/**
 * Constantes de geometria mantidas para compatibilidade de testes e projeções.
 */
export const SCENE = {
  w: 768,
  h: 452,
  core: 768,
  vp: { x: 384, y: 152 },
  pad: { x: 340, top: 64, bottom: 360 },
  bgW: 1448,
  bgH: 876,
  columns: [76, 224, 544, 692],
  labelTops: [236, 352, 468, 584]
} as const
export const SEATS_PER_PAGE = 16
/** Posição padrão do Mirante no corredor central (tapete). */
export const MIRANTE_HOME = { x: 384, y: 276 } as const
const MAX_SCENERY_CROP = 0.1
export const TWO_LINE_MIN_SCALE = 1

export function isCompactPlate(scale: number): boolean {
  return scale < TWO_LINE_MIN_SCALE
}

export interface SceneSeat {
  member: CastMember
  name: string
  state: UiState
  reason?: string
  /** Frase do balão: instrução, motivo da falha ou "Sem sinal". */
  line?: string
  /** Nome curto do arquivo ou comando no monitor. Sem isto, a tela fica quieta. */
  screen?: string
  /** Mesa do anfitrião enquanto a consulta ou a revisão dura. A própria mesa fica vazia. */
  visitHostId?: string
  visitKind?: 'consultation' | 'review'
  /** `waiting` fica parado ao lado; `joined` entra na mesa. */
  visitPhase?: 'waiting' | 'joined'
  /** Cansaço antes do corte de sem sinal. Ausente = digitação firme. */
  fatigue?: DeskFatigue
  /** Quando o último sinal chegou, para trazer à frente a mesa que espera há mais tempo. */
  since?: string
}
/** Última instrução do Mirante a um agente (pulso do Event Log). Mudança de `id` dispara o voo até a mesa. */
export interface SceneDelegation { id: string; agentId: string }
export interface OfficeSceneProps {
  seats: SceneSeat[]
  selectedAgentId?: string
  onSelect: (agentId: string) => void
  onStartConversation?: (agentId: string) => void
  delegation?: SceneDelegation
  /** Demonstração: voa também para a delegação já presente ao abrir a cena. */
  replayDelegation?: boolean
  /** Cidade vista pela janela panorâmica. */
  city?: OfficeCityId
  /** Quando presente, o painel do topo mostra o seletor de cidade. */
  onChangeCity?: (city: OfficeCityId) => void
  /** Quando presente, cada mesa livre vira "+ Criar agente" e o agente senta nela. */
  onCreateAgentAtSeat?: (seat: number) => void
  /** Cartão da mesa selecionada. Flutua no espaço livre perto da mesa ou vira painel lateral, nunca sobre outra mesa. */
  card?: ReactNode
}

/** Abaixo desta largura a grade perde o corredor central e o Mirante não voa sobre as mesas. */
export const MIRANTE_FLIGHT_MIN_WIDTH = 1081
/** Quanto tempo o sabiá fica na mesa do agente quando o movimento está reduzido. */
export const MIRANTE_PERCH_SWAP_MS = 3200
const FLIGHT_QUERY = `(min-width: ${MIRANTE_FLIGHT_MIN_WIDTH}px)`

interface MiranteFlight { key: string; dx: number; dy: number; reduced: boolean }

const matches = (query: string) => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches

/** O arco em CSS não entra na conta: o voo sempre parte do poleiro, mesmo no meio do caminho. */
export function flightOffset(
  bird: { left: number; top: number; width: number; height: number },
  desk: { left: number; top: number }
): { dx: number; dy: number } {
  return {
    dx: Math.round(desk.left + 30 - (bird.left + bird.width / 2)),
    dy: Math.round(desk.top + 70 - (bird.top + bird.height))
  }
}

/**
 * Deslocamento do sabiá do poleiro até a borda esquerda da mesa do agente (pousa no tampo,
 * longe do monitor). `null` quando a mesa não está na tela.
 * O retângulo do pássaro é o do layout (offset), não o da transformação do arco.
 */
function measureFlight(root: HTMLElement | null, bird: HTMLElement | null, agentId: string): { dx: number; dy: number } | null {
  const stage = bird?.parentElement
  if (!root || !bird || !(stage instanceof HTMLElement)) return null
  const station = root.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(agentId)}"] .cz-workstation`)
  if (!station) return null
  const stageBox = stage.getBoundingClientRect()
  const desk = station.getBoundingClientRect()
  const zone = bird.closest('.cz-mirante-zone')
  const anchorLeft = zone instanceof HTMLElement ? Number.parseFloat(zone.style.getPropertyValue('--cz-bird-left')) : Number.NaN
  const anchorTop = zone instanceof HTMLElement ? Number.parseFloat(zone.style.getPropertyValue('--cz-bird-top')) : Number.NaN
  return flightOffset(
    {
      left: Number.isFinite(anchorLeft) ? anchorLeft : stageBox.left + bird.offsetLeft,
      top: Number.isFinite(anchorTop) ? anchorTop : stageBox.top + bird.offsetTop,
      width: bird.offsetWidth,
      height: bird.offsetHeight
    },
    { left: desk.left, top: desk.top }
  )
}

export function sceneScale(width: number, height: number, ratio = 1): number {
  const dpr = ratio > 0 ? ratio : 1
  const maxScale = Math.min(width / SCENE.core, height / (SCENE.h * (1 - MAX_SCENERY_CROP)))
  const steps = Math.max(1, Math.floor(maxScale * dpr))
  return steps / dpr
}

export function seatPosition(seat: number) {
  const slot = seat % SEATS_PER_PAGE
  return { page: Math.floor(seat / SEATS_PER_PAGE), x: SCENE.columns[slot % 4], y: SCENE.labelTops[Math.floor(slot / 4)] }
}

export function seatFacing(seat: number): 1 | -1 {
  return (seat % SEATS_PER_PAGE) % 4 < 2 ? 1 : -1
}

type OfficeFilter = 'all' | 'working' | 'attention'

const ATTENTION_STATES = new Set<UiState>(['needs_you', 'delivery_ready', 'plan_pending', 'blocked', 'failed'])

/** Fundo arquitetônico vetorial limpo: janela panorâmica da cidade escolhida ao entardecer + piso amadeirado + tapete central. */
function OfficeBackdrop({ city }: { city: OfficeCityId }) {
  return (
    <svg className="cz-bg cz-office-backdrop" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <defs>
        <linearGradient id="cz-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3b2b27" />
          <stop offset="100%" stopColor="#261c1d" />
        </linearGradient>
        <linearGradient id="cz-carpet" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8f2d38" />
          <stop offset="100%" stopColor="#651e29" />
        </linearGradient>
        <pattern id="cz-planks" width="96" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 32 H96 M48 0 V32" stroke="rgba(255,209,129,0.05)" strokeWidth="1" />
        </pattern>
      </defs>

      {/* Parede superior e ripado sutil */}
      <rect width="1440" height="230" fill="#231c35" />
      <g opacity="0.16">
        {Array.from({ length: 22 }, (_, i) => (
          <rect key={`l-${i}`} x={20 + i * 16} y="20" width="8" height="190" rx="2" fill="#c48d5a" />
        ))}
        {Array.from({ length: 22 }, (_, i) => (
          <rect key={`r-${i}`} x={1084 + i * 16} y="20" width="8" height="190" rx="2" fill="#c48d5a" />
        ))}
      </g>

      {/* Janela panorâmica central: a cidade escolhida ao pôr do sol */}
      <rect x="380" y="18" width="680" height="186" rx="10" fill="#151124" stroke="#473b62" strokeWidth="4" />
      <OfficeWindowView city={city} />
      {/* Divisórias da janela */}
      <rect x="596" y="24" width="6" height="174" fill="#1b152b" />
      <rect x="838" y="24" width="6" height="174" fill="#1b152b" />

      {/* Piso amadeirado amplo */}
      <rect y="226" width="1440" height="674" fill="url(#cz-floor)" />
      <rect y="226" width="1440" height="674" fill="url(#cz-planks)" />
      <line x1="0" y1="226" x2="1440" y2="226" stroke="#533d38" strokeWidth="3" />

      {/* Tapete central do corredor do Mirante */}
      <rect x="630" y="226" width="180" height="674" fill="url(#cz-carpet)" opacity="0.65" />
      <line x1="642" y1="226" x2="642" y2="900" stroke="#ffd181" strokeWidth="2" strokeDasharray="8 6" opacity="0.38" />
      <line x1="798" y1="226" x2="798" y2="900" stroke="#ffd181" strokeWidth="2" strokeDasharray="8 6" opacity="0.38" />
    </svg>
  )
}

/** Cadeira ergonômica posicionada exatamente atrás do bicho sentado. */
function WorkstationChair({ muted }: { muted?: boolean }) {
  return (
    <svg className="cz-workstation-svg cz-chair" viewBox="0 0 148 112" aria-hidden="true">
      {/* Sombra no piso */}
      <ellipse cx="74" cy="102" rx="56" ry="8" fill="rgba(7, 10, 20, 0.45)" />
      {/* Encosto alto e apoio de cabeça */}
      <rect x="46" y="8" width="56" height="54" rx="14" fill={muted ? '#252c40' : '#2d3752'} stroke={muted ? '#3a4562' : '#4a5a7f'} strokeWidth="2" />
      <rect x="54" y="14" width="40" height="40" rx="9" fill={muted ? '#1d2335' : '#222b42'} />
      {/* Braços laterais da cadeira */}
      <rect x="38" y="42" width="10" height="24" rx="4" fill="#1e263b" stroke="#425174" strokeWidth="1.5" />
      <rect x="100" y="42" width="10" height="24" rx="4" fill="#1e263b" stroke="#425174" strokeWidth="1.5" />
    </svg>
  )
}

/** Mesa limpa na frente do animal sentado. O monitor só acende quando há um arquivo ou comando. */
function WorkstationDesk({ pose, screen, dark, muted, fatigue }: { pose?: AgentPose; screen?: string; dark?: boolean; muted?: boolean; fatigue?: DeskFatigue }) {
  const screenColor = pose === 'trabalhando' ? '#86e5cc' : pose === 'revisando' ? '#b89cff' : pose === 'esperando' ? '#ffd181' : pose === 'bloqueado' ? '#ff9db4' : '#64748b'
  const live = Boolean(screen) && !dark && !muted
  const dim = fatigue === 'slumped' ? 0.4 : fatigue === 'tiring' ? 0.7 : 1
  return (
    <svg className="cz-workstation-desk-front" viewBox="0 0 148 112" aria-hidden="true">
      {/* Tampo da mesa de madeira */}
      <rect x="12" y="68" width="124" height="14" rx="4" fill={muted ? '#5e4332' : '#9c6644'} stroke="#2c1d17" strokeWidth="2" />
      <rect x="14" y="70" width="120" height="4" rx="2" fill={muted ? '#73533f' : '#bd8258'} opacity="0.7" />
      {/* Pés da mesa */}
      <rect x="20" y="82" width="10" height="20" rx="2" fill="#5e3a28" stroke="#2c1d17" strokeWidth="1.5" />
      <rect x="118" y="82" width="10" height="20" rx="2" fill="#5e3a28" stroke="#2c1d17" strokeWidth="1.5" />
      {/* Painel frontal */}
      <rect x="30" y="82" width="88" height="14" fill="#462b1f" opacity="0.82" />

      {/* Monitor à direita (deixa o rosto do animal 100% livre no centro!) */}
      <rect x="94" y="42" width="38" height="26" rx="4" fill="#141b2d" stroke="#4c5d82" strokeWidth="2" />
      <rect x="98" y="46" width="30" height="18" rx="2" fill="#0d1322" />
      <rect x="110" y="68" width="6" height="4" fill="#4c5d82" />
      <rect x="104" y="71" width="18" height="3" rx="1.5" fill="#4c5d82" />

      {/* Conteúdo vivo na tela do monitor: o nome do que está aberto, ou tela apagada. */}
      {live && (
        <g opacity={dim}>
          <rect className="cz-monitor-glow" x="96" y="44" width="34" height="22" rx="3" fill={screenColor} opacity="0.22" />
          <text className="cz-screen-name" x="113" y="57" textAnchor="middle" fill={screenColor} fontSize="3.6" fontFamily="ui-sans-serif, sans-serif">{screen}</text>
        </g>
      )}

      {/* Teclado + caneca à esquerda (com vapor quando há trabalho na tela) */}
      <rect x="52" y="72" width="32" height="5" rx="2" fill="#232d45" stroke="#4c5d82" strokeWidth="1" />
      <rect x="22" y="60" width="10" height="10" rx="2" fill={muted || dark ? '#575366' : '#d97b54'} stroke="#2c1d17" strokeWidth="1.5" />
      {live && (
        <g className="cz-coffee-steam" stroke="#ffe7c2" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity="0.65">
          <path d="M25 58 Q23 54 26 50" />
          <path d="M29 58 Q31 54 28 50" />
        </g>
      )}
    </svg>
  )
}

function visitorsOf(seats: readonly SceneSeat[], hostId: string): SceneSeat[] {
  return seats.filter((seat) => seat.visitHostId === hostId)
}

function seatLabel(seat: SceneSeat, seats: readonly SceneSeat[]): string {
  const meta = stateMeta[seat.state]
  const parts = [seat.name, meta.label]
  if (seat.reason) parts.push(seat.reason)
  if (seat.visitHostId) {
    const host = seats.find((item) => item.member.agentId === seat.visitHostId)
    if (host) parts.push(`${seat.visitPhase === 'waiting' ? 'esperando ao lado de' : 'na mesa de'} ${host.name}`)
  }
  const visitors = visitorsOf(seats, seat.member.agentId)
  if (visitors.length) parts.push(`com visita de ${visitors.map((item) => item.name).join(' e ')}`)
  return parts.join(', ')
}

function DeskVisitors({ visitors }: { visitors: readonly SceneSeat[] }) {
  if (!visitors.length) return null
  return (
    <span className="cz-visitors">
      {visitors.map((visitor) => {
        const waiting = visitor.visitPhase === 'waiting'
        const pose = waiting ? 'ocioso' : poseForState[visitor.state]
        const sprite = spriteForPose(visitor.member.animal, pose) || visitor.member.sprite
        return (
          <span key={visitor.member.agentId} className="cz-visitor" data-visit={visitor.visitKind} data-phase={waiting ? 'waiting' : 'joined'} data-agent-id={visitor.member.agentId}>
            {visitor.line && <span className="cz-pod-bubble">{visitor.line}</span>}
            <img src={sprite} alt="" draggable={false} {...(waiting ? {} : motionProps(visitor.member.agentId, visitor.state))} />
          </span>
        )
      })}
    </span>
  )
}

export function OfficeScene({ seats, selectedAgentId, onSelect, onStartConversation, delegation, replayDelegation, city = DEFAULT_OFFICE_CITY, onChangeCity, onCreateAgentAtSeat, card }: OfficeSceneProps) {
  const [filter, setFilter] = useState<OfficeFilter>('all')
  const rootRef = useRef<HTMLDivElement>(null)
  const birdRef = useRef<HTMLSpanElement>(null)
  const birdAnchor = useRef({ left: 4, top: 4 })
  const [flight, setFlight] = useState<MiranteFlight | null>(null)
  const seenDelegation = useRef<string | undefined>(replayDelegation ? undefined : delegation?.id)
  const cues = useMemo<DeskCue[]>(() => seats.map((seat) => ({
    agentId: seat.member.agentId, state: seat.state, since: seat.since, mirante: seat.member.mirante
  })), [seats])
  const forwardId = forwardDesk(cues)
  // O pássaro em voo sai do empilhamento da sala (position: fixed) para passar na frente
  // das mesas e do cartão. A âncora é o poleiro, não o quadro atual do arco.
  useLayoutEffect(() => {
    const bird = birdRef.current
    const stage = bird?.parentElement
    const zone = bird?.closest('.cz-mirante-zone')
    if (!bird || !(stage instanceof HTMLElement) || !(zone instanceof HTMLElement)) return
    const place = () => {
      if (getComputedStyle(bird).position !== 'fixed') {
        birdAnchor.current = { left: bird.offsetLeft, top: bird.offsetTop }
      }
      const box = stage.getBoundingClientRect()
      zone.style.setProperty('--cz-bird-left', `${box.left + birdAnchor.current.left}px`)
      zone.style.setProperty('--cz-bird-top', `${box.top + birdAnchor.current.top}px`)
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(stage)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  })
  useEffect(() => {
    if (!delegation || delegation.id === seenDelegation.current) return
    seenDelegation.current = delegation.id
    if (!matches(FLIGHT_QUERY)) return
    // O voo até a mesa também acontece com "reduzir movimento": sem ele o sabiá só troca de lugar.
    const frame = window.requestAnimationFrame(() => {
      const offset = measureFlight(rootRef.current, birdRef.current, delegation.agentId)
      if (offset) setFlight({ key: delegation.id, ...offset, reduced: false })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [delegation])
  // Movimento reduzido: não há animação (o CSS global zera todas); o sabiá só aparece pousado na
  // mesa do agente por alguns segundos e volta ao poleiro.
  useEffect(() => {
    if (!flight?.reduced) return
    const timer = window.setTimeout(() => setFlight(null), MIRANTE_PERCH_SWAP_MS)
    return () => window.clearTimeout(timer)
  }, [flight])
  const pages = Math.max(1, ...seats.map((seat) => seatPosition(seat.member.seat).page + 1))
  const selectedSeat = seats.find((seat) => seat.member.agentId === selectedAgentId)?.member.seat ?? 0
  const [page, setPage] = useState(0)
  useEffect(() => setPage(seatPosition(selectedSeat).page), [selectedSeat])

  // Cartão da mesa: mede sem pintar (measure), decide pelo espaço livre e só mede de novo quando
  // muda a mesa, a sala ou o tamanho da janela. Assim o painel, que estreita a planta, não oscila.
  const floorRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [cardSpot, setCardSpot] = useState<CardSpot>({ side: 'measure' })
  const [viewport, setViewport] = useState(0)
  const hasCard = card != null
  useEffect(() => {
    if (!hasCard) return
    const resize = () => setViewport((value) => value + 1)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [hasCard])
  useLayoutEffect(() => { setCardSpot({ side: 'measure' }) }, [selectedAgentId, page, hasCard, viewport])
  useLayoutEffect(() => {
    if (cardSpot.side !== 'measure' || !hasCard) return
    setCardSpot(measureCardSpot(floorRef.current, cardRef.current))
  }, [cardSpot, hasCard])

  const pageSeats = useMemo(
    () => seats.filter((seat) => seatPosition(seat.member.seat).page === page),
    [seats, page]
  )

  const miranteSeat = pageSeats.find((seat) => seat.member.mirante)
  const workerSeats = pageSeats.filter((seat) => !seat.member.mirante)
  /**
   * Mesas na ordem do número delas: uma vaga no meio (agente removido ou mesa escolhida mais
   * à frente) aparece como mesa livre no lugar certo.
   */
  const cells = useMemo(() => {
    const result: Array<{ kind: 'worker'; seat: SceneSeat } | { kind: 'free'; castSeat: number }> = []
    let cursor = page * SEATS_PER_PAGE + 1
    for (const seat of [...workerSeats].sort((a, b) => a.member.seat - b.member.seat)) {
      while (cursor < seat.member.seat) result.push({ kind: 'free', castSeat: cursor++ })
      result.push({ kind: 'worker', seat })
      cursor = seat.member.seat + 1
    }
    const capacity = Math.max(SEATS_PER_PAGE, Math.ceil(result.length / 4) * 4)
    const trailing = Math.max(0, Math.min(4, capacity - result.length))
    for (let i = 0; i < trailing; i++) result.push({ kind: 'free', castSeat: cursor++ })
    return result
  }, [workerSeats, page])
  const freeDesksCount = cells.filter((cell) => cell.kind === 'free').length

  const workingCount = seats.filter((seat) => seat.state === 'running' || seat.state === 'reviewing').length
  const attentionCount = seats.filter((seat) => ATTENTION_STATES.has(seat.state)).length

  const roomSummaries = useMemo(() => (
    Array.from({ length: pages }, (_, roomIndex) => {
      const members = seats.filter((seat) => seatPosition(seat.member.seat).page === roomIndex)
      return {
        index: roomIndex,
        total: members.length,
        working: members.filter((seat) => seat.state === 'running' || seat.state === 'reviewing').length,
        attention: members.filter((seat) => ATTENTION_STATES.has(seat.state)).length
      }
    })
  ), [seats, pages])

  const officeIdle = isOfficeIdle(seats)
  const idleMirante = officeIdle ? findMiranteSeat(seats) : undefined
  const showIdleCta = Boolean(idleMirante && seatPosition(idleMirante.member.seat).page === page)

  const matchesFilter = (state: UiState): boolean => {
    if (filter === 'working') return state === 'running' || state === 'reviewing'
    if (filter === 'attention') return ATTENTION_STATES.has(state)
    return true
  }

  return (
    <div
      ref={rootRef}
      className="cz-office-canvas"
      role="group"
      aria-label="Escritório do squad"
      style={{ fontSize: '12px' }}
    >
      <div className="cz-office-hud">
        <p className="cz-office-hud-stats">
          {workerSeats.length === 0
            ? <span className="cz-office-stat"><strong>0</strong> agentes · converse com o Mirante para começar</span>
            : <span className="cz-office-stat"><strong>{seats.length}</strong> agentes</span>}
          <span className="cz-office-stat"><strong>{workingCount}</strong> ativos</span>
          <span className={'cz-office-stat' + (attentionCount > 0 ? ' is-attention' : '')}>
            <strong>{attentionCount}</strong> {stageInSentence('needsYou')}
          </span>
          {freeDesksCount > 0 && <span className="cz-office-stat"><strong>+{freeDesksCount}</strong> mesas livres</span>}
        </p>

        <div className="cz-office-filters" role="group" aria-label="Filtrar mesas do Escritório">
          <button type="button" className={'cz-office-filter' + (filter === 'all' ? ' is-active' : '')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Todos</button>
          <button type="button" className={'cz-office-filter' + (filter === 'working' ? ' is-active' : '')} aria-pressed={filter === 'working'} onClick={() => setFilter('working')}>{STAGE_NAMES.doing}</button>
          <button type="button" className={'cz-office-filter' + (filter === 'attention' ? ' is-active' : '')} aria-pressed={filter === 'attention'} onClick={() => setFilter('attention')}>{STAGE_NAMES.needsYou}</button>
        </div>

        {onChangeCity && (
          <label className="cz-office-city">
            <span>Vista</span>
            <select value={city} aria-label="Cidade vista pela janela do Escritório" onChange={(event) => { if (isOfficeCityId(event.target.value)) onChangeCity(event.target.value) }}>
              {OFFICE_CITIES.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.uf}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className={'cz-office-stage' + (hasCard && cardSpot.side === 'panel' ? ' has-desk-panel' : '')}>
      <OfficeBackdrop city={city} />

      <div className="cz-office-floor" ref={floorRef}>
        {miranteSeat && (() => {
          const { member, name, state, reason, line } = miranteSeat
          const meta = stateMeta[state]
          const pose = poseForState[state]
          const sprite = spriteForPose(member.animal, pose) || member.sprite
          const selected = member.agentId === selectedAgentId
          const silent = state === 'no_signal'
          const bubble = visibleBubble(line, false, false)
          const flightVars = flight ? ({ '--cz-fly-x': `${flight.dx}px`, '--cz-fly-y': `${flight.dy}px`, '--cz-fly-face': flight.dx < 0 ? -1 : 1 } as CSSProperties) : undefined
          const birdStyle = flight?.reduced ? { ...flightVars, transform: `translate(${flight.dx}px, ${flight.dy}px)` } : flightVars
          return (
            <div className={'cz-mirante-zone' + (flight ? ' is-delegating' : '')}>
              <button
                key={member.agentId}
                type="button"
                className={`cz-mirante-pod ui-state--${meta.tone}${selected ? ' is-selected' : ''}${matchesFilter(state) ? '' : ' is-dimmed'}`}
                data-pose={pose}
                data-agent-id={member.agentId}
                data-signal={silent ? 'off' : undefined}
                aria-current={selected ? 'true' : undefined}
                aria-label={seatLabel(miranteSeat, seats)}
                title={reason}
                style={{ zIndex: flight ? 900 : MIRANTE_HOME.y }}
                onClick={() => onSelect(member.agentId)}
              >
                {bubble && <span className="cz-pod-bubble" aria-hidden="true">{bubble}</span>}
                <div className="cz-mirante-stage">
                  <img className="cz-mirante-perch" src={sceneArt.perch} alt="" draggable={false} />
                  <span className="cz-mirante-shadow" aria-hidden="true" style={flightVars} />
                  <span
                    ref={birdRef}
                    key={flight?.key ?? 'pousado'}
                    className={'cz-mirante-bird' + (flight ? (flight.reduced ? ' is-perch-swap' : ' is-delegate-flight') : '')}
                    style={birdStyle}
                    onAnimationEnd={(event) => { if (event.animationName === 'cz-mirante-delegate') setFlight(null) }}
                  >
                    <img className="cz-mirante-perched" src={sprite} alt="" draggable={false} {...motionProps(member.agentId, state)} />
                    <span className="cz-mirante-flier" aria-hidden="true" style={{ backgroundImage: `url("${sceneArt.miranteFlight}")` }} />
                  </span>
                </div>
                <span className="cz-pod-plate">
                  <StateIconGlyph icon={meta.icon} />
                  <span className="cz-pod-plate-text">
                    <strong>{name}</strong>
                    <small>{reason || meta.label}</small>
                  </span>
                </span>
              </button>

              {showIdleCta && idleMirante && (
                <button
                  type="button"
                  className="cz-mirante-cta"
                  aria-label={`${OFFICE_IDLE_CTA_TEXT} — iniciar conversa com o Mirante`}
                  onClick={() => (onStartConversation ?? onSelect)(idleMirante.member.agentId)}
                >
                  <span className="cz-mirante-cta-title">{OFFICE_IDLE_CTA_TEXT}</span>
                  <span className="cz-mirante-cta-sub">{OFFICE_IDLE_CTA_SUBTITLE}</span>
                </button>
              )}
            </div>
          )
        })()}

        <div className="cz-office-wings">
          {cells.map((cell, index) => {
            if (cell.kind === 'free') {
              const isRightWing = (index % 4) >= 2
              const desk = <>
                <div className="cz-workstation">
                  <WorkstationChair muted />
                  <WorkstationDesk muted />
                </div>
                <small>{onCreateAgentAtSeat ? <><span className="cz-pod-empty-idle">Mesa livre</span><span className="cz-pod-empty-create" aria-hidden="true">+ Criar agente</span></> : 'Mesa livre'}</small>
              </>
              // A cena numera a partir de 1 (0 é o Mirante); o pedido de criação usa a mesa da grade (0 = primeira).
              return onCreateAgentAtSeat
                ? <button key={`free-${cell.castSeat}`} type="button" className={'cz-pod-empty is-creatable' + (isRightWing ? ' is-right-wing' : '')} aria-label="Criar agente nesta mesa livre" onClick={() => onCreateAgentAtSeat(cell.castSeat - 1)}>{desk}</button>
                : <div key={`free-${cell.castSeat}`} className={'cz-pod-empty' + (isRightWing ? ' is-right-wing' : '')} aria-hidden="true">{desk}</div>
            }
            const { member, name, state, reason, line, screen, visitHostId, fatigue } = cell.seat
            const meta = stateMeta[state]
            const pose = poseForState[state]
            const sprite = spriteForPose(member.animal, pose) || member.sprite
            const selected = member.agentId === selectedAgentId
            const pos = seatPosition(member.seat)
            const staggerDelay = `${((member.seat * 0.27) % 1.4).toFixed(2)}s`
            const isRightWing = (index % 4) >= 2
            const silent = state === 'no_signal'
            const away = Boolean(visitHostId)
            const hostOnThisPage = away && pageSeats.some((item) => item.member.agentId === visitHostId)
            const bubble = visibleBubble(line, away, hostOnThisPage)
            const visitors = visitorsOf(seats, member.agentId)
            const borrowed = !away && !silent && !screen ? visitors.find((visitor) => visitor.screen) : undefined
            const monitor = away || silent ? undefined : screen ?? borrowed?.screen
            const monitorPose = borrowed ? poseForState[borrowed.state] : pose
            const forward = member.agentId === forwardId
            const quiet = quietText(fatigue)

            return (
              <button
                key={member.agentId}
                type="button"
                data-agent-id={member.agentId}
                className={`cz-pod ui-state--${meta.tone}${selected ? ' is-selected' : ''}${isRightWing ? ' is-right-wing' : ''}${away ? ' is-away' : ''}${forward ? ' is-forward' : ''}${matchesFilter(state) ? '' : ' is-dimmed'}`}
                data-pose={pose}
                data-signal={silent ? 'off' : undefined}
                data-fatigue={fatigue}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${seatLabel(cell.seat, seats)}${quiet ? `, ${quiet}` : ''}${forward ? ', em primeiro plano' : ''}`}
                title={reason || line}
                style={{ zIndex: forward ? 800 : pos.y, ['--cz-delay' as string]: staggerDelay }}
                onClick={() => onSelect(member.agentId)}
              >
                {bubble && <span className="cz-pod-bubble" aria-hidden="true">{bubble}</span>}
                <div className="cz-workstation">
                  <WorkstationChair />
                  {!away && <img className="cz-workstation-actor" src={sprite} alt="" draggable={false} {...motionProps(member.agentId, state)} />}
                  <WorkstationDesk pose={monitorPose} screen={monitor} dark={silent} fatigue={fatigue} />
                  <DeskVisitors visitors={visitors} />
                </div>
                <span className="cz-pod-plate">
                  <StateIconGlyph icon={meta.icon} />
                  <span className="cz-pod-plate-text">
                    <strong>{name}</strong>
                    <small>{reason || meta.label}</small>
                    {quiet && <small>{quiet}</small>}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        {hasCard && cardSpot.side !== 'panel' && (
          <div ref={cardRef} className="cz-desk-card" data-placement={cardSpot.side} style={cardSpot.side === 'measure' ? undefined : { left: cardSpot.x, top: cardSpot.y }}>{card}</div>
        )}
      </div>
      {hasCard && cardSpot.side === 'panel' && <div className="cz-desk-card is-panel" data-placement="panel">{card}</div>}

      {pages > 1 && (
        <nav className="cz-pager" aria-label="Salas do Escritório">
          {roomSummaries.map((room) => (
            <button
              key={room.index}
              type="button"
              className={'cz-room-pill' + (room.index === page ? ' is-active' : '')}
              aria-current={room.index === page ? 'page' : undefined}
              onClick={() => setPage(room.index)}
            >
              <span>Sala {room.index + 1}</span>
              <small>{room.total}</small>
              {room.working > 0 && <i className="cz-room-working" title={`${room.working} ${stageInSentence('doing')}`} aria-hidden="true" />}
              {room.attention > 0 && <b className="cz-room-attention" title={`${room.attention} ${stageInSentence('needsYou')}`}>{room.attention}</b>}
            </button>
          ))}
        </nav>
      )}
      </div>
    </div>
  )
}

type CardSpot = CardPlacement | { side: 'measure' }

/** Caixa de um elemento em coordenadas do conteúdo da planta (inclui a parte rolada). */
export function boxInFloor(box: { left: number; top: number; width: number; height: number }, floor: { left: number; top: number; scrollLeft: number; scrollTop: number }): DeskBounds {
  return { x: box.left - floor.left + floor.scrollLeft, y: box.top - floor.top + floor.scrollTop, width: box.width, height: box.height }
}

function measureCardSpot(floor: HTMLElement | null, cardBox: HTMLElement | null): CardPlacement {
  const selected = floor?.querySelector('.cz-pod.is-selected, .cz-mirante-pod.is-selected')
  if (!floor || !cardBox || !selected) return { side: 'panel' }
  const origin = floor.getBoundingClientRect()
  const frame = { left: origin.left + floor.clientLeft, top: origin.top + floor.clientTop, scrollLeft: floor.scrollLeft, scrollTop: floor.scrollTop }
  const desks = Array.from(floor.querySelectorAll('.cz-pod, .cz-mirante-pod'))
  return cardPlacement({
    desk: boxInFloor(selected.getBoundingClientRect(), frame),
    otherDesks: desks.filter((desk) => desk !== selected).map((desk) => boxInFloor(desk.getBoundingClientRect(), frame)),
    card: { width: cardBox.offsetWidth, height: cardBox.offsetHeight },
    room: { width: floor.scrollWidth, height: floor.scrollHeight }
  })
}
