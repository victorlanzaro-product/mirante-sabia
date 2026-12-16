import { useEffect, useRef, useState } from 'react'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { poseForState, sceneArt, spriteForPose, type CastMember } from './cast'
import { findMaestroSeat, isOfficeIdle, OFFICE_IDLE_CTA_SUBTITLE, OFFICE_IDLE_CTA_TEXT } from './office-idle-cta'
import './office-cta.css'

/** Cena em pixels nativos 528×296 (miolo com mesas em 390 de largura). O fundo estendido (888×620) continua piso, parede e céu sem mostrar faixa lisa. */
export const SCENE = {
  w: 528,
  h: 296,
  core: 390,
  pad: { x: 180, top: 64, bottom: 260 },
  bgW: 888,
  bgH: 620,
  columns: [121, 218, 316, 414],
  labelTops: [134, 204, 272]
} as const
export const SEATS_PER_PAGE = 12
/** Corte máximo de cenário (céu no topo) antes de descer um degrau de escala, preservando Maestro e placas. */
const MAX_SCENERY_CROP = 0.1
/** Escala mínima em que a etiqueta de duas linhas (nome + estado) cabe sem encobrir a fileira abaixo. */
export const TWO_LINE_MIN_SCALE = 2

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

/** Posição da mesa dentro da página: o Maestro (mesa 0) abre a primeira fileira. */
export function seatPosition(seat: number) {
  const slot = seat % SEATS_PER_PAGE
  return { page: Math.floor(seat / SEATS_PER_PAGE), x: SCENE.columns[slot % 4], y: SCENE.labelTops[Math.floor(slot / 4)] }
}

export function OfficeScene({ seats, selectedAgentId, compact, onSelect, onStartConversation }: OfficeSceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ scale: compact ? 2 : 3, top: 0 })
  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width <= 0 || height <= 0) return
      const scale = sceneScale(width, height, window.devicePixelRatio || 1)
      // Quando a escala corta até 10% do cenário vertical, corta o céu no topo e preserva as placas embaixo.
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
  const px = (value: number) => `${value * scale}px`
  const image = (src: string, x: number, y: number, w: number, h: number) => <img src={src} alt="" draggable={false} style={{ left: px(x), top: px(y), width: px(w), height: px(h) }} />
  const idleMaestro = !compact && isOfficeIdle(seats) ? findMaestroSeat(seats) : undefined
  const idleMaestroPos = idleMaestro ? seatPosition(idleMaestro.member.seat) : undefined
  const showIdleCta = Boolean(idleMaestro && idleMaestroPos && idleMaestroPos.page === page)
  // Fileira de cima por cima: a placa nunca fica encoberta pela cabeça de quem senta abaixo.
  return <div ref={host} className={'cz-scene' + (compactPlates ? ' is-compact' : '')}>
    <div className="cz-stage" role="group" aria-label="Escritório do squad" style={{ width: px(SCENE.w), height: px(SCENE.h), top: `${top}px`, fontSize: `${Math.max(12, (compactPlates ? 5.8 : 6.1) * scale)}px` }}>
      <img className="cz-bg" src={sceneArt.background} alt="" draggable={false} style={{ left: px(-SCENE.pad.x), top: px(-SCENE.pad.top), width: px(SCENE.bgW), height: px(SCENE.bgH) }} />
      {seats.filter((seat) => seatPosition(seat.member.seat).page === page).map(({ member, name, state, reason }) => {
        const { x, y } = seatPosition(member.seat)
        const meta = stateMeta[state]
        const pose = poseForState[state]
        const sprite = spriteForPose(member.animal, pose) || member.sprite
        const selected = member.agentId === selectedAgentId
        return <button key={member.agentId} type="button" className={`cz-seat ui-state--${meta.tone}${selected ? ' is-selected' : ''}`} data-pose={pose} aria-current={selected ? 'true' : undefined}
          aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`} title={reason} onClick={() => onSelect(member.agentId)}
          style={{ left: px(x - 48), top: px(y - 84), width: px(96), height: px(106), zIndex: SCENE.h - y }}>
          {!member.maestro && image(sceneArt.chair, 0, 39, 26, 50)}
          {member.maestro ? <>{image(sceneArt.desk(0), 12, 38, 84, 56)}{image(sprite, -4, 1, 62, 86)}</>
            : <>{image(sprite, 5, 30, 50, 48)}{image(sceneArt.desk(member.seat), 12, 38, 84, 56)}</>}
          <span className="cz-plate" style={{ top: px(84) }}>
            <StateIconGlyph icon={meta.icon} /><span><strong>{name}</strong>{!compactPlates && <small>{meta.label}</small>}</span>
          </span>
        </button>
      })}
      {showIdleCta && idleMaestro && idleMaestroPos && (
        <button
          type="button"
          className="cz-maestro-cta"
          aria-label={`${OFFICE_IDLE_CTA_TEXT} — iniciar conversa com o Maestro`}
          onClick={() => (onStartConversation ?? onSelect)(idleMaestro.member.agentId)}
          style={{ left: px(idleMaestroPos.x + 16), top: px(idleMaestroPos.y - 88) }}
        >
          <span className="cz-maestro-cta-title">{OFFICE_IDLE_CTA_TEXT}</span>
          <span className="cz-maestro-cta-sub">{OFFICE_IDLE_CTA_SUBTITLE}</span>
        </button>
      )}
    </div>
    {pages > 1 && <div className="cz-pager"><button type="button" onClick={() => setPage((page + 1) % pages)}>Sala {page + 1} de {pages}</button></div>}
  </div>
}
