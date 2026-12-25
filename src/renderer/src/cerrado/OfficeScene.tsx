import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motionProps } from '../agent-motion'
import { STAGE_NAMES, stageInSentence } from '../stage-names'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import { poseForState, sceneArt, spriteForPose, type AgentPose, type CastMember } from './cast'
import { waitsForYou } from '../agent-groups-model'
import { cardPlacement, forwardDesk, quietText, type CardPlacement, visibleBubble, type DeskCue, type DeskFatigue } from './office-desk'
import { findMiranteSeat, isOfficeIdle } from './office-idle-cta'
import { FlorestaFundo, usePosicoesDaFloresta } from './FlorestaFundo'
import { estiloDaCaixa, LUGARES_POR_CLAREIRA, PALCO_MINIMO, posicoesDaFloresta, rolagemPara } from './floresta-posicoes'
import { MesaDaFloresta, NotebookDaFloresta } from './MesaDaFloresta'
import { useTexts } from '../idiomas/useTexts'
import './office-cta.css'
import './office-floor.css'
import { DEFAULT_OFFICE_CITY, OFFICE_CITIES, isOfficeCityId, type OfficeCityId } from './office-cities'

export interface SceneSeat {
  member: CastMember
  name: string
  state: UiState
  reason?: string
  /** Frase do balão: instrução, motivo da falha ou "Sem sinal". */
  line?: string
  /** Nome curto do arquivo ou comando no monitor. Sem isto, a tela fica quieta. */
  screen?: string
  /** Lugar do anfitrião enquanto a consulta ou a revisão dura. O próprio lugar fica vazio. */
  visitHostId?: string
  visitKind?: 'consultation' | 'review'
  /** `waiting` fica parado ao lado; `joined` entra na mesa. */
  visitPhase?: 'waiting' | 'joined'
  /** Cansaço antes do corte de sem sinal. Ausente = digitação firme. */
  fatigue?: DeskFatigue
  /** Quando o último sinal chegou, para avisar no leitor de tela quem espera há mais tempo. */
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
  /** Preferência de cidade salva. */
  city?: OfficeCityId
  /** Quando presente, o painel do topo mostra o seletor de cidade. */
  onChangeCity?: (city: OfficeCityId) => void
  /** Quando presente, cada lugar livre vira "+ Criar agente" e o agente fica nele. */
  onCreateAgentAtSeat?: (seat: number) => void
  /** Cartão do agente escolhido. Flutua no espaço livre perto dele ou vira painel lateral, nunca sobre outro agente. */
  card?: (close: () => void) => ReactNode
}

/** Quanto tempo o sabiá fica na mesa do agente quando o movimento está reduzido. */
export const MIRANTE_PERCH_SWAP_MS = 3200

interface MiranteFlight { key: string; dx: number; dy: number; reduced: boolean }

const reducesMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reducedMotion === 'true'

/** O arco em CSS não entra na conta: o voo sempre parte do poleiro, mesmo no meio do caminho. */
export function flightOffset(
  bird: { left: number; top: number; width: number; height: number },
  desk: { left: number; top: number }
): { dx: number; dy: number } {
  return {
    dx: Math.round(desk.left + 8 - (bird.left + bird.width / 2)),
    dy: Math.round(desk.top + 104 - (bird.top + bird.height))
  }
}

/**
 * Deslocamento do sabiá do poleiro até o chão à esquerda da mesa: ao lado do agente, sem cobrir
 * a cabeça nem o balão dele. `null` quando a mesa não está na parte visível da planta.
 * O retângulo do pássaro é o do layout (offset), não o da transformação do arco.
 */
function measureFlight(root: HTMLElement | null, bird: HTMLElement | null, agentId: string): { dx: number; dy: number } | null {
  const stage = bird?.parentElement
  if (!root || !bird || !(stage instanceof HTMLElement)) return null
  const station = root.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(agentId)}"] .cz-workstation`)
  if (!station) return null
  const stageBox = stage.getBoundingClientRect()
  const desk = station.getBoundingClientRect()
  const view = root.querySelector('.cz-office-floor')?.getBoundingClientRect()
  if (view && (desk.left < view.left || desk.right > view.right || desk.top < view.top || desk.bottom > view.bottom)) return null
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

/** Lugar 0 é o do Mirante, que aparece em todas as clareiras; os outros vão de oito em oito. */
export function seatPosition(seat: number): { page: number; slot: number } {
  const place = Math.max(0, seat - 1)
  return { page: Math.floor(place / LUGARES_POR_CLAREIRA), slot: place % LUGARES_POR_CLAREIRA }
}

type OfficeFilter = 'all' | 'working' | 'attention'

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
  const t = useTexts().office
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
  const [chosenPage, setPage] = useState(() => seatPosition(selectedSeat).page)
  const page = Math.min(chosenPage, pages - 1)
  // O Mirante está em todas as clareiras: escolher ele não troca a que está na tela.
  useEffect(() => { if (selectedSeat > 0) setPage(seatPosition(selectedSeat).page) }, [selectedSeat])

  // Cartão do agente: mede sem pintar (measure), decide pelo espaço livre e só mede de novo quando
  // muda o agente, a clareira ou o tamanho da janela. Assim o painel, que estreita a planta, não oscila.
  const floorRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const places = usePosicoesDaFloresta(floorRef)
  const [cardSpot, setCardSpot] = useState<CardSpot>({ side: 'measure' })
  const [viewport, setViewport] = useState(0)
  /** O que a pessoa pediu para o cartão deste agente. Sem pedido, ele só aparece se couber sem esconder a planta. */
  const [desk, setDesk] = useState<{ id: string; open: boolean }>()
  const deskOpen = desk && desk.id === selectedAgentId ? desk.open : undefined
  const hasCard = card != null
  const panelOpen = hasCard && cardSpot.side === 'panel'
  useEffect(() => {
    if (!hasCard) return
    const resize = () => setViewport((value) => value + 1)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [hasCard])
  useLayoutEffect(() => { setCardSpot({ side: 'measure' }) }, [selectedAgentId, page, hasCard, viewport, deskOpen])
  useLayoutEffect(() => {
    if (cardSpot.side !== 'measure' || !hasCard) return
    const taken = seats.filter((seat) => seat.member.mirante || seatPosition(seat.member.seat).page === page)
    setCardSpot(measureCardSpot(floorRef.current, cardRef.current, taken.map((seat) => seat.member), selectedAgentId, deskOpen))
  }, [cardSpot, hasCard, seats, page, selectedAgentId, deskOpen])

  // Com o painel aberto e pouca largura, a planta rola até o agente escolhido e volta quando ele fecha.
  const scrollBefore = useRef<{ left: number; top: number } | undefined>(undefined)
  useEffect(() => {
    const floor = floorRef.current
    if (!floor || (hasCard && cardSpot.side === 'measure')) return
    const behavior = reducesMotion() ? 'auto' : 'smooth'
    if (!panelOpen) {
      if (scrollBefore.current) floor.scrollTo({ ...scrollBefore.current, behavior })
      scrollBefore.current = undefined
      return
    }
    scrollBefore.current ??= { left: floor.scrollLeft, top: floor.scrollTop }
    const box = selectedSeat > 0 ? places.clareiras[seatPosition(selectedSeat).slot] : places.mirante
    floor.scrollTo({ ...rolagemPara(box, { left: floor.scrollLeft, top: floor.scrollTop, w: floor.clientWidth, h: floor.clientHeight }, places), behavior })
  }, [panelOpen, hasCard, cardSpot.side, selectedSeat, places])

  const pickSeat = (agentId: string) => { setDesk({ id: agentId, open: true }); onSelect(agentId) }
  const closeCard = () => {
    if (!selectedAgentId) return
    setDesk({ id: selectedAgentId, open: false })
    floorRef.current?.querySelector<HTMLElement>('.cz-pod.is-selected, .cz-mirante-pod.is-selected')?.focus({ preventScroll: true })
  }
  // Esc fecha primeiro o cartão que a pessoa abriu, onde quer que o foco esteja; só depois sai do Escritório.
  useEffect(() => {
    if (!hasCard || cardSpot.side === 'hidden') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return
      if (!deskOpen && !(event.target instanceof Element && event.target.closest('.cz-desk-card'))) return
      event.stopPropagation()
      closeCard()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // O painel que abre no meio do voo muda a planta de lugar: o destino acompanha a mesa.
  const flightTo = flight ? delegation?.agentId : undefined
  useEffect(() => {
    if (!flightTo) return
    const offset = measureFlight(rootRef.current, birdRef.current, flightTo)
    if (offset) setFlight((current) => (current && (current.dx !== offset.dx || current.dy !== offset.dy) ? { ...current, ...offset } : current))
  }, [flightTo, places, panelOpen])

  const pageSeats = useMemo(
    () => seats.filter((seat) => seatPosition(seat.member.seat).page === page),
    [seats, page]
  )

  const miranteSeat = findMiranteSeat(seats)
  const agentCount = seats.filter((seat) => !seat.member.mirante).length
  /** Sempre oito lugares, na ordem do número: vaga no meio aparece livre no lugar certo. */
  const cells = useMemo(() => {
    const bySlot = new Map(pageSeats.filter((seat) => !seat.member.mirante).map((seat) => [seatPosition(seat.member.seat).slot, seat]))
    return Array.from({ length: LUGARES_POR_CLAREIRA }, (_, slot) => ({ slot, castSeat: page * LUGARES_POR_CLAREIRA + slot + 1, seat: bySlot.get(slot) }))
  }, [pageSeats, page])
  const freePlaces = cells.filter((cell) => !cell.seat).length

  const workingCount = seats.filter((seat) => seat.state === 'running' || seat.state === 'reviewing').length
  const attentionCount = seats.filter((seat) => waitsForYou(seat.state)).length

  const roomSummaries = useMemo(() => (
    Array.from({ length: pages }, (_, roomIndex) => {
      const members = seats.filter((seat) => !seat.member.mirante && seatPosition(seat.member.seat).page === roomIndex)
      return {
        index: roomIndex,
        total: members.length,
        working: members.filter((seat) => seat.state === 'running' || seat.state === 'reviewing').length,
        attention: members.filter((seat) => waitsForYou(seat.state)).length
      }
    })
  ), [seats, pages])

  const officeIdle = isOfficeIdle(seats)
  const idleMirante = officeIdle ? findMiranteSeat(seats) : undefined

  const matchesFilter = (state: UiState): boolean => {
    if (filter === 'working') return state === 'running' || state === 'reviewing'
    if (filter === 'attention') return waitsForYou(state)
    return true
  }

  return (
    <div
      ref={rootRef}
      className="cz-office-canvas"
      role="group"
      aria-label="Escritório do time"
      style={{ fontSize: '12px' }}
    >
      <div className="cz-office-hud">
        <p className="cz-office-hud-stats">
          {agentCount === 0
            ? <span className="cz-office-stat"><strong>0</strong> {t.agentsEmpty}</span>
            : <span className="cz-office-stat"><strong>{seats.length}</strong> {t.agents}</span>}
          <span className="cz-office-stat"><strong>{workingCount}</strong> {t.active}</span>
          <span className={'cz-office-stat' + (attentionCount > 0 ? ' is-attention' : '')}>
            <strong>{attentionCount}</strong> {stageInSentence('needsYou')}
          </span>
          {freePlaces > 0 && <span className="cz-office-stat"><strong>+{freePlaces}</strong> {t.freePlaces(freePlaces)}</span>}
        </p>

        <div className="cz-office-filters" role="group" aria-label={t.filterLabel}>
          <button type="button" className={'cz-office-filter' + (filter === 'all' ? ' is-active' : '')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t.all}</button>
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

      <div className={'cz-office-stage cz-floresta' + (panelOpen ? ' has-desk-panel' : '')}>
      <div className="cz-office-floor" ref={floorRef}>
        <FlorestaFundo largura={places.largura} altura={places.altura} />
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
            <div className={'cz-mirante-zone' + (flight ? ' is-delegating' : '')} style={estiloDaCaixa(places.mirante)}>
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
                style={flight ? { zIndex: 900 } : undefined}
                onClick={() => pickSeat(member.agentId)}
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

              {idleMirante && (
                <button
                  type="button"
                  className="cz-mirante-cta"
                  aria-label={`${t.idleTitle}. ${t.idleSubtitle}`}
                  onClick={() => (onStartConversation ?? onSelect)(idleMirante.member.agentId)}
                >
                  <span className="cz-mirante-cta-title">{t.idleTitle}</span>
                  <span className="cz-mirante-cta-sub">{t.idleSubtitle}</span>
                </button>
              )}
            </div>
          )
        })()}

        <div className="cz-office-wings">
          {cells.map(({ slot, castSeat, seat }) => {
            const place = estiloDaCaixa(places.clareiras[slot])
            if (!seat) {
              const free = <>
                <div className="cz-workstation"><MesaDaFloresta /></div>
                <small>{onCreateAgentAtSeat ? <><span className="cz-pod-empty-idle">{t.freePlace}</span><span className="cz-pod-empty-create" aria-hidden="true">{t.create}</span></> : t.freePlace}</small>
              </>
              // A cena numera a partir de 1 (0 é o Mirante); o pedido de criação numera a partir de 0.
              return onCreateAgentAtSeat
                ? <button key={`free-${castSeat}`} type="button" className="cz-pod-empty is-creatable" style={place} aria-label={t.createHere} onClick={() => onCreateAgentAtSeat(castSeat - 1)}>{free}</button>
                : <div key={`free-${castSeat}`} className="cz-pod-empty" style={place} aria-hidden="true">{free}</div>
            }
            const { member, name, state, reason, line, screen, visitHostId, fatigue } = seat
            const meta = stateMeta[state]
            const pose = poseForState[state]
            const sprite = spriteForPose(member.animal, pose) || member.sprite
            const selected = member.agentId === selectedAgentId
            const silent = state === 'no_signal'
            const away = Boolean(visitHostId)
            const hostOnThisPage = away && pageSeats.some((item) => item.member.agentId === visitHostId)
            const bubble = visibleBubble(line, away, hostOnThisPage)
            const visitors = visitorsOf(seats, member.agentId)
            const borrowed = !away && !silent && !screen ? visitors.find((visitor) => visitor.screen) : undefined
            const monitor = away || silent ? undefined : screen ?? borrowed?.screen
            const forward = member.agentId === forwardId
            const quiet = quietText(fatigue)

            return (
              <button
                key={member.agentId}
                type="button"
                data-agent-id={member.agentId}
                className={`cz-pod ui-state--${meta.tone}${selected ? ' is-selected' : ''}${away ? ' is-away' : ''}${matchesFilter(state) ? '' : ' is-dimmed'}`}
                data-pose={pose}
                data-signal={silent ? 'off' : undefined}
                data-fatigue={fatigue}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${seatLabel(seat, seats)}${quiet ? `, ${quiet}` : ''}${forward ? `, ${t.waitingLongest}` : ''}`}
                title={reason || line}
                style={place}
                onClick={() => pickSeat(member.agentId)}
              >
                {bubble && <span className="cz-pod-bubble" aria-hidden="true">{bubble}</span>}
                <div className="cz-workstation">
                  <MesaDaFloresta />
                  {!away && <img className="cz-workstation-actor" src={sprite} alt="" draggable={false} {...motionProps(member.agentId, state)} />}
                  <NotebookDaFloresta aceso={Boolean(monitor)} fatigue={fatigue} />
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
        {hasCard && cardSpot.side !== 'panel' && cardSpot.side !== 'hidden' && (
          <div ref={cardRef} className="cz-desk-card" data-placement={cardSpot.side} style={cardSpot.side === 'measure' ? undefined : { left: cardSpot.x, top: cardSpot.y }}>{card(closeCard)}</div>
        )}
      </div>
      {panelOpen && <div className="cz-desk-card is-panel" data-placement="panel">{card(closeCard)}</div>}

      {pages > 1 && (
        <nav className="cz-pager" aria-label={t.clearings}>
          {roomSummaries.map((room) => (
            <button
              key={room.index}
              type="button"
              className={'cz-room-pill' + (room.index === page ? ' is-active' : '')}
              aria-current={room.index === page ? 'page' : undefined}
              onClick={() => setPage(room.index)}
            >
              <span>{t.clearing(room.index + 1)}</span>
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

type CardSpot = CardPlacement | { side: 'measure' } | { side: 'hidden' }

/**
 * Onde cabe o cartão. Usa as posições da planta sem painel, então o resultado não depende de ele já estar aberto.
 * O painel só abre sozinho quando a planta inteira continua cabendo ao lado; senão, espera a pessoa escolher o agente.
 */
export function measureCardSpot(
  floor: Pick<HTMLElement, 'clientWidth' | 'clientHeight'> | null,
  cardBox: Pick<HTMLElement, 'offsetWidth' | 'offsetHeight'> | null,
  taken: ReadonlyArray<Pick<CastMember, 'agentId' | 'seat' | 'mirante'>>,
  selectedAgentId: string | undefined,
  open: boolean | undefined
): CardPlacement | { side: 'hidden' } {
  if (open === false || !floor || !cardBox) return { side: 'hidden' }
  const places = posicoesDaFloresta(floor.clientWidth, floor.clientHeight)
  const boxes = taken.map((member) => {
    const { x, y, w, h } = member.mirante ? places.mirante : places.clareiras[seatPosition(member.seat).slot]
    return { agentId: member.agentId, bounds: { x, y, width: w, height: h } }
  })
  const selected = boxes.find((box) => box.agentId === selectedAgentId)
  if (!selected) return { side: 'hidden' }
  const placement = cardPlacement({
    desk: selected.bounds,
    otherDesks: boxes.filter((box) => box !== selected).map((box) => box.bounds),
    card: { width: cardBox.offsetWidth, height: cardBox.offsetHeight },
    room: { width: floor.clientWidth, height: floor.clientHeight }
  })
  const panelWidth = Math.min(380, floor.clientWidth * 0.4) + 24
  return placement.side === 'panel' && !open && floor.clientWidth - panelWidth < PALCO_MINIMO.w ? { side: 'hidden' } : placement
}
