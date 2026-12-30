import { useState } from 'react'
import type { ProjectInspection } from '../../../shared/bridge'
import { GIT_INSTALL_COMMAND, GIT_WINDOWS_DOWNLOAD_URL } from '../../../shared/git-missing'
import { detectHostPlatform, isWindowsHost } from '../../../shared/host-platform'
import { useTexts } from '../idiomas/useTexts'
import { Button } from '../ui'
import { CommandLine } from './CommandLine'
import './git-missing.css'

/** Falta o Git no computador: outra pasta não resolve, então a saída é instalar e conferir de novo. */
export function GitMissingNotice({ onFound, platform = detectHostPlatform() }: { onFound: (inspection: ProjectInspection) => void; platform?: string }) {
  const t = useTexts().git
  const windows = isWindowsHost(platform)
  const [state, setState] = useState<'idle' | 'checking' | 'still'>('idle')
  const recheck = async () => {
    setState('checking')
    const inspection = await window.mirante?.projects.inspect().catch(() => undefined)
    if (inspection && !inspection.gitMissing) onFound(inspection)
    setState(inspection && !inspection.gitMissing ? 'idle' : 'still')
  }
  return <div className="git-missing">
    <p role="alert">{windows ? t.missingWindows : t.missing}</p>
    {windows
      ? <p><a href={GIT_WINDOWS_DOWNLOAD_URL} target="_blank" rel="noreferrer">{t.downloadWindows}</a> <code>{GIT_WINDOWS_DOWNLOAD_URL}</code></p>
      : <CommandLine command={GIT_INSTALL_COMMAND} />}
    <p>{windows ? t.afterWindows : t.after}</p>
    <Button variant="primary" disabled={state === 'checking'} onClick={() => void recheck()}>{state === 'checking' ? t.checking : t.recheck}</Button>
    <p role="status">{state === 'still' ? t.still : ''}</p>
  </div>
}
