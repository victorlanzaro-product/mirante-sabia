/**
 * Onde fica cada coisa na floresta. Função pura: só depende do tamanho do palco.
 * As caixas têm o tamanho máximo do conteúdo (balão, mesa e placa com duas linhas), então a cena
 * não muda de lugar quando um texto cresce ou encolhe.
 */
export interface Caixa { x: number; y: number; w: number; h: number }

/** Eixo curvo que liga as clareiras. `y` é a altura no meio do palco; as pontas descem `queda`. */
export interface Via { cx: number; y: number; queda: number; alcance: number }

export interface PosicoesDaFloresta {
  /** Tamanho do desenho. Nunca menor que `PALCO_MINIMO`: abaixo dele a planta rola. */
  largura: number
  altura: number
  /** Palco grande: marcos maiores e mais respiro. */
  amplo: boolean
  via: Via
  /** Oito lugares, na ordem das mesas: quatro em cima e quatro embaixo, da esquerda para a direita. */
  clareiras: Caixa[]
  mirante: Caixa
  /** Convite "converse com o Mirante", abaixo dele quando o time está parado. */
  convite: Caixa
  congresso: Caixa
  catedral: Caixa
  /** Faixa máxima da paginação "Clareira 1, 2…". */
  paginacao: Caixa
}

export const LUGARES_POR_CLAREIRA = 8
export const PALCO_MINIMO = { w: 940, h: 508 } as const
/** Balão (20) + mesa (112) + placa com nome e duas linhas (62). */
export const CAIXA_DO_LUGAR = { w: 176, h: 194 } as const
/** Balão, poleiro (80) e placa com nome e duas linhas. */
export const ALTURA_DO_MIRANTE = 160

const meio = (cx: number, y: number, w: number, h: number): Caixa => ({ x: Math.round(cx - w / 2), y: Math.round(y), w, h })

export function alturaDaVia(via: Via, x: number): number {
  return via.y + via.queda * (Math.abs(x - via.cx) / via.alcance) ** 1.6
}

export function posicoesDaFloresta(larguraDoPalco: number, alturaDoPalco: number): PosicoesDaFloresta {
  const largura = Math.max(PALCO_MINIMO.w, Math.floor(larguraDoPalco) || 0)
  const altura = Math.max(PALCO_MINIMO.h, Math.floor(alturaDoPalco) || 0)
  const amplo = largura >= 1200 && altura >= 684
  const cx = largura / 2
  const { w, h } = CAIXA_DO_LUGAR

  const perto = Math.max(largura * 0.19, 190)
  const longe = Math.max(largura * 0.37, perto + 184)
  const sobra = altura - (amplo ? 761 : 561)
  const y = amplo ? 330 + Math.max(0, sobra / 2) : Math.max(210, 228 + sobra / 2)
  const via: Via = { cx, y, queda: amplo ? 64 : 34, alcance: longe }

  const recuo = amplo ? 34 : 22
  const colunas = [-longe, -perto, perto, longe]
  const clareiras = [0, 1].flatMap((fileira) => colunas.map((dx) => {
    const naVia = alturaDaVia(via, cx + dx)
    return meio(cx + dx, fileira === 0 ? naVia - recuo - h : naVia + recuo, w, h)
  }))

  const mirante = meio(cx, y - (amplo ? 50 : 28), amplo ? 240 : 176, ALTURA_DO_MIRANTE)
  const convite = meio(cx, mirante.y + mirante.h + 10, amplo ? 260 : 196, 84)

  const topo = amplo ? 28 + Math.max(0, sobra / 4) : Math.max(4, 8 + sobra / 4)
  const congresso = amplo ? meio(cx, topo, 160, 142) : meio(cx, topo, 128, 112)
  const catedralW = amplo ? 84 : 60
  const catedralH = amplo ? 80 : 56
  const livre = perto - w / 2 - 6 - catedralW / 2
  const base = Math.min(congresso.y + congresso.h + (amplo ? 104 : 70), mirante.y - 6)
  const catedral = meio(cx + Math.min(amplo ? 98 : 72, livre), base - catedralH, catedralW, catedralH)

  const paginacao = meio(cx, altura - 40 - (altura < 520 ? 6 : 12), Math.min(largura - 32, 760), 40)
  return { largura, altura, amplo, via, clareiras, mirante, convite, congresso, catedral, paginacao }
}

/** Todas as caixas que não podem se tocar, com nome para mensagens de erro. */
export function caixasDaFloresta(p: PosicoesDaFloresta): Array<[string, Caixa]> {
  return [
    ...p.clareiras.map((caixa, i): [string, Caixa] => [`clareira ${i + 1}`, caixa]),
    ['mirante', p.mirante], ['convite', p.convite], ['congresso', p.congresso], ['catedral', p.catedral], ['paginação', p.paginacao]
  ]
}

/** Pronto para o `style` de um elemento posicionado. */
export function estiloDaCaixa(caixa: Caixa): { left: number; top: number; width: number; height: number } {
  return { left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h }
}

/** Rolagem que deixa a caixa inteira à vista. Se ela já está, a planta não se mexe; senão, vai para o meio. */
export function rolagemPara(caixa: Caixa, vista: { left: number; top: number; w: number; h: number }, planta: { largura: number; altura: number }): { left: number; top: number } {
  const eixo = (inicio: number, tamanho: number, atual: number, visivel: number, total: number) => {
    if (inicio >= atual && inicio + tamanho <= atual + visivel) return atual
    return Math.round(Math.max(0, Math.min(total - visivel, inicio + tamanho / 2 - visivel / 2)))
  }
  return { left: eixo(caixa.x, caixa.w, vista.left, vista.w, planta.largura), top: eixo(caixa.y, caixa.h, vista.top, vista.h, planta.altura) }
}
