import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { poseForState, sceneArt, spriteForPose, type AgentPose, type CastMember } from './cast'
import { findMiranteSeat, isOfficeIdle, OFFICE_IDLE_CTA_SUBTITLE, OFFICE_IDLE_CTA_TEXT } from './office-idle-cta'
import './office-cta.css'
import './office-floor.css'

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

export function isCompactPlate(scale: number, compact?: boolean): boolean {
  return Boolean(compact) || scale < TWO_LINE_MIN_SCALE
}

export interface SceneSeat { member: CastMember; name: string; state: UiState; reason?: string }
/** Última instrução do Mirante a um agente (pulso do Event Log). Mudança de `id` dispara o voo até a mesa. */
export interface SceneDelegation { id: string; agentId: string }
export interface OfficeSceneProps {
  seats: SceneSeat[]
  selectedAgentId?: string
  compact?: boolean
  onSelect: (agentId: string) => void
  onStartConversation?: (agentId: string) => void
  delegation?: SceneDelegation
  /** Demonstração: voa também para a delegação já presente ao abrir a cena. */
  replayDelegation?: boolean
}

/** Abaixo desta largura a grade perde o corredor central e o Mirante não voa sobre as mesas. */
export const MIRANTE_FLIGHT_MIN_WIDTH = 1081
/** Quanto tempo o sabiá fica na mesa do agente quando o movimento está reduzido. */
export const MIRANTE_PERCH_SWAP_MS = 3200
const FLIGHT_QUERY = `(min-width: ${MIRANTE_FLIGHT_MIN_WIDTH}px)`
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** O Mirante faz voos curtos sobre o tapete quando orquestra: há gente trabalhando e ele não espera nem está bloqueado. */
export function shouldMiranteSortie(input: { compact?: boolean; showIdleCta: boolean; workers: number; pose: AgentPose }): boolean {
  return !input.compact && !input.showIdleCta && input.workers > 0 && input.pose !== 'esperando' && input.pose !== 'bloqueado'
}

interface MiranteFlight { key: string; dx: number; dy: number; reduced: boolean }

const matches = (query: string) => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches

/**
 * Deslocamento do sabiá do poleiro até a borda esquerda da mesa do agente (pousa no tampo,
 * longe do monitor). `null` quando a mesa não está na tela.
 */
function measureFlight(root: HTMLElement | null, bird: HTMLElement | null, agentId: string): { dx: number; dy: number } | null {
  if (!root || !bird) return null
  const station = root.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(agentId)}"] .cz-workstation`)
  if (!station) return null
  const from = bird.getBoundingClientRect()
  const to = station.getBoundingClientRect()
  return { dx: Math.round(to.left + 30 - (from.left + from.width / 2)), dy: Math.round(to.top + 70 - from.bottom) }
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

/** Fundo arquitetônico vetorial limpo: janela panorâmica de Brasília ao entardecer + piso amadeirado + tapete central. */
function OfficeBackdrop() {
  return (
    <svg className="cz-bg cz-office-backdrop" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <defs>
        <linearGradient id="cz-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2c2448" />
          <stop offset="45%" stopColor="#7a4265" />
          <stop offset="78%" stopColor="#d97b54" />
          <stop offset="100%" stopColor="#ffd181" />
        </linearGradient>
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

      {/* Janela panorâmica central: Brasília ao pôr do sol */}
      <rect x="380" y="18" width="680" height="186" rx="10" fill="#151124" stroke="#473b62" strokeWidth="4" />
      <rect x="388" y="26" width="664" height="170" rx="6" fill="url(#cz-sky)" />
      {/* Nuvens suaves do entardecer deslizando pela janela */}
      <g className="cz-clouds" opacity="0.28" fill="#ffe8c2">
        <rect x="470" y="54" width="84" height="10" rx="5" />
        <rect x="492" y="46" width="46" height="8" rx="4" />
        <rect x="750" y="64" width="96" height="10" rx="5" />
        <rect x="774" y="56" width="52" height="8" rx="4" />
      </g>
      {/* Sol do Cerrado com halo suave */}
      <circle className="cz-sun-glow" cx="885" cy="154" r="52" fill="#ffe7a8" opacity="0.22" />
      <circle cx="885" cy="154" r="36" fill="#ffe7a8" opacity="0.92" />
      {/* Horizonte e silhueta do Congresso */}
      <path d="M388 176 Q540 156 720 168 T1052 170 L1052 196 L388 196 Z" fill="#3a2847" opacity="0.72" />
      <g fill="#e8e2f0" opacity="0.88">
        <rect x="700" y="92" width="14" height="78" rx="1" />
        <rect x="719" y="92" width="14" height="78" rx="1" />
        <path d="M640 170 Q665 144 690 170 Z" />
        <path d="M744 150 Q774 176 804 150 Z" />
        <rect x="632" y="169" width="180" height="7" rx="2" />
      </g>
      {/* Copa de ipê amarelo à esquerda + pétalas caindo */}
      <g fill="#f5be58" opacity="0.86">
        <circle cx="426" cy="74" r="28" />
        <circle cx="456" cy="58" r="24" />
        <circle cx="408" cy="102" r="22" />
      </g>
      <g className="cz-ipe-petals" fill="#ffd97d">
        <circle className="cz-petal is-p1" cx="436" cy="108" r="2.6" />
        <circle className="cz-petal is-p2" cx="462" cy="96" r="2.2" />
        <circle className="cz-petal is-p3" cx="418" cy="126" r="2.4" />
      </g>
      <g fill="#2e5948" opacity="0.84">
        <circle cx="1014" cy="72" r="30" />
        <circle cx="984" cy="56" r="22" />
        <circle cx="1032" cy="108" r="24" />
      </g>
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

/** Mesa limpa na frente do animal sentado, com monitor animado conforme o estado. */
function WorkstationDesk({ pose, active, muted }: { pose?: AgentPose; active?: boolean; muted?: boolean }) {
  const screenColor = pose === 'trabalhando' ? '#86e5cc' : pose === 'revisando' ? '#b89cff' : pose === 'esperando' ? '#ffd181' : pose === 'bloqueado' ? '#ff9db4' : '#64748b'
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

      {/* Conteúdo vivo na tela do monitor */}
      {!muted && (
        <g>
          {active && (
            <rect className="cz-monitor-glow" x="96" y="44" width="34" height="22" rx="3" fill={screenColor} opacity="0.22" />
          )}
          <rect className={active ? 'cz-screen-line' : undefined} x="101" y="49" width="18" height="2.5" rx="1" fill={screenColor} opacity={active ? 0.95 : 0.4} />
          <rect className={active ? 'cz-screen-line is-delay-2' : undefined} x="101" y="54" width="24" height="2.5" rx="1" fill={screenColor} opacity={active ? 0.85 : 0.3} />
          <rect className={active ? 'cz-screen-line is-delay-3' : undefined} x="101" y="59" width="14" height="2.5" rx="1" fill={screenColor} opacity={active ? 0.75 : 0.25} />
        </g>
      )}

      {/* Teclado + caneca à esquerda (com vapor quando o agente está ativo) */}
      <rect x="52" y="72" width="32" height="5" rx="2" fill="#232d45" stroke="#4c5d82" strokeWidth="1" />
      <rect x="22" y="60" width="10" height="10" rx="2" fill={muted ? '#575366' : '#d97b54'} stroke="#2c1d17" strokeWidth="1.5" />
      {active && !muted && (
        <g className="cz-coffee-steam" stroke="#ffe7c2" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity="0.65">
          <path d="M25 58 Q23 54 26 50" />
          <path d="M29 58 Q31 54 28 50" />
        </g>
      )}
    </svg>
  )
}

export function OfficeScene({ seats, selectedAgentId, compact, onSelect, onStartConversation, delegation, replayDelegation }: OfficeSceneProps) {
  const [filter, setFilter] = useState<OfficeFilter>('all')
  const rootRef = useRef<HTMLDivElement>(null)
  const birdRef = useRef<HTMLSpanElement>(null)
  const [flight, setFlight] = useState<MiranteFlight | null>(null)
  const seenDelegation = useRef<string | undefined>(replayDelegation ? undefined : delegation?.id)
  useEffect(() => {
    if (!delegation || delegation.id === seenDelegation.current) return
    seenDelegation.current = delegation.id
    if (compact || !matches(FLIGHT_QUERY)) return
    const reduced = matches(REDUCED_MOTION_QUERY)
    // Espera um quadro para a mesa recém-criada já estar no layout.
    const frame = window.requestAnimationFrame(() => {
      const offset = measureFlight(rootRef.current, birdRef.current, delegation.agentId)
      if (offset) setFlight({ key: delegation.id, ...offset, reduced })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [delegation, compact])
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

  const pageSeats = useMemo(
    () => seats.filter((seat) => seatPosition(seat.member.seat).page === page),
    [seats, page]
  )

  const miranteSeat = pageSeats.find((seat) => seat.member.mirante)
  const workerSeats = pageSeats.filter((seat) => !seat.member.mirante)
  const totalSlots = Math.max(SEATS_PER_PAGE, Math.ceil(workerSeats.length / 4) * 4)
  const openDesksCount = compact ? 0 : Math.max(0, Math.min(4, totalSlots - workerSeats.length))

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
  const idleMirante = !compact && officeIdle ? findMiranteSeat(seats) : undefined
  const showIdleCta = Boolean(idleMirante && seatPosition(idleMirante.member.seat).page === page)

  const matchesFilter = (state: UiState): boolean => {
    if (filter === 'working') return state === 'running' || state === 'reviewing'
    if (filter === 'attention') return ATTENTION_STATES.has(state)
    return true
  }

  return (
    <div
      ref={rootRef}
      className={'cz-office-canvas' + (compact ? ' is-compact' : '')}
      role="group"
      aria-label="Escritório do squad"
      style={{ fontSize: '12px' }}
    >
      <OfficeBackdrop />

      {!compact && (
        <div className="cz-office-hud">
          <div className="cz-office-hud-stats">
            <span className="cz-office-stat"><strong>{seats.length}</strong> agentes</span>
            <span className="cz-office-stat"><strong>{workingCount}</strong> ativos</span>
            <span className={'cz-office-stat' + (attentionCount > 0 ? ' is-attention' : '')}>
              <strong>{attentionCount}</strong> precisando de você
            </span>
            {openDesksCount > 0 && <span className="cz-office-stat"><strong>+{openDesksCount}</strong> mesas livres</span>}
          </div>

          <div className="cz-office-filters" role="group" aria-label="Filtrar mesas do Escritório">
            <button type="button" className={'cz-office-filter' + (filter === 'all' ? ' is-active' : '')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Todos</button>
            <button type="button" className={'cz-office-filter' + (filter === 'working' ? ' is-active' : '')} aria-pressed={filter === 'working'} onClick={() => setFilter('working')}>Trabalhando</button>
            <button type="button" className={'cz-office-filter' + (filter === 'attention' ? ' is-active' : '')} aria-pressed={filter === 'attention'} onClick={() => setFilter('attention')}>Precisa de você</button>
          </div>
        </div>
      )}

      <div className="cz-office-floor">
        {miranteSeat && (() => {
          const { member, name, state, reason } = miranteSeat
          const meta = stateMeta[state]
          const pose = poseForState[state]
          const sprite = spriteForPose(member.animal, pose) || member.sprite
          const selected = member.agentId === selectedAgentId
          const sortie = !flight && shouldMiranteSortie({ compact, showIdleCta, workers: workerSeats.length, pose })
          const flightVars = flight ? ({ '--cz-fly-x': `${flight.dx}px`, '--cz-fly-y': `${flight.dy}px`, '--cz-fly-face': flight.dx < 0 ? -1 : 1 } as CSSProperties) : undefined
          const birdStyle = flight?.reduced ? { ...flightVars, transform: `translate(${flight.dx}px, ${flight.dy}px)` } : flightVars
          return (
            <div className={'cz-mirante-zone' + (sortie ? ' is-sortie' : '') + (flight ? ' is-delegating' : '')}>
              <button
                key={member.agentId}
                type="button"
                className={`cz-mirante-pod ui-state--${meta.tone}${selected ? ' is-selected' : ''}${matchesFilter(state) ? '' : ' is-dimmed'}`}
                data-pose={pose}
                data-agent-id={member.agentId}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`}
                title={reason}
                style={{ zIndex: flight ? 900 : MIRANTE_HOME.y }}
                onClick={() => onSelect(member.agentId)}
              >
                {(pose === 'esperando' || pose === 'bloqueado') && (
                  <span className="cz-pod-bubble" aria-hidden="true">{pose === 'bloqueado' ? '× Atenção' : '! Ação'}</span>
                )}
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
                    <img className="cz-mirante-perched" src={sprite} alt="" draggable={false} />
                    <span className="cz-mirante-flier" aria-hidden="true" style={{ backgroundImage: `url("${sceneArt.miranteFlight}")` }} />
                  </span>
                </div>
                <span className="cz-pod-plate">
                  <StateIconGlyph icon={meta.icon} />
                  <span className="cz-pod-plate-text">
                    <strong>{name}</strong>
                    {!compact && <small>{reason || meta.label}</small>}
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
          {workerSeats.map(({ member, name, state, reason }, index) => {
            const meta = stateMeta[state]
            const pose = poseForState[state]
            const sprite = spriteForPose(member.animal, pose) || member.sprite
            const selected = member.agentId === selectedAgentId
            const pos = seatPosition(member.seat)
            const active = pose === 'trabalhando' || pose === 'revisando'
            const staggerDelay = `${((member.seat * 0.27) % 1.4).toFixed(2)}s`
            const isRightWing = (index % 4) >= 2

            return (
              <button
                key={member.agentId}
                type="button"
                data-agent-id={member.agentId}
                className={`cz-pod ui-state--${meta.tone}${selected ? ' is-selected' : ''}${isRightWing ? ' is-right-wing' : ''}${matchesFilter(state) ? '' : ' is-dimmed'}`}
                data-pose={pose}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`}
                title={reason}
                style={{ zIndex: pos.y, ['--cz-delay' as string]: staggerDelay }}
                onClick={() => onSelect(member.agentId)}
              >
                {(pose === 'esperando' || pose === 'bloqueado') && (
                  <span className="cz-pod-bubble" aria-hidden="true">{pose === 'bloqueado' ? '× Atenção' : '! Revisar'}</span>
                )}
                <div className="cz-workstation">
                  <WorkstationChair />
                  <img className="cz-workstation-actor" src={sprite} alt="" draggable={false} />
                  <WorkstationDesk pose={pose} active={active} />
                </div>
                <span className="cz-pod-plate">
                  <StateIconGlyph icon={meta.icon} />
                  <span className="cz-pod-plate-text">
                    <strong>{name}</strong>
                    {!compact && <small>{reason || meta.label}</small>}
                  </span>
                </span>
              </button>
            )
          })}

          {Array.from({ length: openDesksCount }, (_, index) => {
            const slotIndex = workerSeats.length + index
            const isRightWing = (slotIndex % 4) >= 2
            return (
              <div key={`open-${index}`} className={'cz-pod-empty' + (isRightWing ? ' is-right-wing' : '')} aria-hidden="true">
                <div className="cz-workstation">
                  <WorkstationChair muted />
                  <WorkstationDesk muted />
                </div>
                <small>Mesa livre</small>
              </div>
            )
          })}
        </div>
      </div>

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
              {room.working > 0 && <i className="cz-room-working" title={`${room.working} trabalhando`} aria-hidden="true" />}
              {room.attention > 0 && <b className="cz-room-attention" title={`${room.attention} precisando de você`}>{room.attention}</b>}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
