import { useEffect, useMemo, useRef, useState } from 'react'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { MAESTRO_WALK_FRAMES, poseForState, sceneArt, spriteForPose, type CastMember } from './cast'
import { findMaestroSeat, isOfficeIdle, OFFICE_IDLE_CTA_SUBTITLE, OFFICE_IDLE_CTA_TEXT } from './office-idle-cta'
import './office-cta.css'

/**
 * Cena em pixels nativos 768×452 com perspectiva fixa de 1 ponto central VP=(384, 152).
 * O fundo estendido (1448×876) continua piso, parede e céu sem mostrar faixa lisa.
 */
export const SCENE = {
  w: 768,
  h: 452,
  core: 768,
  vp: { x: 384, y: 152 },
  pad: { x: 340, top: 64, bottom: 360 },
  bgW: 1448,
  bgH: 876,
  columns: [82, 222, 546, 686],
  labelTops: [248, 336, 424]
} as const
export const SEATS_PER_PAGE = 12
/** Posição padrão do Maestro no corredor central (tapete). */
export const MAESTRO_HOME = { x: 384, y: 276 } as const
/** Corte máximo de cenário (céu no topo) antes de descer um degrau de escala, preservando mesas e placas. */
const MAX_SCENERY_CROP = 0.1
/** Escala mínima em que a etiqueta de duas linhas (nome + estado) cabe sem encobrir a fileira abaixo. */
export const TWO_LINE_MIN_SCALE = 1

export function isCompactPlate(scale: number, compact?: boolean): boolean {
  return Boolean(compact) || scale < TWO_LINE_MIN_SCALE
}

export interface SceneSeat { member: CastMember; name: string; state: UiState; reason?: string }
export interface OfficeSceneProps { seats: SceneSeat[]; selectedAgentId?: string; compact?: boolean; onSelect: (agentId: string) => void; onStartConversation?: (agentId: string) => void }

/**
 * Escala sempre múltipla inteira do pixel físico (devicePixelRatio), sem fração.
 * Permite cortar até 10% do cenário vertical (céu no topo) antes de descer um degrau,
 * mantendo todas as mesas, personagens e etiquetas dentro do quadro.
 */
export function sceneScale(width: number, height: number, ratio = 1): number {
  const dpr = ratio > 0 ? ratio : 1
  const maxScale = Math.min(width / SCENE.core, height / (SCENE.h * (1 - MAX_SCENERY_CROP)))
  const steps = Math.max(1, Math.floor(maxScale * dpr))
  return steps / dpr
}

/** Posição da mesa dentro da página: grade 4 colunas × 3 fileiras com corredor central em x=384. */
export function seatPosition(seat: number) {
  const slot = seat % SEATS_PER_PAGE
  return { page: Math.floor(seat / SEATS_PER_PAGE), x: SCENE.columns[slot % 4], y: SCENE.labelTops[Math.floor(slot / 4)] }
}

/** Direção do rosto do agente na mesa: colunas da esquerda olham para o centro (+1), direita olham para o centro (-1). */
export function seatFacing(seat: number): 1 | -1 {
  return (seat % SEATS_PER_PAGE) % 4 < 2 ? 1 : -1
}

interface MaestroWalkState {
  x: number
  y: number
  facing: 1 | -1
  walking: boolean
}

interface PatrolWaypoint {
  x: number
  y: number
  facing: 1 | -1
  pause: number
}

const DEFAULT_PATROL: PatrolWaypoint[] = [
  { x: 334, y: 254, facing: -1, pause: 1.8 },
  { x: 434, y: 254, facing: 1, pause: 1.8 },
  { x: 434, y: 342, facing: 1, pause: 1.8 },
  { x: 434, y: 422, facing: 1, pause: 1.6 },
  { x: 334, y: 422, facing: -1, pause: 1.8 },
  { x: 334, y: 342, facing: -1, pause: 1.8 }
]

const URGENT_STATES = new Set<UiState>(['blocked', 'failed', 'needs_you', 'delivery_ready', 'plan_pending'])

function buildPatrolWaypoints(pageSeats: SceneSeat[]): PatrolWaypoint[] {
  const seated = pageSeats.filter((s) => !s.member.maestro)
  const urgent = seated.filter((s) => URGENT_STATES.has(s.state))
  const pool = urgent.length > 0 ? urgent : seated.filter((s) => s.state === 'running' || s.state === 'reviewing')
  if (pool.length === 0) return DEFAULT_PATROL
  return pool.map((s) => {
    const pos = seatPosition(s.member.seat)
    const isLeft = pos.x < SCENE.vp.x
    return { x: isLeft ? 334 : 434, y: Math.min(426, pos.y + 6), facing: isLeft ? -1 : 1, pause: urgent.length > 0 ? 2.4 : 1.9 }
  })
}

export function OfficeScene({ seats, selectedAgentId, compact, onSelect, onStartConversation }: OfficeSceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ scale: compact ? 1 : 2, top: 0 })
  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width <= 0 || height <= 0) return
      const scale = sceneScale(width, height, window.devicePixelRatio || 1)
      const top = Math.min(0, Math.round(height - SCENE.h * scale))
      setView({ scale, top })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const { scale, top } = view
  const compactPlates = isCompactPlate(scale, compact)
  const pages = Math.max(1, ...seats.map((seat) => seatPosition(seat.member.seat).page + 1))
  const selectedSeat = seats.find((seat) => seat.member.agentId === selectedAgentId)?.member.seat ?? 0
  const [page, setPage] = useState(0)
  useEffect(() => setPage(seatPosition(selectedSeat).page), [selectedSeat])

  const pageSeats = useMemo(
    () => seats.filter((seat) => seatPosition(seat.member.seat).page === page),
    [seats, page]
  )
  const officeIdle = isOfficeIdle(seats)
  const waypoints = useMemo(() => buildPatrolWaypoints(pageSeats), [pageSeats])
  const [maestroWalk, setMaestroWalk] = useState<MaestroWalkState>({ x: MAESTRO_HOME.x, y: MAESTRO_HOME.y, facing: 1, walking: false })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || compact || officeIdle) {
      setMaestroWalk({ x: MAESTRO_HOME.x, y: MAESTRO_HOME.y, facing: 1, walking: false })
      return
    }
    let raf = 0
    let last: number | null = null
    let wpIdx = 0
    let pauseLeft = 0.8
    let cx: number = MAESTRO_HOME.x
    let cy: number = MAESTRO_HOME.y
    let facing: 1 | -1 = 1
    let walking = false

    const step = (now: number) => {
      if (last === null) last = now
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000))
      last = now
      const target = waypoints[wpIdx % waypoints.length]
      const dx = target.x - cx
      const dy = target.y - cy
      const dist = Math.hypot(dx, dy)
      if (dist > 2) {
        const move = Math.min(dist, 42 * dt)
        cx += (dx / dist) * move
        cy += (dy / dist) * move
        if (Math.abs(dx) > 1) facing = dx > 0 ? 1 : -1
        walking = true
      } else {
        cx = target.x
        cy = target.y
        facing = target.facing
        walking = false
        pauseLeft -= dt
        if (pauseLeft <= 0) {
          wpIdx = (wpIdx + 1) % waypoints.length
          pauseLeft = waypoints[wpIdx % waypoints.length].pause
        }
      }
      const rx = Math.round(cx)
      const ry = Math.round(cy)
      setMaestroWalk((prev) =>
        prev.x === rx && prev.y === ry && prev.facing === facing && prev.walking === walking
          ? prev
          : { x: rx, y: ry, facing, walking }
      )
      raf = window.requestAnimationFrame(step)
    }
    raf = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(raf)
  }, [compact, officeIdle, waypoints])

  const px = (value: number) => `${value * scale}px`
  const image = (src: string, x: number, y: number, w: number, h: number, flip = false) => (
    <img
      src={src}
      alt=""
      draggable={false}
      style={{
        left: px(x),
        top: px(y),
        width: px(w),
        height: px(h),
        transform: flip ? 'scaleX(-1)' : undefined
      }}
    />
  )

  const idleMaestro = !compact && officeIdle ? findMaestroSeat(seats) : undefined
  const showIdleCta = Boolean(idleMaestro && seatPosition(idleMaestro.member.seat).page === page)

  return (
    <div ref={host} className={'cz-scene' + (compactPlates ? ' is-compact' : '')}>
      <div
        className="cz-stage"
        role="group"
        aria-label="Escritório do squad"
        style={{
          width: px(SCENE.w),
          height: px(SCENE.h),
          top: `${top}px`,
          fontSize: `${Math.max(12, (compactPlates ? 11 : 12) * Math.max(1, scale * 0.72))}px`
        }}
      >
        <img
          className="cz-bg"
          src={sceneArt.background}
          alt=""
          draggable={false}
          style={{ left: px(-SCENE.pad.x), top: px(-SCENE.pad.top), width: px(SCENE.bgW), height: px(SCENE.bgH) }}
        />

        {/* Camada do mundo: Y-sorting real (Z = footY) — quanto mais baixo na tela, mais à frente. */}
        {pageSeats.map(({ member, name, state, reason }) => {
          const meta = stateMeta[state]
          const pose = poseForState[state]
          const sprite = spriteForPose(member.animal, pose) || member.sprite
          const selected = member.agentId === selectedAgentId

          if (member.maestro) {
            const mx = maestroWalk.x
            const my = maestroWalk.y
            const flip = maestroWalk.facing < 0
            return (
              <button
                key={member.agentId}
                type="button"
                className={`cz-seat is-maestro ui-state--${meta.tone}${selected ? ' is-selected' : ''}${maestroWalk.walking ? ' is-walking' : ''}`}
                data-pose={pose}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`}
                title={reason}
                onClick={() => onSelect(member.agentId)}
                style={{ left: px(mx - 32), top: px(my - 76), width: px(64), height: px(80), zIndex: Math.round(my) }}
              >
                <span className="cz-shadow" style={{ left: px(15), top: px(71), width: px(34), height: px(9) }} aria-hidden="true" />
                {maestroWalk.walking && sceneArt.maestroWalk ? (
                  <span
                    className="cz-maestro-walk"
                    aria-hidden="true"
                    style={{
                      left: 0,
                      top: 0,
                      width: px(64),
                      height: px(80),
                      backgroundImage: `url(${sceneArt.maestroWalk})`,
                      backgroundSize: `${px(64 * MAESTRO_WALK_FRAMES)} ${px(80)}`,
                      transform: flip ? 'scaleX(-1)' : undefined
                    }}
                  />
                ) : (
                  image(sceneArt.maestroBody || sprite, 0, 0, 64, 80, flip)
                )}
              </button>
            )
          }

          const { x, y } = seatPosition(member.seat)
          const facing = seatFacing(member.seat)
          const flip = facing < 0
          // Rosto 100% livre: monitor fica na lateral interna da mesa, animal senta no lado aberto.
          const charLeft = flip ? 35 : 3
          return (
            <button
              key={member.agentId}
              type="button"
              className={`cz-seat ui-state--${meta.tone}${selected ? ' is-selected' : ''}`}
              data-pose={pose}
              aria-current={selected ? 'true' : undefined}
              aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`}
              title={reason}
              onClick={() => onSelect(member.agentId)}
              style={{ left: px(x - 51), top: px(y - 78), width: px(102), height: px(80), zIndex: Math.round(y) }}
            >
              {image(sprite, charLeft, 0, 64, 64, flip)}
              {image(sceneArt.desk(member.seat), 0, 32, 102, 48, flip)}
            </button>
          )
        })}

        {/* Camada de UI separada acima do mundo: placas nunca ficam encobertas sem inverter o Y-sort. */}
        <div className="cz-plates-layer" aria-hidden="true">
          {pageSeats.map(({ member, name, state }) => {
            const meta = stateMeta[state]
            const selected = member.agentId === selectedAgentId
            const pos = member.maestro ? { x: maestroWalk.x, y: maestroWalk.y } : seatPosition(member.seat)
            return (
              <span
                key={`plate-${member.agentId}`}
                className={`cz-plate ui-state--${meta.tone}${selected ? ' is-selected' : ''}`}
                style={{ left: px(pos.x), top: px(pos.y + 2), maxWidth: px(124) }}
              >
                <StateIconGlyph icon={meta.icon} />
                <span>
                  <strong>{name}</strong>
                  {!compactPlates && <small>{meta.label}</small>}
                </span>
              </span>
            )
          })}
        </div>

        {showIdleCta && idleMaestro && (
          <button
            type="button"
            className="cz-maestro-cta"
            aria-label={`${OFFICE_IDLE_CTA_TEXT} — iniciar conversa com o Maestro`}
            onClick={() => (onStartConversation ?? onSelect)(idleMaestro.member.agentId)}
            style={{ left: px(maestroWalk.x + 36), top: px(maestroWalk.y - 76) }}
          >
            <span className="cz-maestro-cta-title">{OFFICE_IDLE_CTA_TEXT}</span>
            <span className="cz-maestro-cta-sub">{OFFICE_IDLE_CTA_SUBTITLE}</span>
          </button>
        )}
      </div>
      {pages > 1 && (
        <div className="cz-pager">
          <button type="button" onClick={() => setPage((page + 1) % pages)}>
            Sala {page + 1} de {pages}
          </button>
        </div>
      )}
    </div>
  )
}
