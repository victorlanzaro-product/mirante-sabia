/**
 * Tokens visuais do Mirante (paleta Cerrado ao Entardecer). Fonte única: `tokens.css`, a ADE e a cena leem daqui.
 *
 * Três camadas:
 * 1. `primitives`: as cores cruas, com nome de matiz e degrau. Ninguém fora deste arquivo deve usá-las direto.
 * 2. `semanticColors`, `typography`, `radii`: o papel de cada valor (fundo, texto, estado...). É isto que o CSS consome.
 * 3. `palette`: os tokens legados da ADE (`--ade-*`), mantidos com os mesmos valores até a migração por área.
 */
export const primitives = {
  night900: '#10182b',
  night800: '#19233a',
  /** Elevado da paleta Cerrado. A ADE ainda usa `night750` como elevado (legado). */
  night700: '#293750',
  night750: '#202b40',
  night600: '#344058',
  mint300: '#86e5cc',
  amber200: '#ffd181',
  rose300: '#ff9db4',
  /** Violeta de "em revisão": matiz ~254°, longe do rosa de bloqueio (346°) e do cinza-azul ocioso. 6,88:1 sobre night800. */
  violet300: '#b89cff',
  snow50: '#f5f7fc',
  slate200: '#c1d0e6',
  teal700: '#00846c',
  white: '#ffffff'
} as const

/**
 * Fundo tingido de cada estado: a cor do estado a 14% sobre `night800` (mistura sRGB, arredondada).
 * Fica escrito em hex para o teste de contraste e o `tokens.css` compararem valores exatos.
 */
const stateTints = {
  running: '#283e4e',
  review: '#2f3456',
  needsYou: '#393b44',
  blocked: '#39344b',
  idle: '#313b52'
} as const

export const semanticColors = {
  bg: primitives.night900,
  surface: primitives.night800,
  surfaceRaised: primitives.night700,
  border: primitives.night600,
  text: primitives.snow50,
  textMuted: primitives.slate200,
  focus: primitives.amber200,
  actionPrimary: primitives.teal700,
  onActionPrimary: primitives.white,
  stateRunning: primitives.mint300,
  stateRunningBg: stateTints.running,
  stateRunningBorder: primitives.mint300,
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

/** Tokens de cor da casca (ADE e escritório "Lobinhos do Eixo"), viram `--ade-*`. Valores congelados até a migração. */
export const palette = {
  bg: primitives.night900,
  surface: primitives.night800,
  surfaceRaised: primitives.night750,
  line: primitives.night600,
  text: primitives.snow50,
  textMuted: primitives.slate200,
  focus: primitives.amber200,
  primary: primitives.teal700,
  onPrimary: primitives.white,
  demo: primitives.amber200,
  stateWorking: primitives.mint300,
  stateNeedsYou: primitives.amber200,
  stateBlocked: primitives.rose300,
  stateIdle: primitives.slate200
} as const

export type PaletteToken = keyof typeof palette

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

/** Variáveis CSS geradas dos tokens, para a folha de estilo não ter cores soltas. */
export const paletteCssVariables = Object.fromEntries(prefixed('ade-', palette)) as Record<string, string>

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
