/** Plataforma do processo (Main/testes) ou do navegador (renderer sem `process`). */
export function detectHostPlatform(): string {
  const proc = (globalThis as { process?: { platform?: string } }).process
  if (proc?.platform) return proc.platform
  const nav = (globalThis as { navigator?: { platform?: string; userAgent?: string } }).navigator
  if (nav) {
    if (/Win/i.test(nav.platform ?? '') || /Windows/i.test(nav.userAgent ?? '')) return 'win32'
    if (/Mac/i.test(nav.platform ?? '') || /Mac OS/i.test(nav.userAgent ?? '')) return 'darwin'
  }
  return 'linux'
}

export const isWindowsHost = (platform = detectHostPlatform()): boolean => platform === 'win32'
