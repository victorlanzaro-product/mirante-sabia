/**
 * Decisões da fronteira do Electron, extraídas para testes de comportamento.
 * A janela continua aplicando estes predicados em `index.ts`.
 */

const CLIPBOARD_PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write'])

export function rendererDevOrigin(isDev: boolean, rendererUrl: string | undefined): string | undefined {
  if (!isDev || !rendererUrl) return undefined
  try {
    return new URL(rendererUrl).origin
  } catch {
    return undefined
  }
}

export function isAllowedAppNavigation(
  targetUrl: string,
  options: { allowedDevOrigin?: string; rendererIndexPathname: string }
): boolean {
  try {
    const parsed = new URL(targetUrl)
    if (options.allowedDevOrigin && parsed.origin === options.allowedDevOrigin) return true
    if (parsed.protocol === 'file:' && parsed.host === '' && parsed.pathname === options.rendererIndexPathname) return true
    return false
  } catch {
    return false
  }
}

export function isAppRendererUrl(
  requestingUrl: string | undefined,
  options: { allowedDevOrigin?: string; rendererIndexPathname?: string } = {}
): boolean {
  if (!requestingUrl) return false
  try {
    const parsed = new URL(requestingUrl)
    if (options.allowedDevOrigin && parsed.origin === options.allowedDevOrigin) return true
    return Boolean(
      options.rendererIndexPathname &&
      parsed.protocol === 'file:' &&
      parsed.host === '' &&
      parsed.pathname === options.rendererIndexPathname
    )
  } catch {
    return false
  }
}

export function isAllowedSessionPermission(
  permission: string,
  requestingUrl: string | undefined,
  options: { allowedDevOrigin?: string; rendererIndexPathname?: string } = {}
): boolean {
  if (!CLIPBOARD_PERMISSIONS.has(permission)) return false
  return isAppRendererUrl(requestingUrl, options)
}

export function windowOpenAction(): { action: 'deny' } {
  return { action: 'deny' }
}
