import { adeStates, taskStatusText, type AdeAgentRow, type AdeState, type BoardColumnId } from './ade-model'
import { palette, paletteCssVariables } from './palette'
import type { Task } from '../../shared/domain'

export const SCENE_WIDTH = 1280
export const SCENE_HEIGHT = 720
export const SLOTS_PER_PAGE = 4

export interface SceneRect { x: number; y: number; width: number; height: number }

/** Cartão de rótulo de cada lugar da cena (composição aprovada em 1280×720). */
export function eixoLabelRect(slot: number): SceneRect { return { x: 66 + slot * 294, y: 482, width: 266, height: 76 } }
/** Área clicável do lobo e da mesa, acima do rótulo. */
export function eixoHitRect(slot: number): SceneRect { return { x: 60 + slot * 294, y: 288, width: 278, height: 274 } }

export function rectsOverlap(a: SceneRect, b: SceneRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** Corta o texto para caber no cartão: nunca vaza para o rótulo vizinho. */
export function fitLabel(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : text.slice(0, maxChars - 1).trimEnd() + '…'
}
export const NAME_MAX_CHARS = 18
/** Título da nota do quadro: 15px negrito em 134px, com 10px de margem de cada lado. */
export const BOARD_TITLE_MAX_CHARS = 12

export function pageCount(total: number): number { return Math.max(1, Math.ceil(total / SLOTS_PER_PAGE)) }
export function pageOf(rows: AdeAgentRow[], agentId?: string): number {
  const index = rows.findIndex((row) => row.id === agentId)
  return index < 0 ? 0 : Math.floor(index / SLOTS_PER_PAGE)
}

// Lobo-guará próprio do Mirante: orelhas grandes, crina escura, pernas longas pretas.
const WOLF = [
  '..KK......KK..',
  '..KOK....KOK..',
  '..OOOOOOOOOO..',
  '.OOKOOOOOOKOO.',
  '.OOOWWWWWWOOO.',
  '..OOWWKKWWOO..',
  '...KKKKKKKK...',
  '..OOOOOOOOOOW.',
  '.OOOOWWWWOOOOW',
  '.OOOOWWWWOOOO.',
  '..OOOOOOOOOO..',
  '..KK......KK..',
  '..KK......KK..',
  '..KK......KK..',
  '..KK......KK..',
  '.KKK.....KKK..'
]
const WOLF_COLORS: Record<string, string> = { K: '#1d1f2b', O: '#e2793a', W: '#f6e3c4' }
const SCARF: Record<AdeState, string> = { working: '#2b9c86', needs_you: '#e8a33c', blocked: '#c8577a', idle: '#7f74c9', unknown: '#7f74c9' }
const MOTION: Record<AdeState, string> = { working: 'eixo-type', needs_you: 'eixo-wave', blocked: 'eixo-halt', idle: 'eixo-steam', unknown: 'eixo-steam' }
const GLYPH: Record<AdeState, string> = { working: '', needs_you: '?', blocked: '×', idle: 'z', unknown: '–' }

function Wolf({ x, y, state }: { x: number; y: number; state: AdeState }) {
  const px = 9
  // O gesto (CSS) fica num <g> interno: transform de CSS substituiria o translate do atributo.
  return <g transform={`translate(${x} ${y})`}><g className={MOTION[state]} data-state={state}>
    {WOLF.flatMap((row, r) => [...row].map((cell, c) => cell === '.' ? null : <rect key={`${r}-${c}`} x={c * px} y={r * px} width={px} height={px} fill={WOLF_COLORS[cell]} />))}
    <rect x={3 * px} y={7 * px} width={8 * px} height={px} fill={SCARF[state]} />
  </g></g>
}

function Desk({ x, state }: { x: number; state: AdeState }) {
  const color = palette[adeStates[state].token]
  return <g transform={`translate(${x} 294)`}>
    <rect x="0" y="0" width="104" height="72" fill="#8e9bb5" />
    <rect x="6" y="6" width="92" height="60" fill="#111827" />
    {state === 'working'
      ? [0, 1, 2, 3].map((line) => <rect key={line} x="16" y={16 + line * 11} width={[54, 46, 62, 30][line]} height="5" fill={line % 2 ? color : '#c1d0e6'} />)
      : <text x="52" y="50" textAnchor="middle" fontSize="38" fontWeight="700" fill={color}>{GLYPH[state]}</text>}
    <rect x="44" y="72" width="16" height="14" fill="#8e9bb5" />
    <rect x="-6" y="86" width="116" height="8" fill="#b9805a" />
    <rect x="4" y="94" width="8" height="72" fill="#9b6a4c" /><rect x="92" y="94" width="8" height="72" fill="#9b6a4c" />
  </g>
}

function Brasilia() {
  const sky = ['#374580', '#53599b', '#8771ad', '#c37b98', '#f59479', '#ffbd79']
  return <g aria-hidden="true">
    {sky.map((color, index) => <rect key={color} x="652" y={106 + index * 29} width="572" height="29" fill={color} />)}
    <circle cx="1134" cy="174" r="34" fill="#ffeaab" />
    <rect x="1059" y="106" width="8" height="172" fill="#26374c" />
    {/* Congresso: duas torres, a cúpula e a cuia. */}
    <rect x="828" y="136" width="22" height="110" fill="#f6cfa8" /><rect x="864" y="136" width="22" height="110" fill="#f6cfa8" />
    <rect x="850" y="150" width="14" height="8" fill="#f6cfa8" />
    <path d="M696 206 h104 l-14 14 h-76 z" fill="#ffe0b0" />
    <path d="M912 236 q52 -40 104 0 z" fill="#ffe0b0" />
    <rect x="684" y="242" width="348" height="10" fill="#ffe0b0" />
    {Array.from({ length: 22 }, (_, index) => <rect key={index} x={652 + index * 26} y={258 - (index % 3) * 6} width="22" height={20 + (index % 3) * 6} fill="#384562" />)}
  </g>
}

export interface EixoSceneProps {
  projectName: string
  rows: AdeAgentRow[]
  board: Array<{ id: BoardColumnId; title: string; tasks: Task[] }>
  agentNames: Record<string, string>
  selectedAgentId?: string
  page: number
  paused: boolean
  demo: boolean
  onOpenSession: (agentId: string) => void
  onPage: (page: number) => void
  onTogglePause: () => void
  onBack: () => void
}

export function EixoScene(props: EixoSceneProps) {
  const pages = pageCount(props.rows.length)
  const page = Math.min(Math.max(props.page, 0), pages - 1)
  const visible = props.rows.slice(page * SLOTS_PER_PAGE, page * SLOTS_PER_PAGE + SLOTS_PER_PAGE)
  const selected = props.rows.find((row) => row.id === props.selectedAgentId)
  const boardSummary = props.board.map((column) => `${column.title}: ${column.tasks.length ? column.tasks.map((task) => task.title).join(', ') : 'vazio'}`).join('. ')
  return <section className={'eixo' + (props.paused ? ' is-still' : '')} aria-label="Escritório Lobinhos do Eixo" style={paletteCssVariables}>
    <div className="eixo-toolbar">
      <button type="button" onClick={props.onBack}>← Voltar à ADE</button>
      {pages > 1 && page > 0 && <button type="button" onClick={() => props.onPage(page - 1)}>Agentes anteriores</button>}
      {pages > 1 && page < pages - 1 && <button type="button" onClick={() => props.onPage(page + 1)}>Próximos agentes</button>}
      {pages > 1 && <span>Página {page + 1} de {pages}</span>}
      <button type="button" className="eixo-motion" aria-pressed={props.paused} onClick={props.onTogglePause}>{props.paused ? 'Retomar gestos' : 'Pausar gestos'}</button>
    </div>
    <div className="eixo-stage">
      <svg viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`} role="img" aria-label={`Brasília ao pôr do sol, vista do escritório de ${props.projectName}. Quadro de tarefas. ${boardSummary}.${props.demo ? ' Dados fictícios.' : ''}`}>
        <rect width={SCENE_WIDTH} height={SCENE_HEIGHT} fill={palette.bg} />
        <text x="44" y="50" fill={palette.text} fontSize="26" fontWeight="700">{fitLabel(props.projectName, 34)}</text>
        {props.demo && <text x="775" y="48" fill={palette.demo} fontSize="14" fontWeight="700">DEMO · DADOS FICTÍCIOS</text>}
        <rect x="32" y="86" width="1216" height="490" fill="#26374c" />
        <rect x="48" y="100" width="595" height="178" fill="#15203a" /><rect x="48" y="100" width="595" height="4" fill="#c58a60" />
        {props.board.map((column, index) => {
          const first = column.tasks[0]
          const x = 62 + index * 144
          return <g key={column.id}>
            <text x={x} y="135" fill={palette.text} fontSize="17" fontWeight="700">{column.title}</text>
            <rect x={x} y="149" width="134" height="106" fill={['#ffd38a', '#86e5cc', '#f3abc8', '#c9c3ff'][index]} />
            {first ? <>
              <text x={x + 10} y="176" fill="#111827" fontSize="15" fontWeight="700">{fitLabel(first.title, BOARD_TITLE_MAX_CHARS)}</text>
              <text x={x + 10} y="244" fill="#111827" fontSize="13">{fitLabel(props.agentNames[first.assigneeId] ?? taskStatusText[first.status], 13)}</text>
              {column.tasks.length > 1 && <text x={x + 124} y="244" textAnchor="end" fill="#111827" fontSize="13">+{column.tasks.length - 1}</text>}
            </> : <text x={x + 10} y="176" fill="#111827" fontSize="14">vazio</text>}
          </g>
        })}
        <Brasilia />
        <rect x="48" y="278" width="1184" height="8" fill="#8e9bb5" />
        {[0, 1, 2, 3, 4].map((line) => <rect key={line} x="32" y={394 + line * 34} width="1216" height="2" fill="#3a4a63" />)}
        {visible.map((row, slot) => {
          const label = eixoLabelRect(slot)
          const meta = adeStates[row.state]
          const isSelected = row.id === props.selectedAgentId
          return <g key={row.id}>
            <Wolf x={70 + slot * 294} y={322} state={row.state} />
            <Desk x={220 + slot * 294} state={row.state} />
            <rect x={label.x} y={label.y} width={label.width} height={label.height} rx="4" fill="#111827" stroke={isSelected ? palette.text : 'none'} strokeWidth="3" />
            <text x={label.x + 16} y={label.y + 31} fill={palette.text} fontSize="20" fontWeight="700">{fitLabel(row.name, NAME_MAX_CHARS)}</text>
            <text x={label.x + 16} y={label.y + 58} fill={palette[meta.token]} fontSize="16" fontWeight="700">{meta.mark} {meta.label}</text>
          </g>
        })}
        <text x="44" y="624" fill={palette.text} fontSize="24" fontWeight="700">Lobinhos do Eixo</text>
        <text x="44" y="664" fill={palette.textMuted} fontSize="16">Selecione um agente para abrir a sessão. Ao voltar, a seleção permanece.</text>
      </svg>
      {visible.map((row, slot) => {
        const hit = eixoHitRect(slot)
        return <button key={row.id} type="button" className={'eixo-hit' + (row.id === props.selectedAgentId ? ' is-selected' : '')} aria-pressed={row.id === props.selectedAgentId}
          aria-label={`${row.name}, ${adeStates[row.state].label}. Abrir sessão`}
          style={{ left: `${hit.x / 12.8}%`, top: `${hit.y / 7.2}%`, width: `${hit.width / 12.8}%`, height: `${hit.height / 7.2}%` }}
          onClick={() => props.onOpenSession(row.id)} />
      })}
      {selected && <button type="button" className="eixo-open ade-primary" onClick={() => props.onOpenSession(selected.id)}>Abrir sessão de {fitLabel(selected.name, NAME_MAX_CHARS)} →</button>}
    </div>
  </section>
}
