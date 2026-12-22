/**
 * Tokens visuais do Mirante (paleta Sóbria). Fonte única: `tokens.css`, a ADE e a cena leem daqui.
 *
 * Três camadas:
 * 1. `primitives`: as cores cruas, com nome de matiz e degrau. Ninguém fora deste arquivo deve usá-las direto.
 * 2. `semanticColors`, `typography`, `radii`: o papel de cada valor (fundo, texto, estado...). É isto que o CSS consome.
 * 3. `palette`: os tokens da ADE (`--ade-*`), derivados dos semânticos. Somem quando a ADE consumir `--color-*` direto.
 *
 * `usedPairs` lista os pares (frente, fundo) que as folhas realmente usam; `palette-contrast.test.ts` cobra AA de cada um.
 */
export const primitives = {
  night950: '#0d1424',
  night900: '#10182b',
  night800: '#141d31',
  night700: '#24304a',
  night600: '#2d3a55',
  /** Borda de controle: 4,01:1 sobre night700 e 5,12:1 sobre night800 (WCAG 1.4.11). */
  slate500: '#7f8fa8',
  mint300: '#86d9b4',
  /** Azul de "trabalhando": matiz ~211°, fora do verde da ação e do âmbar. 9,27:1 sobre night800. */
  blue300: '#8ec5ff',
  /** Só para "esperando você". */
  amber200: '#ffc65c',
  rose300: '#ff9db4',
  /** Violeta de "em revisão": matiz ~254°, longe do rosa de bloqueio (346°) e do cinza-azul ocioso. 7,39:1 sobre night800. */
  violet300: '#b89cff',
  snow50: '#f5f7fc',
  slate200: '#b4c2d9',
  /** O único verde de preenchimento: a ação principal. Branco sobre ele dá 5,32:1. */
  teal700: '#1f7a4d',
  white: '#ffffff'
} as const

/**
 * Fundo tingido de cada estado: a cor do estado a 14% sobre `night800` (mistura sRGB, arredondada).
 * Fica escrito em hex para o teste de contraste e o `tokens.css` compararem valores exatos.
 */
const stateTints = {
  running: '#25354e',
  review: '#2b2f4e',
  needsYou: '#353537',
  blocked: '#352f43',
  idle: '#2a3449'
} as const

export const semanticColors = {
  bg: primitives.night900,
  surface: primitives.night800,
  surfaceRaised: primitives.night700,
  /** Divisória decorativa (abaixo de 1,6:1): separa regiões, não identifica controle. */
  border: primitives.night600,
  /** Borda de controle (input, botão secundário, item selecionado): ≥ 3:1 sobre surface e surface-raised. */
  borderStrong: primitives.slate500,
  text: primitives.snow50,
  textMuted: primitives.slate200,
  /** Anel de foco: claro, para o âmbar ficar só com "esperando você". */
  focusRing: primitives.snow50,
  focus: primitives.snow50,
  /** Texto "ok" e linha `+` do diff; nunca preenchimento. */
  positive: primitives.mint300,
  /** Fundo de bloco de código e diff. */
  codeBg: primitives.night950,
  actionPrimary: primitives.teal700,
  onActionPrimary: primitives.white,
  /** Ação em forma de texto (link, botão de texto, contador de raia): verde claro, legível no escuro. */
  actionText: primitives.mint300,
  stateRunning: primitives.blue300,
  stateRunningBg: stateTints.running,
  stateRunningBorder: primitives.blue300,
  stateReview: primitives.violet300,
  stateReviewBg: stateTints.review,
  stateReviewBorder: primitives.violet300,
  stateNeedsYou: primitives.amber200,
  stateNeedsYouBg: stateTints.needsYou,
  stateNeedsYouBorder: primitives.amber200,
  stateBlocked: primitives.rose300,
  stateBlockedBg: stateTints.blocked,
  stateBlockedBorder: primitives.rose300,
  stateIdle: primitives.slate200,
  stateIdleBg: stateTints.idle,
  stateIdleBorder: primitives.slate200
} as const

export type SemanticColorToken = keyof typeof semanticColors

export const typography = {
  fontUi: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  fontMono: "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace",
  fontPixel: "'Press Start 2P', monospace",
  textXs: '12px',
  textSm: '13px',
  textMd: '14px',
  textLg: '15px'
} as const

export const radii = {
  radiusSm: '6px',
  radiusMd: '8px',
  radiusLg: '10px'
} as const

/** Tokens de cor da casca (ADE e escritório "Lobinhos do Eixo"), viram `--ade-*`. Cada um aponta para um semântico Cerrado. */
const paletteSources = {
  bg: 'bg',
  surface: 'surface',
  surfaceRaised: 'surfaceRaised',
  line: 'border',
  text: 'text',
  textMuted: 'textMuted',
  focus: 'focusRing',
  primary: 'actionPrimary',
  onPrimary: 'onActionPrimary',
  demo: 'textMuted',
  stateWorking: 'stateRunning',
  stateNeedsYou: 'stateNeedsYou',
  stateBlocked: 'stateBlocked',
  stateIdle: 'stateIdle'
} as const satisfies Record<string, SemanticColorToken>

export type PaletteToken = keyof typeof paletteSources

/** Valores do tema padrão, para quem precisa da cor em hex (terminal, testes). Não acompanham a troca de tema. */
export const palette = Object.fromEntries(
  Object.entries(paletteSources).map(([token, source]) => [token, semanticColors[source]])
) as Record<PaletteToken, string>

function channel(hex: string, offset: number): number {
  const value = parseInt(hex.slice(offset, offset + 2), 16) / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** Luminância relativa WCAG 2.x de uma cor `#rrggbb`. */
export function relativeLuminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)
}

/** Razão de contraste WCAG 2.x entre duas cores `#rrggbb`. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const kebab = (token: string) => token.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()).replace(/(\D)(\d)/, '$1-$2')

const prefixed = (prefix: string, tokens: Record<string, string>) =>
  Object.entries(tokens).map(([token, value]) => [`--${prefix}${kebab(token)}`, value] as const)

/**
 * Variáveis `--ade-*` para a folha de estilo não ter cores soltas. Cada uma aponta para o `--color-*` de origem, sem copiar
 * o valor: postas em `style`, ficariam presas ao tema escuro enquanto o resto da tela segue `data-theme`.
 */
export const paletteCssVariables = Object.fromEntries(prefixed('ade-', paletteSources)
  .map(([name, source]) => [name, `var(--color-${kebab(source)})`])) as Record<string, string>

/**
 * Contrato do `tokens.css`: cada variável que ele declara em `:root`, com o valor exato.
 * Primitivos viram `--cerrado-night-900`; semânticos, `--color-*`; tipografia e raios, `--font-*`, `--text-*`, `--radius-*`.
 */
export const tokenCssVariables = Object.fromEntries([
  ...prefixed('cerrado-', primitives),
  ...prefixed('color-', semanticColors),
  ...prefixed('', typography),
  ...prefixed('', radii)
]) as Record<string, string>

/** Tipo do par: texto normal pede 4,5:1; borda de controle, anel de foco e preenchimento de botão pedem 3:1 (WCAG 1.4.11). */
export type ContrastKind = 'text' | 'ui'

export interface UsedPair {
  fg: SemanticColorToken
  bg: SemanticColorToken
  kind: ContrastKind
  /** Onde o par aparece nas folhas (para quem for mexer saber o que quebra). */
  where: string
}

const grounds = ['bg', 'surface', 'surfaceRaised'] as const satisfies readonly SemanticColorToken[]
const onEveryGround = (fg: SemanticColorToken, kind: ContrastKind, where: string): UsedPair[] =>
  grounds.map((bg) => ({ fg, bg, kind, where }))

/**
 * Pares (frente, fundo) que as folhas usam de fato depois do 5b. Os `--natural-*` e `--ade-*` são aliases destes
 * semânticos, então cada `color`/`border`/`outline` das folhas cai num destes pares.
 */
export const usedPairs: readonly UsedPair[] = [
  ...onEveryGround('text', 'text', 'títulos, corpo, inputs (--natural-ink, --ade-text)'),
  ...onEveryGround('textMuted', 'text', 'rótulos, horários, dicas (--natural-muted, --ade-text-muted)'),
  ...onEveryGround('actionText', 'text', 'botão de texto, links, contadores de raia (--natural-blue)'),
  ...onEveryGround('stateRunning', 'text', 'em fluxo, trabalhando (--natural-sage-deep)'),
  ...onEveryGround('stateNeedsYou', 'text', 'esperando você, decisão (--natural-amber)'),
  ...onEveryGround('stateBlocked', 'text', 'bloqueio, erro, diff − (--natural-brick)'),
  ...onEveryGround('stateReview', 'text', 'revisando'),
  ...onEveryGround('stateIdle', 'text', 'ocioso'),
  { fg: 'text', bg: 'stateBlockedBg', kind: 'text', where: '.global-error' },
  { fg: 'text', bg: 'stateNeedsYouBg', kind: 'text', where: 'cartão "Próxima ação" com decisão, aviso de impacto do plano' },
  { fg: 'textMuted', bg: 'stateNeedsYouBg', kind: 'text', where: 'lista do aviso de impacto do plano' },
  { fg: 'text', bg: 'stateRunningBg', kind: 'text', where: 'opção selecionada (dependência, consultor)' },
  { fg: 'onActionPrimary', bg: 'actionPrimary', kind: 'text', where: 'botão primário' },
  ...onEveryGround('focus', 'ui', 'anel de foco (--color-focus)'),
  ...onEveryGround('focusRing', 'ui', 'anel de foco (--color-focus-ring, --ade-focus)'),
  { fg: 'focus', bg: 'actionPrimary', kind: 'ui', where: 'anel de foco em volta do botão primário' },
  ...onEveryGround('borderStrong', 'ui', 'borda de input, select, botão secundário, item selecionado'),
  { fg: 'actionPrimary', bg: 'bg', kind: 'ui', where: 'botão primário sobre o fundo' },
  { fg: 'actionPrimary', bg: 'surface', kind: 'ui', where: 'botão primário sobre painel' },
  { fg: 'text', bg: 'surfaceRaised', kind: 'ui', where: 'contorno do botão primário dentro do cartão elevado "Esperando você"' },
  { fg: 'stateNeedsYouBorder', bg: 'surfaceRaised', kind: 'ui', where: 'faixa lateral do cartão "Esperando você"' },
  { fg: 'positive', bg: 'codeBg', kind: 'text', where: 'linha + no bloco de código' },
  { fg: 'positive', bg: 'surface', kind: 'text', where: 'texto "ok"' },
  { fg: 'textMuted', bg: 'codeBg', kind: 'text', where: 'linhas de contexto no bloco de código' },
  // 5c · primitivos (ui/ui.css).
  { fg: 'textMuted', bg: 'surfaceRaised', kind: 'text', where: 'Button desabilitado: texto secundário sobre o elevado (sem opacidade)' },
  { fg: 'borderStrong', bg: 'surfaceRaised', kind: 'ui', where: 'Button desabilitado: borda que delimita o controle' },
  { fg: 'borderStrong', bg: 'bg', kind: 'ui', where: 'Button desabilitado sobre o fundo: borda forte contra a página' },
  { fg: 'actionText', bg: 'surface', kind: 'ui', where: 'Tabs: sublinhado menta da aba ativa sobre o cabeçalho' },
  { fg: 'actionText', bg: 'bg', kind: 'ui', where: 'Tabs: sublinhado menta da aba ativa sobre o fundo' },
  { fg: 'actionText', bg: 'surfaceRaised', kind: 'ui', where: 'Notice info: faixa lateral e ícone' },
  { fg: 'stateNeedsYou', bg: 'stateNeedsYouBg', kind: 'text', where: 'Notice atenção: ícone "!" sobre o fundo âmbar tingido' },
  { fg: 'stateBlocked', bg: 'stateBlockedBg', kind: 'text', where: 'Notice erro: ícone "⊘" sobre o fundo rosa tingido' },
  { fg: 'textMuted', bg: 'stateBlockedBg', kind: 'text', where: 'Notice erro: texto do corpo' },
  { fg: 'stateBlockedBorder', bg: 'bg', kind: 'ui', where: 'Field com erro: borda do controle sobre o fundo do input' },
  { fg: 'stateReview', bg: 'surfaceRaised', kind: 'text', where: 'StateBadge "Revisando" dentro do agente selecionado' }
]
