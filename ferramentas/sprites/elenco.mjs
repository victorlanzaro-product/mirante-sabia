// Elenco do Escritório desenhado em código: o Mirante (sabiá-laranjeira) e os 11 animais do squad.
// Todos usam a mesma paleta viva da logo (src/brand/sabia.svg), o mesmo contorno #1e1624,
// luz vinda de cima à esquerda e as mesmas convenções de pose (corpo, cabeça, olhos e selo).
// Cada personagem é desenhado num espaço de projeto ~64×64 e ampliado por `fitAll` para
// ocupar o quadro todo; a escala é a mesma em todas as poses do personagem.
import { compose, fitAll, Layer, part, withTransform } from './pixel.mjs'

/** Paleta comum. Os tons vêm da logo do sabiá; os animais reaproveitam os mesmos acentos. */
export const C = {
  // Sabiá-laranjeira (logo)
  back: '#8d642f', backLight: '#b08a48', backDark: '#644525',
  orange: '#f26b1d', orangeLight: '#ff9030', orangeDark: '#c24e12',
  cream: '#fff0c9', creamDark: '#e8cfa0', streak: '#744427',
  wing: '#6e4e26', wingLight: '#a07a34', wingDark: '#4e381c', wingEdge: '#e9ac48',
  gold: '#ffbb15', goldLight: '#ffd530', goldDark: '#e08a0c',
  pupil: '#211822', white: '#ffffff', leg: '#d7a066', blush: '#ff8a6b',
  // Selos de estado
  wait: '#ffbb15', review: '#9b87f5', blocked: '#e0384a', sweat: '#8fd8ff',
  // Capivara
  capi: '#b8743a', capiLight: '#dc985a', capiDark: '#8a5128', capiDeep: '#5e351b',
  // Arara-azul
  blue: '#2f6bd8', blueLight: '#5c97f2', blueDark: '#1f4699', blueEdge: '#8fc0ff',
  beakInk: '#2b2633', beakInkLight: '#4d4560',
  // Onça-pintada
  jag: '#f2a23a', jagLight: '#ffc85a', jagDark: '#c27a22', rosette: '#5a3420', nose: '#d0605a',
  // Tucano
  coal: '#2b2633', coalLight: '#4d4560', coalDark: '#17121c', red: '#e0384a', sky: '#3fa7e0',
  // Tamanduá-bandeira
  ant: '#9a8268', antLight: '#c0a684', antDark: '#6c5644', antTail: '#7a6450', antTailLight: '#a48c6e', antTailDark: '#4e3c2e',
  antPaw: '#ddd0b8', claw: '#2b2028',
  // Tatu-bola
  shell: '#c49240', shellLight: '#e9ac48', shellDark: '#8d642f', skin: '#e8b89a', skinDark: '#c08a70',
  // Coruja-buraqueira
  owl: '#9a6e3a', owlLight: '#c09056', owlDark: '#6b4a24', owlLeg: '#d9c3a0',
  // Mico-leão-dourado
  mane: '#ffb238', maneLight: '#ffd768', maneDark: '#d9781c', maneDeep: '#a8540f', face: '#3a2418', faceLight: '#5c3a28', tamarinIris: '#ffd27a',
  micoBody: '#e08a26', micoBodyLight: '#f4b048', micoBodyDark: '#a85a14',
  // Lontra
  otter: '#7c4a26', otterLight: '#a8683a', otterDark: '#55321a', otterCream: '#f0d6b0',
  // Papagaio-verdadeiro
  green: '#3fa34d', greenLight: '#6cc35a', greenDark: '#2a7438', parrotBlue: '#3f7fe0', parrotBeak: '#3a3440',
  // Jabuti-piranga
  carapace: '#4a3a30', carapaceDark: '#2f241e', plate: '#ffbb15', plateDark: '#e08a0c', scale: '#3d3540', scaleLight: '#5a5060',
  jabutiRed: '#e2432a', jabutiOrange: '#f57a22'
}

/**
 * Convenções de pose para todo o elenco (vista 3/4 olhando para a direita). A pose se lê pelo
 * corpo, não só pelo selo:
 * - trabalhando: cabeça para a frente, olhando a mesa;
 * - ocioso: corpo afundado, cabeça recolhida e olhos fechados ("z");
 * - esperando: corpo esticado, cabeça alta, braço/asa levantado e olho arregalado ("!");
 * - revisando: cabeça bem inclinada para a frente e para baixo, de óculos (lupa);
 * - bloqueado: corpo caído, cabeça tombada para trás, braço/asa pendente, sobrancelha
 *   preocupada e gota de suor ("×").
 * `head` desloca cabeça (e bico/focinho), `body` afunda (+) ou estica (−) o tronco.
 */
export const POSES = {
  trabalhando: { head: [2, 1], body: 0, eye: 'open' },
  ocioso: { head: [-2, 5], body: 2, eye: 'closed', badge: 'z' },
  esperando: { head: [0, -4], body: -2, eye: 'wide', badge: '!', raise: true },
  revisando: { head: [4, 3], body: 1, eye: 'open', glasses: true, badge: 'lupa' },
  bloqueado: { head: [-3, 6], body: 3, eye: 'worried', sweat: true, badge: 'x', droop: true }
}
export const POSE_NAMES = Object.keys(POSES)

/** Olho na posição (x, y) = canto superior esquerdo da pupila 2×2. */
export function eye(l, x, y, kind, { ring } = {}) {
  if (ring) l.ellipse(x + 0.5, y + 0.5, 2.6, 2.6, ring)
  if (kind === 'closed') {
    l.line(x - 1, y, x, y + 1, C.pupil); l.line(x, y + 1, x + 1, y + 1, C.pupil); l.line(x + 1, y + 1, x + 2, y, C.pupil)
    return
  }
  if (kind === 'wide') {
    l.rect(x - 1, y - 1, 3.5, 3.5, C.pupil)
    l.set(x - 1, y - 1, C.white)
    return
  }
  l.rect(x, y, 2, 2, C.pupil)
  l.set(x, y, C.white)
  if (kind === 'worried') { l.line(x - 2, y - 3, x + 2, y - 5, C.pupil); l.line(x - 2, y - 2, x + 2, y - 4, C.pupil) }
}

/** Óculos de revisão: aro escuro em volta do olho e haste para trás. */
export function glasses(l, x, y, back = 6) {
  let prev = null
  for (let a = 0; a <= 360; a += 30) {
    const r = (a * Math.PI) / 180
    const pt = [x + 0.5 + Math.cos(r) * 3.6, y + 0.5 + Math.sin(r) * 3.6]
    if (prev) l.line(prev[0], prev[1], pt[0], pt[1], C.beakInk)
    prev = pt
  }
  l.line(x - 3, y, x - back, y - 1, C.beakInk)
}

export function sweat(l, x, y) {
  l.set(x, y, C.sweat); l.rect(x - 1, y + 1, 3, 2, C.sweat); l.rect(x, y + 3, 1, 1, C.sweat); l.set(x - 1, y + 1, C.white)
}

/** Selo de estado no canto superior direito, igual para todo o elenco (sempre em 1:1). */
export function badge(kind) {
  if (!kind) return null
  return withTransform({ s: 1, dx: 0, dy: 0 }, () => {
    if (kind === 'z') {
      return part((l) => {
        l.rect(51, 6, 5, 1, C.cream).line(55, 7, 51, 10, C.cream).rect(51, 10, 5, 1, C.cream)
        l.rect(57, 1, 4, 1, C.cream).line(60, 2, 57, 4, C.cream).rect(57, 4, 4, 1, C.cream)
      }, { tidy: false })
    }
    const fill = kind === '!' ? C.wait : kind === 'lupa' ? C.review : C.blocked
    return part((l) => {
      l.rect(52, 1, 11, 11, fill)
      l.px(52, 1, null); l.px(62, 1, null); l.px(52, 11, null); l.px(62, 11, null)
      if (kind === '!') { l.rect(56, 3, 3, 5, C.pupil); l.rect(56, 9, 3, 2, C.pupil) }
      if (kind === 'lupa') {
        for (let a = 0; a < 360; a += 20) {
          const r = (a * Math.PI) / 180
          l.px(Math.round(56 + Math.cos(r) * 2.2), Math.round(5 + Math.sin(r) * 2.2), C.white)
        }
        l.line(58, 7, 60, 9, C.white); l.line(59, 7, 61, 9, C.white)
      }
      if (kind === 'x') { l.line(55, 4, 59, 8, C.white).line(59, 4, 55, 8, C.white).line(56, 4, 60, 8, C.white).line(60, 4, 56, 8, C.white) }
    }, { tidy: false })
  })
}

const at = (layer, [dx, dy]) => [layer, dx, dy]
const finish = (layers, P, withBadge) => compose(64, 64, [...layers, withBadge ? badge(P.badge) : null])

/** Asa de ave na lateral: normal, levantada (esperando) ou pendente (bloqueado). */
function sideWing(P, col, { x = 0, y = 0, edge, light, dark } = {}) {
  return part((l) => {
    if (P.raise) {
      l.poly([[17 + x, 34 + y], [26 + x, 26 + y], [34 + x, 12 + y], [39 + x, 16 + y], [35 + x, 32 + y], [24 + x, 44 + y], [15 + x, 44 + y]], col)
      l.shade(col, light, dark)
      if (edge) { l.line(22 + x, 40 + y, 34 + x, 20 + y, edge); l.line(19 + x, 42 + y, 30 + x, 29 + y, edge) }
    } else {
      const d = P.droop ? 4 : 0
      const r = P.droop ? 3 : 0
      l.poly([[18 + x, 33 + y + d], [27 + x, 32 + y + d], [32 + x - r, 41 + y + d], [28 + x - r, 51 + y + d], [19 + x - r, 56 + y + d], [15 + x, 46 + y + d]], col)
      l.shade(col, light, dark)
      if (edge) { l.line(18 + x, 47 + y + d, 27 + x - r, 44 + y + d, edge); l.line(20 + x - r, 52 + y + d, 28 + x - r, 49 + y + d, edge) }
    }
  })
}

/** Pata/braço de mamífero: apoiado na mesa, levantado (esperando) ou caído (bloqueado). */
function paw(P, col, light, dark, rest, raised, { rx = 4.5, ry = 3 } = {}) {
  return part((l) => {
    if (P.raise) l.ellipse(raised[0], raised[1], ry + 0.5, rx, col)
    else if (P.droop) l.ellipse(rest[0] - 4, rest[1] + 3, ry, rx - 1, col)
    else l.ellipse(rest[0], rest[1] + Math.max(0, P.body), rx, ry, col)
    l.shade(col, light, dark, { k: 1 })
  })
}

// ---------------------------------------------------------------- Mirante (sabiá-laranjeira)

function sabiaHead(P, { cx = 36, cy = 21 } = {}) {
  const head = part((l) => {
    l.ellipse(cx, cy, 10.5, 9.5, C.back)
    // garganta clara com estrias, como na logo
    l.clip((t) => t.ellipse(cx + 5, cy + 9, 6, 5, C.cream))
    l.shade(C.back, C.backLight, C.backDark)
    for (const [x, y] of [[cx + 2, cy + 7], [cx + 2, cy + 8], [cx + 5, cy + 7], [cx + 5, cy + 8], [cx + 3, cy + 9], [cx + 8, cy + 6]]) l.set(x, y, C.streak)
    eye(l, cx + 3, cy - 2, P.eye, { ring: C.gold })
    if (P.glasses) glasses(l, cx + 3, cy - 2, 7)
    if (P.sweat) sweat(l, cx - 6, cy - 6)
  })
  const beak = part((l) => {
    l.poly([[cx + 8.5, cy - 2], [cx + 18, cy + 1], [cx + 8.5, cy + 4]], C.goldLight)
    l.line(cx + 9, cy + 2, cx + 15, cy + 1.5, C.goldDark)
    l.line(cx + 9, cy - 1, cx + 13, cy, C.white)
  })
  return [head, beak]
}

function sabiaPousado(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => {
    l.poly([[22, 44 + b], [8, 58], [11, 62], [17, 61], [28, 50 + b]], C.backDark)
    l.line(11, 60, 22, 49 + b, C.back)
  })
  const feet = part((l) => {
    l.rect(29, 55, 2, 6, C.leg).rect(35, 55, 2, 6, C.leg)
    l.rect(27, 60, 5, 2, C.leg).rect(33, 60, 5, 2, C.leg)
  })
  const body = part((l) => {
    l.ellipse(31, 41 + b, 14, 15.5 - b / 2, C.back)
    l.clip((t) => t.ellipse(37, 45 + b, 11, 13, C.orange))
    l.shade(C.back, C.backLight, C.backDark)
    l.shade(C.orange, C.orangeLight, C.orangeDark)
  })
  const wing = sideWing(P, C.wing, { y: b, edge: C.wingEdge, light: C.wingLight, dark: C.wingDark })
  const [head, beak] = sabiaHead(P)
  return finish([tail, feet, body, wing, at(head, P.head), at(beak, P.head)], P, withBadge)
}

/** Quadro de voo. `up` = asas para cima; senão, batida para baixo. */
function sabiaVoando(up) {
  const tail = part((l) => {
    l.poly([[18, 34], [4, 29], [2, 35], [5, 40], [18, 40]], C.backDark)
    l.line(4, 35, 16, 37, C.back)
  })
  const farWing = part((l) => {
    if (up) l.poly([[26, 30], [36, 30], [44, 8], [38, 4], [28, 14]], C.wingDark)
    else l.poly([[26, 38], [38, 38], [42, 54], [34, 58], [26, 50]], C.wingDark)
  })
  const body = part((l) => {
    l.ellipse(30, 36, 15, 9, C.back)
    l.clip((t) => t.ellipse(36, 41, 12, 6.5, C.orange))
    l.shade(C.back, C.backLight, C.backDark)
    l.shade(C.orange, C.orangeLight, C.orangeDark)
  })
  const feet = part((l) => { l.rect(25, 44, 4, 2, C.leg).rect(29, 45, 3, 2, C.leg) })
  const nearWing = part((l) => {
    if (up) {
      l.poly([[18, 32], [32, 32], [34, 20], [30, 4], [22, 1], [14, 10], [14, 24]], C.wing)
      l.shade(C.wing, C.wingLight, C.wingDark)
      for (const x of [17, 21, 25]) l.line(x, 8 + (x - 17), x + 3, 26, C.wingEdge)
    } else {
      l.poly([[17, 36], [34, 36], [33, 46], [27, 55], [20, 61], [16, 58], [15, 46]], C.wing)
      l.shade(C.wing, C.wingLight, C.wingDark)
      l.line(19, 44, 29, 44, C.wingEdge); l.line(18, 49, 27, 49, C.wingEdge); l.line(18, 54, 23, 54, C.wingEdge)
    }
  })
  const [head, beak] = sabiaHead({ eye: 'open' }, { cx: 45, cy: 28 })
  return compose(64, 64, [tail, farWing, feet, body, nearWing, head, beak])
}

// ---------------------------------------------------------------- Capivara

function capivara(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  // corpo de barril, sentado, com o traseiro largo e a pata de trás aparecendo
  const body = part((l) => {
    l.ellipse(24, 46 + b, 19, 15 - b / 2, C.capi)
    l.ellipse(34, 44 + b, 12, 14 - b / 2, C.capi)
    l.rect(8, 50 + b, 34, 12 - b, C.capi)
    l.shade(C.capi, C.capiLight, C.capiDark, { k: 3 })
    for (const [x, y] of [[14, 40], [20, 44], [12, 50], [26, 50], [18, 54]]) l.set(x, y + b, C.capiDark)
  })
  const hind = part((l) => {
    l.ellipse(16, 58, 7, 4, C.capi)
    l.shade(C.capi, C.capiLight, C.capiDark, { k: 1 })
  })
  const arm = paw(P, C.capi, C.capiLight, C.capiDark, [42, 57], [46, 34], { rx: 5, ry: 3.5 })
  // cabeça de capivara: bloco comprido, focinho quadrado e alto, olho e orelha no topo
  const head = part((l) => {
    l.ellipse(23, 15, 3, 3, C.capiDark) // orelha
    l.poly([[18, 18], [24, 13], [40, 12], [50, 14], [56, 18], [58, 24], [58, 31], [54, 35], [40, 36], [26, 36], [18, 30]], C.capi)
    l.shade(C.capi, C.capiLight, C.capiDark)
    l.rect(54, 17, 3, 12, C.capiDark)
    l.rect(55, 21, 2, 2, C.capiDeep)
    l.line(48, 32, 56, 31, C.capiDeep)
    l.line(36, 14, 52, 15, C.capiLight)
    l.set(22, 15, C.capiDeep); l.set(23, 16, C.capiDeep)
    l.rect(40, 26, 3, 1, C.blush)
    eye(l, 36, 18, P.eye)
    if (P.glasses) glasses(l, 36, 18, 10)
    if (P.sweat) sweat(l, 22, 22)
  })
  return finish([hind, body, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Arara-azul

function araraAzul(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => {
    l.poly([[20, 46 + b], [5, 61], [10, 63], [26, 52 + b]], C.blueDark)
    l.line(8, 61, 22, 49 + b, C.blue)
  })
  const body = part((l) => {
    l.ellipse(29, 42 + b, 14, 16 - b / 2, C.blue)
    l.shade(C.blue, C.blueLight, C.blueDark)
  })
  const wing = sideWing(P, C.blueDark, { x: -1, y: b, edge: C.blueEdge, light: C.blue, dark: C.blueDark })
  const head = part((l) => {
    l.ellipse(35, 20, 11, 10, C.blue)
    l.shade(C.blue, C.blueLight, C.blueDark)
    l.ellipse(39.5, 19.5, 3.6, 3.2, C.goldLight)
    eye(l, 39, 19, P.eye)
    if (P.glasses) glasses(l, 39, 19, 7)
    if (P.sweat) sweat(l, 28, 13)
  })
  const beak = part((l) => {
    l.poly([[44, 14], [51, 14], [56, 19], [56, 27], [53, 30], [52, 24], [45, 23]], C.beakInk)
    l.line(47, 15, 53, 17, C.beakInkLight)
    l.poly([[45, 24], [51, 25], [51, 30], [46, 29]], C.beakInk)
    l.line(45, 25, 50, 26, C.goldLight)
  })
  return finish([tail, body, wing, at(head, P.head), at(beak, P.head)], P, withBadge)
}

// ---------------------------------------------------------------- Onça-pintada

function rosette(l, x, y) {
  l.set(x, y, C.rosette); l.set(x + 1, y - 1, C.rosette); l.set(x + 2, y, C.rosette); l.set(x + 1, y + 1, C.rosette)
}

function oncaPintada(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => {
    l.poly([[10, 54], [4, 46], [6, 40], [10, 42], [10, 48], [16, 56]], C.jag)
    l.shade(C.jag, C.jagLight, C.jagDark, { k: 1 })
    l.rect(4, 40, 3, 2, C.rosette)
  })
  const body = part((l) => {
    l.ellipse(26, 46 + b, 17, 15 - b / 2, C.jag)
    l.rect(10, 52 + b, 30, 10 - b, C.jag)
    l.clip((t) => t.ellipse(36, 48 + b, 7, 12, C.cream))
    l.shade(C.jag, C.jagLight, C.jagDark, { k: 3 })
    for (const [x, y] of [[14, 40], [21, 36], [18, 47], [26, 43], [13, 54], [24, 53], [30, 38]]) rosette(l, x, y + b)
  })
  const arm = paw(P, C.jag, C.jagLight, C.jagDark, [40, 58], [46, 36], { rx: 5, ry: 3.5 })
  const head = part((l) => {
    l.ellipse(27, 12, 4, 4, C.jag) // orelhas
    l.ellipse(40, 11, 4, 4, C.jag)
    l.ellipse(36, 24, 13, 12, C.jag)
    l.ellipse(46, 29, 7, 6, C.cream)
    l.shade(C.jag, C.jagLight, C.jagDark)
    l.rect(26, 11, 2, 2, C.rosette); l.rect(39, 10, 2, 2, C.rosette)
    l.poly([[49, 24], [54, 24], [52, 27]], C.nose)
    l.line(52, 28, 52, 30, C.rosette); l.line(48, 31, 53, 31, C.rosette)
    rosette(l, 27, 20); rosette(l, 30, 27); rosette(l, 34, 15); rosette(l, 25, 30)
    eye(l, 42, 20, P.eye, { ring: P.eye === 'closed' ? null : C.goldLight })
    if (P.glasses) glasses(l, 42, 20, 10)
    if (P.sweat) sweat(l, 23, 18)
  })
  return finish([tail, body, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Tucano

function tucano(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => { l.poly([[16, 48 + b], [8, 62], [16, 63], [24, 52 + b]], C.coal) })
  const body = part((l) => {
    l.ellipse(26, 42 + b, 13, 17 - b / 2, C.coal)
    l.clip((t) => { t.ellipse(33, 34 + b, 7, 9, C.cream); t.rect(28, 54 + b, 10, 4, C.red) })
    l.shade(C.coal, C.coalLight, C.coalDark)
    l.recolor(C.cream, C.goldLight, (x, y) => y > 39 + b)
  })
  const wing = sideWing(P, C.coalDark, { x: -3, y: b + 1, edge: C.coalLight, light: C.coal, dark: C.coalDark })
  const head = part((l) => {
    l.ellipse(30, 20, 10, 9.5, C.coal)
    l.clip((t) => t.ellipse(36, 26, 5, 4, C.cream))
    l.shade(C.coal, C.coalLight, C.coalDark)
    l.ellipse(34.5, 18.5, 3.6, 3.6, C.sky)
    eye(l, 34, 18, P.eye)
    if (P.glasses) glasses(l, 34, 18, 7)
    if (P.sweat) sweat(l, 24, 12)
  })
  // bico enorme laranja, com crista dourada, base vermelha e ponta escura
  const beak = part((l) => {
    l.poly([[38, 13], [50, 11], [60, 14], [63, 20], [60, 26], [52, 27], [40, 28], [38, 22]], C.orange)
    l.clip((t) => t.poly([[38, 13], [50, 11], [60, 14], [62, 18], [40, 18]], C.goldLight))
    l.shade(C.orange, C.orangeLight, C.orangeDark, { k: 1 })
    l.line(40, 23, 58, 22, C.orangeDark)
    l.rect(39, 14, 2, 13, C.red)
    l.rect(60, 18, 3, 5, C.coal)
  })
  return finish([tail, body, wing, at(head, P.head), at(beak, P.head)], P, withBadge)
}

// ---------------------------------------------------------------- Tamanduá-bandeira

/** Focinho de tamanduá: corrente de círculos que afina e curva para baixo, sem cantos retos. */
function anteaterSnout(l, x0, y0, len, col) {
  const steps = 22
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    l.ellipse(x0 + len * t, y0 + 3 * t + 7 * t * t, 4.2 - 2.6 * t, 3.6 - 2.2 * t, col)
  }
  return [x0 + len, y0 + 10]
}

function tamandua(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const lie = P.droop ? 4 : P.body > 1 ? 2 : 0
  // cauda enorme em bandeira: leque de pelos longos atrás do corpo, com borda desfiada em mechas
  const tail = part((l) => {
    l.ellipse(14, 34 + lie, 8, 16, C.antTail, -24)
    l.ellipse(20, 47 + lie, 6, 7, C.antTail)
    // mechas: triângulos finos que saem da borda de cima e de trás e dão a silhueta peluda
    for (let i = 0; i <= 9; i++) {
      const a = ((165 + 19 * i) * Math.PI) / 180
      const ex = 14 + Math.cos(a) * 6.5, ey = 34 + lie + Math.sin(a) * 14
      if (ex > 21) continue
      const len = i % 2 ? 4.5 : 7
      const tx = ex + Math.cos(a - 0.3) * len, ty = ey + Math.sin(a - 0.3) * len
      const nx = -Math.sin(a) * 1.8, ny = Math.cos(a) * 1.8
      l.poly([[ex + nx, ey + ny], [tx, ty], [ex - nx, ey - ny]], C.antTail)
    }
    l.shade(C.antTail, C.antTailLight, C.antTailDark, { k: 2 })
    // mechas internas, no sentido do pelo
    for (let i = 0; i < 5; i++) l.line(9 + i * 2.5, 22 + i * 2 + lie, 13 + i * 2.5, 40 + i + lie, i % 2 ? C.antTailLight : C.antTailDark)
  }, { tidy: false })
  const body = part((l) => {
    l.ellipse(29, 46 + b, 15, 14.5 - b / 2, C.ant)
    l.ellipse(35, 34 + b, 7, 9, C.ant, 20) // pescoço grosso
    l.ellipse(25, 56 + b / 2, 13, 6, C.ant) // ancas
    l.shade(C.ant, C.antLight, C.antDark, { k: 3 })
    // faixa preta com borda branca, do peito ao ombro
    l.clip((t) => {
      t.poly([[41, 41 + b], [36, 37 + b], [18, 30 + b], [15, 35 + b], [34, 44 + b], [40, 46 + b]], C.cream)
      t.poly([[40, 42 + b], [36, 39 + b], [17, 32 + b], [16, 34 + b], [34, 42 + b], [39, 44.5 + b]], C.pupil)
    })
  })
  // pata dianteira forte, clara, com faixa escura e garras
  const arm = part((l) => {
    const [x, y] = P.raise ? [45, 34] : P.droop ? [36, 58] : [42, 54 + Math.max(0, b)]
    if (P.raise) l.ellipse(x, y + 4, 4, 7, C.antPaw, 15)
    else l.ellipse(x, y, 6, 4.5, C.antPaw)
    l.shade(C.antPaw, C.cream, C.antDark, { k: 1 })
    if (P.raise) l.line(x - 3, y + 6, x + 3, y + 5, C.pupil)
    else l.line(x - 4, y - 2, x - 3, y + 3, C.pupil)
    // garras curvas
    const cy = P.raise ? y - 3 : y + 2
    for (const dx of [-1, 1, 3]) { l.set(x + dx + 2, cy, C.claw); l.set(x + dx + 3, cy + 1, C.claw) }
  })
  // cabeça pequena que afina no focinho longo e curvo
  const head = part((l) => {
    l.ellipse(33, 19, 2.2, 2.2, C.antDark) // orelha
    l.ellipse(37, 24, 6.5, 6, C.ant)
    const [tx, ty] = anteaterSnout(l, 40, 24, 20, C.ant)
    l.shade(C.ant, C.antLight, C.antDark, { k: 1 })
    l.ellipse(tx, ty, 1.6, 1.4, C.pupil) // ponta do focinho
    l.line(37, 28, 33, 32, C.antDark)
    eye(l, 37, 22, P.eye)
    if (P.glasses) glasses(l, 37, 22, 4)
    if (P.sweat) sweat(l, 30, 16)
  })
  return finish([tail, body, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Tatu-bola

function tatuBola(pose, withBadge) {
  const P = POSES[pose]
  // ocioso: enrolado como uma bola, a marca do tatu-bola
  if (pose === 'ocioso') {
    const ball = part((l) => {
      l.ellipse(30, 47, 17, 15, C.shell)
      l.shade(C.shell, C.shellLight, C.shellDark, { k: 3 })
      for (let i = -3; i <= 3; i++) l.line(30 + i * 5, 33 + Math.abs(i), 30 + i * 5, 61 - Math.abs(i), C.shellDark)
      for (let i = -2; i <= 2; i++) for (let j = 0; j < 4; j++) l.set(28 + i * 5, 38 + j * 6, C.shellLight)
      l.ellipse(44, 52, 4, 3, C.shellDark) // cabeça encaixada
    })
    return finish([ball], P, withBadge)
  }
  const b = P.body
  const legs = part((l) => { l.rect(18, 56, 5, 6, C.skin); l.rect(34, 56, 5, 6, C.skin); l.shade(C.skin, null, C.skinDark, { k: 1 }) })
  const shell = part((l) => {
    l.ellipse(28, 46 + b, 19, 14 - b / 2, C.shell)
    l.rect(9, 50 + b, 38, 7, C.shell)
    l.shade(C.shell, C.shellLight, C.shellDark, { k: 3 })
    for (let i = -3; i <= 3; i++) l.line(28 + i * 5, 34 + b + Math.abs(i), 28 + i * 5, 56, C.shellDark)
    for (let i = -3; i <= 2; i++) for (let j = 0; j < 3; j++) l.set(30 + i * 5, 39 + b + j * 6, C.shellLight)
    l.line(10, 56, 46, 56, C.shellDark)
  })
  const arm = paw(P, C.skin, C.white, C.skinDark, [46, 58], [50, 38], { rx: 3.5, ry: 3 })
  const head = part((l) => {
    l.ellipse(41, 30, 3, 3.5, C.skin) // orelha
    l.ellipse(46, 38, 8, 7, C.skin)
    l.poly([[50, 34], [60, 38], [60, 42], [50, 44]], C.skin)
    // escudo de cabeça
    l.clip((t) => t.poly([[38, 30], [52, 31], [56, 36], [40, 36]], C.shell))
    l.shade(C.skin, null, C.skinDark, { k: 2 })
    l.rect(59, 38, 2, 2, C.pupil)
    l.set(41, 30, C.skinDark)
    eye(l, 48, 36, P.eye)
    if (P.glasses) glasses(l, 48, 36, 6)
    if (P.sweat) sweat(l, 40, 25)
  })
  return finish([legs, shell, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Coruja-buraqueira

function owlEyes(l, x, y, P) {
  for (const ex of [x, x + 11]) {
    if (P.eye === 'closed') { l.line(ex - 3, y, ex + 3, y + 1, C.pupil); continue }
    l.ellipse(ex, y, 4, 4, C.gold)
    const r = P.eye === 'wide' ? 2.2 : 1.6
    l.ellipse(ex + 0.5, y, r, r, C.pupil)
    l.set(ex - 0.5, y - 1, C.white)
    if (P.eye === 'worried') l.line(ex - 4, y - 4, ex + 3, y - 6 + (ex === x ? 0 : 2), C.pupil)
    if (P.glasses) {
      let prev = null
      for (let a = 0; a <= 360; a += 30) {
        const rr = (a * Math.PI) / 180
        const pt = [ex + Math.cos(rr) * 5, y + Math.sin(rr) * 5]
        if (prev) l.line(prev[0], prev[1], pt[0], pt[1], C.beakInk)
        prev = pt
      }
    }
  }
}

function coruja(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  // pernas compridas da buraqueira; no ocioso e no bloqueado ela se agacha
  const crouch = P.body > 1 ? 5 : 0
  const legs = part((l) => {
    const h = 9 - crouch
    l.rect(24, 62 - h, 3, h, C.owlLeg); l.rect(33, 62 - h, 3, h, C.owlLeg)
    l.rect(22, 61, 6, 2, C.owlLeg); l.rect(31, 61, 6, 2, C.owlLeg)
  })
  const body = part((l) => {
    l.ellipse(30, 42 + b + crouch, 14, 13 - b / 2, C.owl)
    l.clip((t) => t.ellipse(32, 46 + b + crouch, 9, 10, C.cream))
    l.shade(C.owl, C.owlLight, C.owlDark, { k: 2 })
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) l.rect(27 + i * 4 + (j % 2) * 2, 41 + b + crouch + j * 4, 2, 1, C.owlDark)
    for (const [x, y] of [[19, 38], [22, 44], [18, 46]]) l.set(x, y + b + crouch, C.cream)
  })
  const wing = sideWing(P, C.owlDark, { x: -3, y: b + crouch - 2, edge: C.owlLight, light: C.owl, dark: C.owlDark })
  const head = part((l) => {
    const c = crouch
    l.ellipse(33, 20 + c, 14, 11.5, C.owl)
    l.shade(C.owl, C.owlLight, C.owlDark)
    for (const [x, y] of [[24, 14], [28, 11], [36, 10], [42, 13], [22, 21]]) l.rect(x, y + c, 2, 1, C.cream)
    // sobrancelhas brancas em V
    l.line(27, 15 + c, 34, 18 + c, C.cream); l.line(39, 15 + c, 34, 18 + c, C.cream)
    l.line(26, 14 + c, 33, 17 + c, C.cream); l.line(40, 14 + c, 35, 17 + c, C.cream)
    owlEyes(l, 28, 21 + c, P)
    l.poly([[33, 24 + c], [36, 24 + c], [34.5, 28 + c]], C.goldDark)
    if (P.sweat) sweat(l, 22, 9 + c)
  })
  return finish([legs, body, wing, at(head, P.head)], P, withBadge)
}

// ---------------------------------------------------------------- Mico-leão-dourado

/** Olho claro e expressivo do mico: íris âmbar, pupila e brilho; fechado vira um arco. */
function tamarinEye(l, x, y, P) {
  if (P.eye === 'closed') { l.line(x - 1, y + 1, x, y + 2, C.tamarinIris); l.line(x + 1, y + 2, x + 2, y + 1, C.tamarinIris); return }
  l.ellipse(x + 0.5, y + 0.5, 1.5, 1.5, C.tamarinIris)
  const r = P.eye === 'wide' ? 1.1 : 0.7
  l.ellipse(x + 0.9, y + 0.7, r, r, C.pupil)
  l.set(x, y, C.white)
  if (P.eye === 'worried') l.line(x - 2, y - 2, x + 2, y - 4, C.maneDeep)
}

function micoLeao(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  // cauda longa e fina, em curva, com a ponta mais escura
  const tail = part((l) => {
    let prev = [22, 56]
    for (let i = 1; i <= 24; i++) {
      const t = i / 24
      const pt = [22 - 18 * t, 56 + 5 * Math.sin(t * Math.PI) - 20 * t * t]
      const col = t > 0.82 ? C.micoBodyDark : C.micoBody
      l.line(prev[0], prev[1], pt[0], pt[1], col)
      l.line(prev[0], prev[1] + 1, pt[0], pt[1] + 1, col)
      prev = pt
    }
  }, { tidy: false })
  // corpo pequeno e esguio, sentado, em dourado mais quente que a juba; ombros aparecem
  const body = part((l) => {
    l.ellipse(31, 45 + b, 8, 10.5 - b / 2, C.micoBody)
    l.ellipse(31, 37 + b, 8, 3.5, C.micoBody) // ombros
    l.ellipse(28, 56, 9, 5, C.micoBody) // coxas
    l.ellipse(37, 59, 3.5, 2, C.face) // pé
    l.shade(C.micoBody, C.micoBodyLight, C.micoBodyDark, { k: 2 })
    l.line(23, 55, 33, 55, C.micoBodyDark)
  })
  // braço com volume (braço, antebraço) e mão escura com dedos
  const arm = part((l) => {
    const limb = (pts, r) => {
      for (let k = 0; k + 1 < pts.length; k++) {
        const [x0, y0] = pts[k], [x1, y1] = pts[k + 1]
        for (let i = 0; i <= 6; i++) { const t = i / 6; l.ellipse(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, r, C.micoBody) }
      }
    }
    const lift = Math.max(0, b)
    let hand
    if (P.raise) { limb([[36, 38], [42, 34], [47, 29]], 2.6); hand = [48.5, 26] }
    else if (P.droop) { limb([[35, 39], [37, 46], [37, 53]], 2.6); hand = [37, 56] }
    else { limb([[35, 39], [37, 46], [43, 50 + lift]], 2.6); hand = [46, 51 + lift] }
    l.shade(C.micoBody, C.micoBodyLight, C.micoBodyDark, { k: 1 })
    l.ellipse(hand[0], hand[1], 2.8, 2.3, C.face)
    l.set(hand[0] + 2, hand[1] + 1, C.faceLight); l.set(hand[0] + 1, hand[1] + 2, C.faceLight)
  })
  // juba curta: auréola de pelos em volta do rosto, sem descer pelo corpo
  const head = part((l) => {
    const cx = 37, cy = 21
    l.ellipse(cx, cy, 12.5, 12, C.mane)
    // franja: mechas curtas em volta de toda a cara
    for (let a = 0; a < 360; a += 20) {
      const r = (a * Math.PI) / 180
      const x0 = cx + Math.cos(r) * 11.5, y0 = cy + Math.sin(r) * 11
      const len = a % 40 ? 2.5 : 4
      const nx = -Math.sin(r) * 1.4, ny = Math.cos(r) * 1.4
      l.poly([[x0 + nx, y0 + ny], [x0 + Math.cos(r) * len, y0 + Math.sin(r) * len], [x0 - nx, y0 - ny]], C.mane)
    }
    l.shade(C.mane, C.maneLight, C.maneDark, { k: 2 })
    // anel interno mais escuro, que separa a juba da cara
    l.ellipse(cx + 2, cy + 1, 7, 8, C.maneDark)
    // rosto escuro, sem pelo, no centro da juba
    l.ellipse(cx + 2, cy + 1, 5.8, 6.8, C.face)
    l.ellipse(cx + 2, cy - 4.2, 3.8, 1.5, C.faceLight) // testa
    l.ellipse(cx + 4, cy + 4.5, 3.3, 2.5, C.faceLight) // focinho
    l.rect(cx + 5, cy + 3.3, 2, 1, C.pupil)
    l.line(cx + 3, cy + 6.5, cx + 6, cy + 6.5, C.pupil)
    tamarinEye(l, cx - 0.5, cy - 1.5, P)
    tamarinEye(l, cx + 4, cy - 1.5, P)
    if (P.glasses) { glasses(l, cx - 0.5, cy - 1.5, 3); glasses(l, cx + 4, cy - 1.5, 0) }
    if (P.sweat) sweat(l, cx - 8, cy - 8)
  })
  return finish([tail, body, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Lontra

function lontra(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => {
    l.poly([[16, 56], [4, 62], [2, 58], [14, 50]], C.otter)
    l.shade(C.otter, C.otterLight, C.otterDark, { k: 1 })
  })
  // corpo comprido e liso, em pé
  const body = part((l) => {
    l.ellipse(29, 44 + b, 13, 18 - b / 2, C.otter)
    l.rect(17, 52 + b, 24, 10 - b, C.otter)
    l.clip((t) => t.ellipse(35, 40 + b, 7, 14, C.otterCream))
    l.shade(C.otter, C.otterLight, C.otterDark, { k: 3 })
  })
  const arm = paw(P, C.otterDark, C.otter, C.pupil, [40, 50], [44, 32], { rx: 4, ry: 3 })
  const head = part((l) => {
    l.ellipse(28, 15, 2.5, 2.5, C.otterDark)
    l.ellipse(35, 22, 12, 9.5, C.otter)
    l.ellipse(44, 26, 8, 6, C.otterCream)
    l.shade(C.otter, C.otterLight, C.otterDark)
    l.rect(49, 22, 4, 3, C.pupil); l.set(49, 22, C.otterDark)
    l.line(47, 29, 51, 29, C.otterDark)
    l.line(48, 26, 56, 24, C.otterLight); l.line(48, 27, 56, 28, C.otterLight)
    eye(l, 40, 19, P.eye)
    if (P.glasses) glasses(l, 40, 19, 9)
    if (P.sweat) sweat(l, 27, 18)
  })
  return finish([tail, body, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Papagaio-verdadeiro

function papagaio(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => {
    l.poly([[20, 48 + b], [8, 62], [14, 63], [26, 53 + b]], C.greenDark)
    l.line(11, 62, 22, 51 + b, C.green)
  })
  const body = part((l) => {
    l.ellipse(29, 43 + b, 14, 16 - b / 2, C.green)
    l.shade(C.green, C.greenLight, C.greenDark)
  })
  const wing = sideWing(P, C.greenDark, { x: -1, y: b, light: C.green, dark: C.greenDark })
  // ombro vermelho, marca do papagaio-verdadeiro
  const shoulder = part((l) => {
    if (P.raise) l.rect(31, 15 + b, 5, 4, C.red)
    else l.rect(18, 34 + b + (P.droop ? 4 : 0), 6, 4, C.red)
  })
  const head = part((l) => {
    l.ellipse(35, 21, 11, 10, C.green)
    l.clip((t) => {
      t.ellipse(34, 13, 9, 5, C.parrotBlue) // testa azul
      t.ellipse(40, 21, 6, 6, C.goldLight) // rosto amarelo
    })
    l.shade(C.green, C.greenLight, C.greenDark)
    eye(l, 39, 20, P.eye, { ring: P.eye === 'closed' ? null : C.cream })
    if (P.glasses) glasses(l, 39, 20, 7)
    if (P.sweat) sweat(l, 27, 15)
  })
  const beak = part((l) => {
    l.poly([[45, 16], [51, 16], [55, 21], [55, 27], [52, 29], [51, 23], [45, 23]], C.parrotBeak)
    l.line(47, 17, 52, 19, C.beakInkLight)
    l.poly([[45, 24], [50, 24], [50, 28], [46, 28]], C.parrotBeak)
  })
  return finish([tail, body, wing, shoulder, at(head, P.head), at(beak, P.head)], P, withBadge)
}

// ---------------------------------------------------------------- Jabuti-piranga

/** Pata dianteira do jabuti com escamas vermelho-alaranjadas. */
function tortoiseLeg(l, x, y, rx, ry, rot = 0) {
  l.ellipse(x, y, rx, ry, C.scale, rot)
  l.shade(C.scale, C.scaleLight, null, { k: 1 })
  l.clip((t) => {
    for (const [dx, dy, c] of [[-2, -1, C.jabutiRed], [1, -2, C.jabutiOrange], [2, 1, C.jabutiRed], [-1, 2, C.jabutiOrange]]) t.rect(x + dx, y + dy, 2, 1.6, c)
  })
}

function jabuti(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const legs = part((l) => {
    l.ellipse(13, 58, 5, 4, C.scale)
    l.shade(C.scale, C.scaleLight, null, { k: 1 })
    tortoiseLeg(l, 40, 58, 6, 4.5)
  })
  // casco alto com placas douradas (aprovado; sem mudanças)
  const shell = part((l) => {
    l.ellipse(27, 44 + b, 21, 16 - b / 2, C.carapace)
    l.rect(6, 48 + b, 42, 8, C.carapace)
    for (const [x, y] of [[18, 38], [28, 34], [38, 40], [13, 48], [24, 46], [34, 50], [43, 50]]) {
      l.poly([[x - 3, y + b], [x, y - 3 + b], [x + 3, y + b], [x + 2, y + 3 + b], [x - 2, y + 3 + b]], C.plate)
    }
    l.shade(C.plate, C.goldLight, C.plateDark, { k: 1 })
    l.shade(C.carapace, null, C.carapaceDark, { k: 2 })
    l.line(6, 55, 48, 55, C.carapaceDark)
  })
  // ocioso: cabeça recolhida no casco
  const tucked = pose === 'ocioso'
  const arm = tucked ? null : part((l) => {
    if (P.raise) tortoiseLeg(l, 52, 42, 3.5, 5.5, 20)
    else if (P.droop) tortoiseLeg(l, 47, 60, 5, 3)
    else tortoiseLeg(l, 51, 57 + Math.max(0, b), 5, 3.5)
  })
  // cabeça arredondada, pele escura e lisa, poucas manchas bem definidas, olho visível e boca em bico
  const head = tucked
    ? part((l) => {
      l.ellipse(48, 50, 5, 4, C.scale); l.shade(C.scale, C.scaleLight, null, { k: 1 })
      l.rect(47, 47, 3, 2, C.jabutiOrange); eye(l, 50, 50, 'closed')
    })
    : part((l) => {
      // pescoço curto e grosso saindo da borda do casco, cabeça um pouco à frente e para cima
      for (let i = 0; i <= 6; i++) { const t = i / 6; l.ellipse(45 + 6 * t, 43 - 8 * t, 5, 5, C.scale) }
      l.ellipse(54, 30, 7.5, 6.5, C.scale)
      l.ellipse(60, 33, 3.5, 3, C.scale) // bico
      l.shade(C.scale, C.scaleLight, null, { k: 2 })
      // manchas vermelho-alaranjadas, poucas e bem marcadas
      l.ellipse(52, 25.5, 2.6, 1.6, C.jabutiOrange)
      l.ellipse(50, 32, 1.8, 1.6, C.jabutiRed)
      l.ellipse(46, 40, 1.6, 1.4, C.jabutiOrange)
      // boca em bico: linha com gancho na ponta
      l.line(55, 33, 61, 34, C.pupil); l.set(62, 33, C.pupil); l.set(62, 34, C.scaleLight)
      eye(l, 55, 28, P.eye, { ring: P.eye === 'closed' ? null : C.cream })
      if (P.glasses) glasses(l, 55, 28, 5)
      if (P.sweat) sweat(l, 46, 21)
    })
  return finish([legs, shell, tucked ? head : at(head, P.head), arm], P, withBadge)
}

/** Animais das mesas (mesma ordem de src/renderer/src/cerrado/cast.ts). */
export const ANIMAIS = {
  capivara,
  'arara-azul': araraAzul,
  'onca-pintada': oncaPintada,
  tucano,
  tamandua,
  'tatu-bola': tatuBola,
  coruja,
  'mico-leao-dourado': micoLeao,
  lontra,
  papagaio,
  jabuti
}

/** Todas as poses de um animal, já ampliadas para o quadro. */
/**
 * Ajustes de enquadramento por animal. O jabuti sobe no quadro para a cabeça ficar acima do
 * monitor da mesa (que cobre o canto direito do sprite); a base do casco fica atrás do tampo.
 */
const FIT = { jabuti: { lift: 9 } }

export function renderAnimal(name) {
  return fitAll(POSE_NAMES, ANIMAIS[name], FIT[name])
}

/** Poses do Mirante (pousado = trabalhando) e a folha de voo 128×64 na mesma escala. */
export function renderMirante() {
  const poses = fitAll(POSE_NAMES, sabiaPousado)
  const frames = fitAll(['up', 'down'], (f) => sabiaVoando(f === 'up'), { fixedScale: poses.scale * 0.95 })
  return { poses, voando: compose(128, 64, [[frames.up, 0, 0], [frames.down, 64, 0]]) }
}

/** Poleiro do Mirante: galho de ipê amarelo florido, 72×18, desenhado em 1:1. */
export function renderPoleiro() {
  return withTransform({ s: 1, dx: 0, dy: 0 }, () => {
    const branch = part((l) => {
      l.poly([[2, 9], [20, 7], [44, 8], [70, 6], [70, 9], [46, 11], [20, 11], [2, 12]], C.backDark)
      l.poly([[50, 9], [60, 13], [64, 16], [61, 16], [56, 13], [48, 11]], C.backDark)
      l.shade(C.backDark, C.back, C.wingDark, { k: 1, lx: 0, ly: -1 })
    }, { tidy: false, w: 72, h: 18 })
    const flowers = part((l) => {
      for (const [x, y, r] of [[6, 6, 3.2], [11, 4, 2.6], [64, 4, 3.2], [69, 6, 2.4], [58, 3, 2.4], [62, 14, 2.2]]) l.ellipse(x, y, r, r, C.goldLight)
      l.shade(C.goldLight, C.cream, C.gold, { k: 1 })
      for (const [x, y] of [[6, 6], [64, 4], [11, 4]]) l.px(x, y, C.goldDark)
    }, { w: 72, h: 18 })
    return compose(72, 18, [branch, flowers])
  })
}

export { Layer }
