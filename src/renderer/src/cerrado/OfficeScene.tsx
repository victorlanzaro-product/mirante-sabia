import { useEffect, useRef, useState } from 'react'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { sceneArt, type CastMember } from './cast'

/** Cena em pixels nativos 528×296. O miolo com as mesas (390 de largura) sempre cabe; as laterais são cenário. */
export const SCENE = { w: 528, h: 296, core: 390, columns: [121, 218, 316, 414], labelTops: [134, 204, 272] } as const
export const SEATS_PER_PAGE = 12

export interface SceneSeat { member: CastMember; name: string; state: UiState; reason?: string }
export interface OfficeSceneProps { seats: SceneSeat[]; selectedAgentId?: string; compact?: boolean; onSelect: (agentId: string) => void }

/** Escala que mostra o miolo inteiro. Perto de um múltiplo do pixel físico, encaixa nele para não borrar a grade. */
export function sceneScale(width: number, height: number, ratio = 1): number {
  const exact = Math.min(width / SCENE.core, height / SCENE.h)
  const snapped = Math.floor(exact * ratio) / ratio
  return snapped > 0 && snapped / exact > 0.96 ? snapped : exact
}

/** Posição da mesa dentro da página: o Maestro (mesa 0) abre a primeira fileira. */
export function seatPosition(seat: number) {
  const slot = seat % SEATS_PER_PAGE
  return { page: Math.floor(seat / SEATS_PER_PAGE), x: SCENE.columns[slot % 4], y: SCENE.labelTops[Math.floor(slot / 4)] }
}

export function OfficeScene({ seats, selectedAgentId, compact, onSelect }: OfficeSceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(compact ? 2 : 3)
  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setScale(sceneScale(entry.contentRect.width, entry.contentRect.height, window.devicePixelRatio || 1)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const pages = Math.max(1, ...seats.map((seat) => seatPosition(seat.member.seat).page + 1))
  const selectedSeat = seats.find((seat) => seat.member.agentId === selectedAgentId)?.member.seat ?? 0
  const [page, setPage] = useState(0)
  useEffect(() => setPage(seatPosition(selectedSeat).page), [selectedSeat])
  const px = (value: number) => `${value * scale}px`
  const image = (src: string, x: number, y: number, w: number, h: number) => <img src={src} alt="" draggable={false} style={{ left: px(x), top: px(y), width: px(w), height: px(h) }} />
  // Fileira de cima por cima: a placa nunca fica encoberta pela cabeça de quem senta abaixo.
  return <div ref={host} className={'cz-scene' + (compact ? ' is-compact' : '')}>
    <div className="cz-stage" role="group" aria-label="Escritório do squad" style={{ width: px(SCENE.w), height: px(SCENE.h), backgroundImage: `url(${sceneArt.background})`, fontSize: `${Math.max(12, (compact ? 5.8 : 6.1) * scale)}px` }}>
      {seats.filter((seat) => seatPosition(seat.member.seat).page === page).map(({ member, name, state, reason }) => {
        const { x, y } = seatPosition(member.seat)
        const meta = stateMeta[state]
        const selected = member.agentId === selectedAgentId
        return <button key={member.agentId} type="button" className={`cz-seat ui-state--${meta.tone}${selected ? ' is-selected' : ''}`} aria-current={selected ? 'true' : undefined}
          aria-label={`${name}, ${meta.label}${reason ? `, ${reason}` : ''}`} title={reason} onClick={() => onSelect(member.agentId)}
          style={{ left: px(x - 48), top: px(y - 84), width: px(96), height: px(106), zIndex: SCENE.h - y }}>
          {!member.maestro && image(sceneArt.chair, 0, 39, 26, 50)}
          {member.maestro ? <>{image(sceneArt.desk(0), 12, 38, 84, 56)}{image(member.sprite, -4, 1, 62, 86)}</>
            : <>{image(member.sprite, 5, 30, 50, 48)}{image(sceneArt.desk(member.seat), 12, 38, 84, 56)}</>}
          <span className="cz-plate" style={{ top: px(84) }}>
            <StateIconGlyph icon={meta.icon} /><span><strong>{name}</strong>{!compact && <small>{meta.label}</small>}</span>
          </span>
        </button>
      })}
    </div>
    {pages > 1 && <div className="cz-pager"><button type="button" onClick={() => setPage((page + 1) % pages)}>Sala {page + 1} de {pages}</button></div>}
  </div>
}
