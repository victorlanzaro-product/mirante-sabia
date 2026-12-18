// Elenco do Escritório desenhado em código: o Mirante (sabiá-laranjeira) e os 11 animais do squad.
// Todos usam a mesma paleta viva da marca original, o mesmo contorno #1e1624,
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
    if (P.raise) {
      l.ellipse(raised[0] - 3, raised[1] + 5, ry, 8, col, 35)
      l.ellipse(raised[0], raised[1], ry + 0.5, rx, col)
    } else if (P.droop) l.ellipse(rest[0] - 4, rest[1] + 3, ry, rx - 1, col)
    else {
      l.ellipse(rest[0] - 4, rest[1] - 3 + Math.max(0, P.body), ry, 6, col, -40)
      l.ellipse(rest[0], rest[1] + Math.max(0, P.body), rx, ry, col)
    }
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

// O crescente creme e o reflexo no alto da pupila repetem o olhar da marca.
function olhar(l, x, y, P, aro = C.gold, raio = 4) {
  const tinta = '#090f21'
  const r = raio + (P.eye === 'wide' ? 0.8 : 0)
  if (P.eye === 'closed') {
    if (aro === C.tamarinIris || aro === C.gold && raio > 4) l.ellipse(x, y + 1, 4, 3, aro)
    for (const d of [0, 1]) {
      l.line(x - 3, y + d, x - 1, y + 2 + d, tinta)
      l.line(x - 1, y + 2 + d, x + 1, y + 2 + d, tinta)
      l.line(x + 1, y + 2 + d, x + 3, y + d, tinta)
    }
    return
  }
  l.ellipse(x, y, r + 1, r + 1, aro)
  l.ellipse(x, y, r, r, tinta)
  l.ellipse(x, y + 0.4, r - 0.7, r - 0.6, C.cream)
  l.ellipse(x + 0.9, y, r - 1, r - 0.8, tinta)
  l.rect(x + 1, y - 2, 1.6, 1.6, C.white)
  if (P.eye === 'worried') l.line(x - r, y - r, x + 1, y - r - 2, tinta)
  if (P.glasses) {
    const a = r + 1.7
    for (let i = 0; i < 48; i++) {
      const angle = i * Math.PI / 24
      l.set(x + a * Math.cos(angle), y + a * Math.sin(angle), tinta)
    }
    l.line(x - a, y, x - a - 3, y - 1, tinta)
    l.line(x - 3, y - r, x - 1, y - r - 1, C.white)
  }
}

// Penas sobrepostas, com uma faixa curva de luz como na asa do sabiá.
function plumagem(P, x, y, base, sombra, luz, faixa, ombro) {
  return part((l) => {
    const d = P.droop ? 4 : 0
    const pontos = (pts, cor) => l.poly(pts.map(([u, v]) => [x + u, y + v + d]), cor)
    if (P.raise) {
      pontos([[-13,-21],[-7,-18],[5,-6],[8,2],[5,9],[-3,10],[-12,1],[-15,-9],[-12,-7]], base)
      pontos([[-13,-20],[-7,-16],[5,-4],[-4,-9]], luz)
      pontos([[-14,-8],[-6,1],[5,6],[0,10],[-9,5]], sombra)
      pontos([[-11,-13],[-5,-5],[4,0],[-3,-1],[-9,-7]], faixa)
    } else {
      const ponta = P.droop ? -4 : -14
      l.ellipse(x, y + d, 8, 9, base, 32)
      pontos([[-7,-4],[8,1],[5,9],[ponta,17],[ponta+1,10]], base)
      pontos([[-7,-4],[-4,-9],[3,-9],[6,-6],[0,-7]], luz)
      pontos([[7,0],[5,9],[ponta,17],[-2,9]], sombra)
      pontos([[5,-4],[2,2],[-4,6],[ponta,11],[-6,4],[0,1]], faixa)
      l.line(x - 3, y + 10 + d, x + 2, y + 7 + d, luz)
    }
    if (ombro) l.ellipse(x + 1, y + d - (P.raise ? 0 : 6), 4, 2.5, ombro, -15)
  })
}

function pesDeAve(x) {
  return part((l) => {
    for (const a of [x, x + 8]) {
      l.rect(a, 55, 3, 6, C.leg)
      l.rect(a - 1, 60, 7, 2, C.goldDark)
      l.line(a, 60, a + 3, 60, C.creamDark)
    }
  })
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
  const head = part((l) => {
    l.ellipse(38, 14, 5, 6, C.capiDark)
    l.ellipse(30, 25, 16, 15, C.capi)
    l.ellipse(44, 27, 13, 12, C.capi)
    l.rect(29, 16, 20, 22, C.capi)
    l.ellipse(20, 14, 5, 6, C.capi)
    l.shade(C.capi, C.capiLight, C.capiDark, { k: 3 })
    l.ellipse(20, 14, 3, 3.5, C.capiDeep)
    l.ellipse(21, 15, 2, 2, C.nose)
    l.ellipse(49, 28, 9, 10, C.capiDark)
    l.ellipse(51, 24, 7, 6, C.capiDeep)
    l.ellipse(54, 22, 2, 1.5, C.pupil)
    l.line(48, 20, 51, 20, C.capiLight)
    l.line(47, 31, 50, 33, C.pupil).line(50, 33, 56, 32, C.pupil)
    l.ellipse(29, 29, 4, 1.5, C.blush)
    for (const x of [21, 25, 29]) l.line(x, 34, x + 2, 35, C.capiLight)
    olhar(l, 36, 22, P, C.capiLight, 4.5)
    if (P.sweat) sweat(l, 23, 20)
  })
  return finish([body, hind, at(head, P.head), arm], P, withBadge)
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
  const wing = plumagem(P, 22, 40 + b, C.blueDark, '#142d72', C.blue, '#79ead5')
  const head = part((l) => {
    l.ellipse(34, 20, 15, 14, C.blue)
    l.poly([[19,7],[35,10],[24,17],[16,13],[23,13]], C.blue)
    l.shade(C.blue, C.blueLight, C.blueDark, { k: 3 })
    l.ellipse(42, 28, 6, 3, C.gold, -20)
    l.line(24, 23, 29, 25, C.blueEdge).line(25, 26, 30, 28, C.blueLight)
    olhar(l, 37, 18, P, C.goldLight, 4.6)
    if (P.sweat) sweat(l, 24, 13)
  })
  const beak = part((l) => {
    l.ellipse(48, 27, 5, 5, C.coalDark)
    l.poly([[44,14],[50,13],[56,16],[59,21],[59,27],[56,32],[53,34],[54,28],[50,24],[44,23]], C.beakInk)
    l.poly([[45,15],[51,14],[56,18],[58,23],[53,19],[45,18]], C.beakInkLight)
    l.line(46, 15, 50, 15, C.blueEdge)
    l.line(44, 24, 50, 25, C.goldLight)
  })
  return finish([tail, pesDeAve(27), body, wing, at(head, P.head), at(beak, P.head)], P, withBadge)
}

// ---------------------------------------------------------------- Onça-pintada

function rosette(l, x, y) {
  l.ellipse(x + 1, y, 2.4, 2.2, C.rosette)
  l.rect(x, y - 1, 2, 2, C.jagDark)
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
    for (const x of [23, 44]) {
      l.ellipse(x, 12, 6, 6, C.rosette)
      l.ellipse(x, 12, 4, 4, C.jagLight)
      l.ellipse(x, 12, 3, 3, C.nose)
    }
    l.ellipse(34, 24, 17, 15, C.jag)
    l.shade(C.jag, C.jagLight, C.jagDark, { k: 3 })
    l.ellipse(44, 31, 11, 7, C.cream)
    l.ellipse(51, 27, 4, 2.5, C.rosette)
    l.line(49, 26, 52, 26, C.nose)
    l.line(51, 28, 51, 32, C.rosette)
    l.line(46, 32, 48, 33, C.rosette).line(48, 33, 53, 32, C.rosette)
    for (const [x, y] of [[23,19],[27,25],[31,13],[21,29],[26,34]]) rosette(l, x, y)
    for (const x of [39,42,45]) l.set(x, 30 + x % 2, C.streak)
    l.line(32, 31, 39, 32, C.streak).line(33, 35, 39, 33, C.streak)
    olhar(l, 40, 21, P, C.jagLight, 5)
    if (P.sweat) sweat(l, 26, 14)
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
  const wing = plumagem(P, 19, 41 + b, C.coal, C.coalDark, C.coalLight, '#75dace')
  const head = part((l) => {
    l.ellipse(27, 21, 14, 14, C.coal)
    l.shade(C.coal, C.coalLight, C.coalDark, { k: 3 })
    l.clip(t => t.ellipse(35, 31, 14, 9, C.cream))
    l.ellipse(30, 19, 7, 7, C.gold)
    olhar(l, 30, 19, P, C.sky, 4.5)
    if (P.sweat) sweat(l, 19, 14)
  })
  const beak = part((l) => {
    l.poly([[37,13],[46,9],[54,10],[59,13],[61,18],[60,24],[55,28],[38,29]], C.orange)
    l.clip(t => {
      t.ellipse(47, 12, 14, 7, C.gold)
      t.ellipse(60, 21, 5, 7, C.coal)
      t.poly([[37,22],[56,23],[54,29],[37,30]], C.orangeDark)
    })
    l.line(39, 22, 55, 23, C.streak)
    l.line(40, 14, 46, 12, C.cream).line(46, 12, 51, 12, C.cream)
  })
  return finish([tail, pesDeAve(27), body, wing, at(head, P.head), at(beak, P.head)], P, withBadge)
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
    l.ellipse(14, 34 + lie, 10, 17, C.antTail, -24)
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
    l.ellipse(36, 23, 10, 9, C.ant)
    l.ellipse(29, 17, 4, 4, C.ant)
    const [tx, ty] = anteaterSnout(l, 42, 23, 16, C.ant)
    l.shade(C.ant, C.antLight, C.antDark, { k: 2 })
    l.ellipse(29, 17, 2.5, 2.5, C.antTailDark)
    l.ellipse(29, 18, 1.5, 1.5, C.nose)
    l.poly([[27,23],[40,19],[49,23],[40,24],[30,27]], C.cream)
    l.line(44, 23, 50, 25, C.antTailDark)
    l.ellipse(tx, ty, 2, 1.8, C.pupil)
    l.set(tx, ty - 1, C.cream)
    olhar(l, 38, 22, P, C.antTailDark, 3.6)
    if (P.sweat) sweat(l, 31, 20)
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
      l.ellipse(41, 51, 7, 7, C.shellDark)
      l.ellipse(42, 52, 6, 5, C.skin)
      l.ellipse(37, 48, 2, 3, C.nose, -25)
      olhar(l, 42, 50, P)
      l.ellipse(47, 54, 2, 1.5, C.capiDeep)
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
    l.ellipse(45, 33, 11, 10, C.skin)
    l.ellipse(38, 24, 4, 8, C.skin, -22)
    l.ellipse(45, 22, 3, 7, C.skin, 8)
    l.poly([[48,28],[59,35],[59,39],[49,43]], C.skin)
    l.shade(C.skin, C.creamDark, C.skinDark, { k: 2 })
    l.ellipse(38, 23, 2, 5, C.nose, -22)
    l.ellipse(45, 21, 1.5, 4, C.nose, 8)
    l.poly([[36,29],[42,24],[50,24],[55,29],[45,27]], C.shell)
    l.line(42, 25, 49, 25, C.shellLight)
    l.ellipse(58, 36, 2.5, 2, C.capiDeep)
    l.line(52, 39, 54, 40, C.streak).line(54, 40, 57, 39, C.streak)
    l.ellipse(41, 38, 3, 1, C.blush)
    olhar(l, 47, 33, P, C.shellDark, 3.8)
    if (P.sweat) sweat(l, 38, 30)
  })
  return finish([legs, shell, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Coruja-buraqueira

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
  const wing = plumagem(P, 20, 40 + b + crouch, C.owl, C.owlDark, C.owlLight, C.creamDark)
  const head = part((l) => {
    const c = crouch
    l.ellipse(32, 21 + c, 18, 14, C.owl)
    l.shade(C.owl, C.owlLight, C.owlDark, { k: 3 })
    for (const x of [21, 26, 31, 36, 41]) l.rect(x, 11 + c + (x % 2) * 2, 2, 1, C.cream)
    for (const x of [26, 40]) {
      l.ellipse(x, 23 + c, 8.5, 9, C.cream)
      l.ellipse(x, 22 + c, 7, 7, C.owlDark)
      olhar(l, x, 22 + c, P, C.gold, 4.8)
    }
    l.poly([[17,13+c],[24,13+c],[33,17+c],[42,13+c],[49,13+c],[33,20+c]], C.cream)
    l.poly([[30,26+c],[36,26+c],[33,32+c]], C.goldDark)
    l.line(31, 26 + c, 34, 26 + c, C.goldLight)
    if (P.sweat) sweat(l, 17, 17 + c)
  })
  return finish([legs, body, wing, at(head, P.head)], P, withBadge)
}

// ---------------------------------------------------------------- Mico-leão-dourado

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
  const head = part((l) => {
    l.ellipse(35, 21, 17, 16, C.mane)
    for (const [x, y, a] of [[23,12,40],[20,21,20],[22,30,-30],[29,35,-60],[38,36,70],[46,31,45],[49,22,-10],[44,12,-50],[33,8,5]]) {
      l.ellipse(x, y, 7, 4, C.mane, a)
    }
    l.shade(C.mane, C.maneLight, C.maneDark, { k: 3 })
    l.ellipse(38, 23, 12, 12, C.maneDark)
    l.ellipse(38, 23, 11, 10, C.face)
    l.ellipse(39, 28, 5, 4, C.faceLight)
    l.rect(38, 26, 3, 2, C.pupil)
    l.line(37, 29, 39, 30, C.pupil).line(39, 30, 41, 29, C.pupil)
    for (const x of [33, 43]) olhar(l, x, 21, P, C.tamarinIris, 3.5)
    for (const y of [20, 25, 30]) l.line(19 + y - 20, y, 23 + y - 20, y - 3, C.maneLight)
    if (P.sweat) sweat(l, 23, 13)
  })
  return finish([tail, body, at(head, P.head), arm], P, withBadge)
}

// ---------------------------------------------------------------- Lontra

function lontra(pose, withBadge) {
  const P = POSES[pose]
  const b = P.body
  const tail = part((l) => {
    l.poly([[22, 56], [8, 62], [2, 60], [12, 55], [20, 48]], C.otter)
    l.shade(C.otter, C.otterLight, C.otterDark, { k: 1 })
  })
  // corpo comprido e liso, em pé
  const body = part((l) => {
    l.ellipse(29, 44 + b, 14, 18 - b / 2, C.otter)
    l.rect(17, 52 + b, 24, 10 - b, C.otter)
    l.clip((t) => t.ellipse(35, 40 + b, 7, 14, C.otterCream))
    l.shade(C.otter, C.otterLight, C.otterDark, { k: 3 })
  })
  const arm = paw(P, C.otterDark, C.otter, C.pupil, [40, 50], [44, 32], { rx: 4, ry: 3 })
  const head = part((l) => {
    l.ellipse(34, 22, 16, 13, C.otter)
    l.ellipse(23, 14, 5, 5, C.otter)
    l.shade(C.otter, C.otterLight, C.otterDark, { k: 3 })
    l.ellipse(23, 14, 3, 3, C.otterDark)
    l.ellipse(23, 15, 2, 1.5, C.nose)
    l.ellipse(40, 30, 14, 7, C.otterCream)
    l.ellipse(48, 28, 7, 5, C.cream)
    l.ellipse(51, 24, 4, 3, C.pupil)
    l.line(49, 23, 51, 23, C.white)
    l.line(50, 26, 50, 30, C.otterDark)
    l.line(46, 30, 48, 31, C.otterDark).line(48, 31, 53, 30, C.otterDark)
    for (const y of [26,30,34]) l.line(27, y, 38, 29 + (y - 26) / 2, C.otterDark)
    for (const y of [27,31]) l.line(53, 29, 58, y, C.otterDark)
    olhar(l, 38, 19, P, C.otterLight, 4.5)
    if (P.sweat) sweat(l, 27, 17)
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
  const wing = plumagem(P, 22, 41 + b, C.greenDark, '#145665', C.greenLight, C.blueEdge, C.red)
  const head = part((l) => {
    l.ellipse(34, 21, 15, 15, C.green)
    l.shade(C.green, C.greenLight, C.greenDark, { k: 3 })
    l.clip(t => {
      t.ellipse(40, 20, 10, 11, C.goldLight)
      t.ellipse(38, 8, 13, 6, C.parrotBlue)
      t.ellipse(35, 7, 10, 4, '#79ead5')
    })
    l.poly([[25,23],[38,28],[32,30]], C.gold)
    olhar(l, 38, 20, P, C.cream, 4.6)
    if (P.sweat) sweat(l, 25, 14)
  })
  const beak = part((l) => {
    l.ellipse(48, 27, 4, 4, C.coalDark)
    l.poly([[45,16],[51,15],[56,19],[57,24],[53,30],[52,25],[45,23]], C.parrotBeak)
    l.poly([[45,17],[51,16],[55,20],[49,19],[45,20]], C.beakInkLight)
    l.line(47, 17, 50, 17, C.creamDark)
  })
  return finish([tail, pesDeAve(27), body, wing, at(head, P.head), at(beak, P.head)], P, withBadge)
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
  // Casco alto com escudos hexagonais e centros dourados.
  const shell = part((l) => {
    l.ellipse(27, 44 + b, 21, 16 - b / 2, C.carapace)
    l.rect(6, 48 + b, 42, 8, C.carapace)
    for (const [x, y] of [[18, 38], [28, 34], [38, 40], [13, 48], [24, 46], [34, 50], [43, 50]]) {
      l.poly([[x - 5, y - 3 + b], [x, y - 5 + b], [x + 5, y - 3 + b], [x + 5, y + 2 + b], [x, y + 5 + b], [x - 5, y + 2 + b]], C.antTailDark)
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
      l.ellipse(48, 47, 2, 1, C.jabutiOrange)
      l.ellipse(49, 50, 4, 2, C.creamDark)
      olhar(l, 49, 49, P)
    })
    : part((l) => {
      // pescoço curto e grosso saindo da borda do casco, cabeça um pouco à frente e para cima
      for (let i = 0; i <= 6; i++) { const t = i / 6; l.ellipse(45 + 6 * t, 43 - 8 * t, 5, 5, C.scale) }
      l.ellipse(51, 29, 10, 9, C.scale)
      l.ellipse(57, 32, 5, 4, C.scaleLight)
      l.shade(C.scale, C.scaleLight, null, { k: 2 })
      l.ellipse(49, 23, 3, 2, C.jabutiOrange)
      l.ellipse(45, 29, 2, 2, C.jabutiRed)
      l.ellipse(47, 34, 2, 1.5, C.jabutiOrange)
      l.ellipse(46, 40, 1.6, 1.4, C.jabutiOrange)
      l.line(53, 33, 56, 34, C.pupil).line(56, 34, 61, 32, C.pupil)
      l.set(60, 30, C.pupil)
      olhar(l, 53, 28, P, C.gold, 3.8)
      if (P.sweat) sweat(l, 44, 22)
    })
  // O pescoço comprido precisa de espaço para o bico e para o selo de espera.
  const deslocamento = P.raise ? [-4, 0] : [P.head[0] - 3, P.head[1]]
  return finish([legs, shell, tucked ? head : at(head, deslocamento), arm], P, withBadge)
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
const FIT = { jabuti: { lift: 6 } }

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
