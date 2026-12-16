import { useEffect, useMemo, useRef, useState } from 'react'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { poseForState, sceneArt, spriteForPose, type CastMember } from './cast'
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
            const mx = MAESTRO_HOME.x
            const my = MAESTRO_HOME.y
            return (
              <button
                key={member.agentId}
                type="button"
                className={`cz-seat is-maestro ui-state--${meta.tone}${selected ? ' is-selected' : ''}`}
                data-pose={pose}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`}
                title={reason}
                onClick={() => onSelect(member.agentId)}
                style={{ left: px(mx - 32), top: px(my - 76), width: px(64), height: px(80), zIndex: Math.round(my) }}
              >
                <span className="cz-shadow" style={{ left: px(15), top: px(71), width: px(34), height: px(9) }} aria-hidden="true" />
                {image(sprite, 0, 12, 64, 64)}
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
            const pos = member.maestro ? MAESTRO_HOME : seatPosition(member.seat)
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
            style={{ left: px(MAESTRO_HOME.x + 36), top: px(MAESTRO_HOME.y - 76) }}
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
