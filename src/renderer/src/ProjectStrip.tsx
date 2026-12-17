import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProjectSummary } from '../../shared/bridge'
import { LEGACY_PROJECT_ID } from '../../shared/domain'
import { projectError } from './ProjectPicker'
import { projectColor, projectMarkInk, projectMarkText, projectShortcutIndex, projectStatusText, shortcutLabel } from './project-strip-model'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/**
 * Faixa de projetos abertos, no estilo das abas de um navegador: um clique ou ⌘1–9 troca de projeto.
 * Projetos fora de foco seguem trabalhando; a faixa mostra quem precisa de você em cada um.
 */
export function ProjectStrip({ activeId, demo }: { activeId?: string; demo?: ProjectSummary[] }) {
  const api = typeof window === 'undefined' ? undefined : window.mirante?.projects
  const [listed, setOpen] = useState<ProjectSummary[]>([])
  const open = demo ?? listed
  const [notice, setNotice] = useState('')
  const [switching, setSwitching] = useState<string | null>(null)
  const lock = useRef(false)

  const refresh = useCallback(() => {
    if (!api) return
    void api.list().then((list) => { setOpen(list.open); setNotice('') }).catch(() => setNotice('Não foi possível listar os projetos.'))
  }, [api])

  useEffect(() => {
    if (demo || !api) return
    refresh()
    return api.onChanged(refresh)
  }, [api, demo, refresh])

  /** `work` devolve false quando nada mudou (ex.: seletor cancelado) e não há o que remontar. */
  const run = useCallback(async (projectId: string, work: () => Promise<boolean>) => {
    if (lock.current || demo || !api) return
    lock.current = true
    setSwitching(projectId)
    setNotice('')
    try {
      // O Main já trocou o foco; remontar descarta formulários e seleção do projeto anterior.
      if (await work()) { window.location.reload(); return }
    } catch (error) {
      setNotice(projectError(error))
    }
    lock.current = false
    setSwitching(null)
  }, [api, demo])

  const focus = useCallback((projectId: string) => {
    if (projectId === activeId) return
    void run(projectId, async () => { await api!.resume(projectId); return true })
  }, [activeId, api, run])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const index = projectShortcutIndex(event, isMac)
      if (index === undefined || !open[index]) return
      event.preventDefault()
      focus(open[index].project.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus, open])

  if (!open.length && !api) return null

  return <nav className="cz-projects" aria-label="Projetos abertos">
    <ul>
      {open.map((item, index) => {
        const { project } = item
        const active = project.id === activeId
        const shortcut = shortcutLabel(index, isMac)
        const status = projectStatusText(item)
        const name = project.id === LEGACY_PROJECT_ID ? `${project.name} (inicial)` : project.name
        return <li key={project.id} className={'cz-project-chip' + (active ? ' is-active' : '') + (item.needsYou ? ' needs-you' : '')}>
          <button type="button" className="cz-project-switch" aria-current={active ? 'page' : undefined}
            aria-keyshortcuts={shortcut?.replace('⌘', 'Meta+')} aria-label={`${name}: ${status}${shortcut ? `. Atalho ${shortcut}` : ''}`}
            title={[project.workspacePath, shortcut].filter(Boolean).join(' · ')} disabled={switching !== null} onClick={() => focus(project.id)}>
            <span className="cz-project-mark" style={{ background: projectColor(project.id, project.badgeColor), color: projectMarkInk(project.badgeColor) }} aria-hidden="true">{projectMarkText(project.name, project.shortCode)}</span>
            <span className="cz-project-name">{name}</span>
            {item.working > 0 && <span className="cz-project-working" aria-hidden="true" />}
            {item.needsYou > 0 && <span className="cz-project-badge" aria-hidden="true">{item.needsYou}</span>}
            {switching === project.id && <span className="sr-only">Abrindo…</span>}
          </button>
          {project.id !== LEGACY_PROJECT_ID && !demo && <button type="button" className="cz-project-close" aria-label={`Fechar ${name} da faixa`} title="Fechar da faixa (o histórico fica guardado)"
            disabled={switching !== null || item.working > 0} onClick={() => void run(project.id, async () => { await api!.close(project.id); return true })}>×</button>}
        </li>
      })}
    </ul>
    <button type="button" className="cz-project-add" disabled={switching !== null || Boolean(demo)} onClick={() => void run('novo', async () => Boolean(await api!.choose()))}>+ Abrir projeto</button>
    {notice && <small role="alert">{notice}</small>}
  </nav>
}
