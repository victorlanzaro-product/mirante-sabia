import type { ReactNode } from 'react'
import type { OfficeCityId } from './office-cities'

/*
 * Vista da janela panorâmica do Escritório, uma por cidade.
 * Tudo é desenhado dentro do vidro (x 388–1052, y 26–196 no viewBox 1440×900 do fundo)
 * e recortado por ele; a moldura, as divisórias, a parede e o piso ficam em OfficeBackdrop.
 * Classes com animação (cz-clouds, cz-sun-glow, cz-petal, cz-waves, cz-glint, cz-bondinho,
 * cz-drizzle, cz-city-light, cz-farol-light) param com "reduzir movimento".
 */

const GLASS = { x: 388, y: 26, width: 664, height: 170 }
const GLASS_RIGHT = GLASS.x + GLASS.width
const GLASS_BOTTOM = GLASS.y + GLASS.height

type SkyStops = readonly [string, string, string, string]

function Sky({ id, stops }: { id: string; stops: SkyStops }) {
  return (
    <>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stops[0]} />
          <stop offset="45%" stopColor={stops[1]} />
          <stop offset="78%" stopColor={stops[2]} />
          <stop offset="100%" stopColor={stops[3]} />
        </linearGradient>
      </defs>
      <rect x={GLASS.x} y={GLASS.y} width={GLASS.width} height={GLASS.height} rx="6" fill={`url(#${id})`} />
    </>
  )
}

function Clouds({ positions }: { positions: ReadonlyArray<readonly [number, number]> }) {
  return (
    <g className="cz-clouds" opacity="0.28" fill="#ffe8c2">
      {positions.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y + 8} width="84" height="10" rx="5" />
          <rect x={x + 22} y={y} width="46" height="8" rx="4" />
        </g>
      ))}
    </g>
  )
}

function Sun({ cx, cy, r, opacity = 0.92 }: { cx: number; cy: number; r: number; opacity?: number }) {
  return (
    <>
      <circle className="cz-sun-glow" cx={cx} cy={cy} r={r * 1.45} fill="#ffe7a8" opacity="0.22" />
      <circle cx={cx} cy={cy} r={r} fill="#ffe7a8" opacity={opacity} />
    </>
  )
}

/** Mar com ondas deslizando e o reflexo do sol. */
function Sea({ top, sunX, color }: { top: number; sunX: number; color: string }) {
  const waves = (y: number) => {
    let d = `M${GLASS.x - 64} ${y}`
    for (let x = GLASS.x - 64; x < GLASS_RIGHT + 64; x += 32) d += ` q8 -3 16 0 t16 0`
    return d
  }
  return (
    <g>
      <rect x={GLASS.x} y={top} width={GLASS.width} height={GLASS_BOTTOM - top} fill={color} />
      <g className="cz-glint" fill="#ffd98a" opacity="0.7">
        <rect x={sunX - 28} y={top + 5} width="56" height="2" rx="1" />
        <rect x={sunX - 18} y={top + 11} width="36" height="2" rx="1" />
        <rect x={sunX - 10} y={top + 17} width="20" height="2" rx="1" />
      </g>
      <g className="cz-waves" fill="none" stroke="#ffe8c2" strokeWidth="1.2" opacity="0.32">
        <path d={waves(top + 9)} />
        <path d={waves(top + 20)} transform="translate(16 0)" />
      </g>
    </g>
  )
}

/** Coqueiro em silhueta, com o tronco curvo e as folhas abertas. */
function Coqueiro({ x, base, height, flip = false }: { x: number; base: number; height: number; flip?: boolean }) {
  const s = flip ? -1 : 1
  const topX = x + 20 * s
  const topY = base - height
  const frond = (dx: number, dy: number) => `M${topX} ${topY} Q${topX + dx * 0.5} ${topY + dy - 10} ${topX + dx} ${topY + dy} Q${topX + dx * 0.55} ${topY + dy * 0.4} ${topX} ${topY} Z`
  return (
    <g>
      <path d={`M${x} ${base} Q${x + 4 * s} ${base - height * 0.55} ${topX} ${topY}`} stroke="#2a1f30" strokeWidth="5" fill="none" strokeLinecap="round" />
      <g fill="#1f4a3c" opacity="0.95">
        <path d={frond(-38 * s, 6)} />
        <path d={frond(-30 * s, 22)} />
        <path d={frond(36 * s, 8)} />
        <path d={frond(28 * s, 24)} />
        <path d={frond(4 * s, -22)} />
      </g>
      <g fill="#5a3b2a">
        <circle cx={topX - 3} cy={topY + 5} r="3" />
        <circle cx={topX + 3} cy={topY + 6} r="3" />
      </g>
    </g>
  )
}

/** Gerador pseudoaleatório determinístico: a mesma vista em todo render. */
function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

function Brasilia() {
  return (
    <>
      <Sky id="cz-sky-brasilia" stops={['#2c2448', '#7a4265', '#d97b54', '#ffd181']} />
      <Clouds positions={[[470, 46], [750, 56]]} />
      <Sun cx={885} cy={154} r={36} />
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
    </>
  )
}

function RioDeJaneiro() {
  return (
    <>
      <Sky id="cz-sky-rio" stops={['#2a2550', '#6d4377', '#e0805a', '#ffcf8a']} />
      <Clouds positions={[[640, 44], [880, 40]]} />
      <Sun cx={742} cy={156} r={30} />
      {/* Corcovado com o Cristo Redentor */}
      <path d="M420 172 L470 122 Q500 84 522 68 L534 64 L546 72 Q574 104 614 134 L680 172 Z" fill="#3b2c4f" />
      <g fill="#f3e6ef" opacity="0.95">
        <circle cx="534" cy="41" r="2.8" />
        <rect x="531.5" y="44" width="5" height="21" rx="1" />
        <rect x="522" y="48" width="24" height="3.2" rx="1.2" />
      </g>
      {/* Morro da Urca e Pão de Açúcar, com o bondinho no cabo */}
      <path d="M842 172 Q866 130 898 126 Q928 130 946 172 Z" fill="#33264a" />
      <path d="M928 172 Q932 100 970 82 Q1006 88 1016 172 Z" fill="#3e2d55" />
      <line x1="900" y1="126" x2="968" y2="84" stroke="#f1dccb" strokeWidth="1" opacity="0.6" />
      <g className="cz-bondinho">
        <line x1="904" y1="123.5" x2="904" y2="128" stroke="#f1dccb" strokeWidth="1" />
        <rect x="900" y="128" width="8" height="6" rx="1.5" fill="#ffd181" />
      </g>
      <Sea top={168} sunX={742} color="#2f3c6a" />
      <Coqueiro x={416} base={196} height={92} />
      <Coqueiro x={1040} base={196} height={70} flip />
    </>
  )
}

function SaoPaulo() {
  const random = seeded(11)
  const back: Array<{ x: number; w: number; top: number }> = []
  for (let x = GLASS.x - 6; x < GLASS_RIGHT; ) {
    const w = 18 + Math.round(random() * 18)
    back.push({ x, w, top: 92 + Math.round(random() * 56) })
    x += w + 3
  }
  const front: Array<{ x: number; w: number; top: number }> = []
  for (let x = GLASS.x + 4; x < GLASS_RIGHT; ) {
    const w = 22 + Math.round(random() * 22)
    front.push({ x, w, top: 128 + Math.round(random() * 36) })
    x += w + 6
  }
  const lights: Array<{ x: number; y: number; delay: string }> = []
  for (const building of back) {
    for (let y = building.top + 6; y < 166; y += 9) {
      for (let x = building.x + 4; x < building.x + building.w - 4; x += 7) {
        if (random() < 0.22) lights.push({ x, y, delay: `${(random() * 6).toFixed(1)}s` })
      }
    }
  }
  const drizzle: Array<{ x: number; y: number }> = []
  for (let i = 0; i < 46; i++) drizzle.push({ x: GLASS.x + Math.round(random() * (GLASS.width + 40)), y: GLASS.y - 20 + Math.round(random() * GLASS.height) })
  return (
    <>
      <Sky id="cz-sky-sao-paulo" stops={['#26243f', '#5d4a6e', '#c98266', '#f2c08a']} />
      <Clouds positions={[[460, 40], [700, 50], [900, 36]]} />
      <Sun cx={910} cy={132} r={26} opacity={0.6} />
      {/* Prédios ao fundo com janelas acendendo */}
      <g fill="#3a2f52" opacity="0.8">
        {back.map((b) => <rect key={`b-${b.x}`} x={b.x} y={b.top} width={b.w} height={GLASS_BOTTOM - b.top} />)}
      </g>
      <g fill="#ffd98a">
        {lights.map((l) => <rect key={`l-${l.x}-${l.y}`} className="cz-city-light" x={l.x} y={l.y} width="3" height="3" style={{ animationDelay: l.delay }} />)}
      </g>
      {/* Edifício Altino Arantes (Banespa) */}
      <g fill="#2f2646">
        <rect x="548" y="80" width="30" height="96" />
        <rect x="554" y="66" width="18" height="16" />
        <rect x="558" y="56" width="10" height="12" />
        <rect x="562" y="36" width="2" height="22" />
      </g>
      {/* Ponte Estaiada: mastro em X e estais */}
      <g stroke="#e6e1ee" opacity="0.85" fill="none">
        <path d="M756 168 L784 62 M784 168 L756 62" strokeWidth="4" strokeLinecap="round" />
        {[684, 704, 724, 744, 796, 816, 836, 856].map((x) => <line key={x} x1="770" y1="84" x2={x} y2="166" strokeWidth="0.9" />)}
      </g>
      <rect x="660" y="165" width="224" height="5" rx="1.5" fill="#e6e1ee" opacity="0.85" />
      <g fill="#241d38">
        {front.map((f) => <rect key={`f-${f.x}`} x={f.x} y={f.top} width={f.w} height={GLASS_BOTTOM - f.top} />)}
      </g>
      {/* Jacarandá-mimoso à esquerda + flores caindo */}
      <g fill="#9a6ad1" opacity="0.88">
        <circle cx="426" cy="74" r="28" />
        <circle cx="456" cy="58" r="24" />
        <circle cx="408" cy="102" r="22" />
      </g>
      <g fill="#c7a2f0">
        <circle className="cz-petal is-p1" cx="436" cy="108" r="2.6" />
        <circle className="cz-petal is-p2" cx="462" cy="96" r="2.2" />
        <circle className="cz-petal is-p3" cx="418" cy="126" r="2.4" />
      </g>
      {/* Garoa */}
      <g className="cz-drizzle" stroke="#d8deef" strokeWidth="1" opacity="0.34">
        {drizzle.map((d) => <line key={`d-${d.x}-${d.y}`} x1={d.x} y1={d.y} x2={d.x - 4} y2={d.y + 10} />)}
      </g>
    </>
  )
}

function Salvador() {
  const casaroes: Array<{ x: number; w: number; h: number; color: string }> = []
  const colors = ['#f2c14e', '#e46f6f', '#6fb3c9', '#8fcf8a', '#f19a5b', '#d98cc4']
  let x = 396
  for (let i = 0; x < 640; i++) {
    const w = 16 + ((i * 7) % 9)
    const h = 14 + ((i * 5) % 9)
    casaroes.push({ x, w, h, color: colors[i % colors.length] })
    x += w + 1
  }
  const cliffTop = 118
  return (
    <>
      <Sky id="cz-sky-salvador" stops={['#2b2350', '#7c3f6a', '#ee7d4f', '#ffd27e']} />
      <Clouds positions={[[520, 44], [800, 52]]} />
      <Sun cx={880} cy={158} r={34} />
      <Sea top={162} sunX={880} color="#34406e" />
      {/* Cidade Alta na escarpa, com os casarões coloridos do Pelourinho */}
      <path d={`M388 196 L388 ${cliffTop} L660 ${cliffTop} L676 ${cliffTop + 6} L684 196 Z`} fill="#3a2a45" />
      <g opacity="0.92">
        {casaroes.map((c) => (
          <g key={c.x}>
            <rect x={c.x} y={cliffTop - c.h} width={c.w} height={c.h} fill={c.color} />
            <rect x={c.x + 3} y={cliffTop - c.h + 4} width="3" height="4" fill="#2b2350" opacity="0.55" />
            <rect x={c.x + c.w - 6} y={cliffTop - c.h + 4} width="3" height="4" fill="#2b2350" opacity="0.55" />
          </g>
        ))}
      </g>
      {/* Igreja com duas torres */}
      <g fill="#f3ead9">
        <rect x="480" y="92" width="34" height="26" />
        <rect x="478" y="78" width="9" height="16" />
        <rect x="507" y="78" width="9" height="16" />
        <path d="M478 78 L482.5 70 L487 78 Z M507 78 L511.5 70 L516 78 Z" />
      </g>
      {/* Elevador Lacerda ligando a Cidade Alta à Cidade Baixa */}
      <g fill="#efe6d8">
        <rect x="660" y={cliffTop - 6} width="30" height="5" />
        <rect x="686" y={cliffTop - 14} width="40" height="14" rx="1" />
        <rect x="694" y={cliffTop} width="24" height={172 - cliffTop} />
      </g>
      <g fill="#c9b9a6">
        {[cliffTop + 8, cliffTop + 20, cliffTop + 32, cliffTop + 44].map((y) => <rect key={y} x="698" y={y} width="16" height="3" />)}
      </g>
      <g fill="#2f2440">
        <rect x="726" y="160" width="26" height="12" />
        <rect x="756" y="164" width="18" height="8" />
      </g>
      {/* Farol da Barra na ponta, piscando */}
      <path d="M952 196 L958 170 Q992 160 1052 164 L1052 196 Z" fill="#2f2440" />
      <rect x="986" y="156" width="44" height="12" fill="#e9dccb" />
      <rect x="1002" y="118" width="12" height="40" fill="#f6f1e8" />
      <rect x="1002" y="132" width="12" height="7" fill="#2b2350" />
      <rect x="1000" y="112" width="16" height="7" rx="1" fill="#2b2350" />
      <g className="cz-farol-light">
        <path d="M1008 115 L960 100 L960 128 Z" fill="#ffe7a8" opacity="0.28" />
        <circle cx="1008" cy="115" r="3.4" fill="#ffe7a8" />
      </g>
      <Coqueiro x={1040} base={170} height={54} flip />
    </>
  )
}

const VIEWS: Record<OfficeCityId, () => ReactNode> = {
  brasilia: Brasilia,
  'rio-de-janeiro': RioDeJaneiro,
  'sao-paulo': SaoPaulo,
  salvador: Salvador
}

/** Paisagem vista pela janela do Escritório, recortada pelo vidro. */
export function OfficeWindowView({ city }: { city: OfficeCityId }) {
  const View = VIEWS[city] ?? Brasilia
  return (
    <g className="cz-window-view" data-city={city}>
      <defs>
        <clipPath id="cz-window-glass">
          <rect x={GLASS.x} y={GLASS.y} width={GLASS.width} height={GLASS.height} rx="6" />
        </clipPath>
      </defs>
      <g clipPath="url(#cz-window-glass)">
        <View />
      </g>
    </g>
  )
}
