/** Tokens de cor da casca (ADE e escritório "Lobinhos do Eixo"). Fonte única: CSS e cena leem daqui. */
export const palette = {
  bg: '#10182b',
  surface: '#19233a',
  surfaceRaised: '#202b40',
  line: '#344058',
  text: '#f5f7fc',
  textMuted: '#c1d0e6',
  focus: '#ffd181',
  primary: '#00846c',
  onPrimary: '#ffffff',
  demo: '#ffd181',
  stateWorking: '#86e5cc',
  stateNeedsYou: '#ffd181',
  stateBlocked: '#ff9db4',
  stateIdle: '#c1d0e6'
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

/** Variáveis CSS geradas dos tokens, para a folha de estilo não ter cores soltas. */
export const paletteCssVariables = Object.fromEntries(
  Object.entries(palette).map(([token, value]) => [`--ade-${token.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())}`, value])
) as Record<string, string>
