import { useEffect, useRef, useState } from 'react'
import type { Project } from '../../shared/domain'

export function projectError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('feche os terminais')) return 'Feche os terminais abertos antes de trocar de projeto.'
  if (message.includes('project switch blocked')) return 'Há uma execução em andamento. Aguarde o término antes de trocar de projeto.'
  if (/permission|permissão|EACCES|EPERM/i.test(message)) return 'Sem acesso à pasta. Escolha uma pasta com permissão de leitura e escrita.'
  if (/commit|HEAD/i.test(message)) return 'Escolha um repositório Git com pelo menos um commit.'
  if (/git|repositório/i.test(message)) return 'Escolha a raiz de um repositório Git válido. O Mirante não inicia o Git.'
  return 'Não foi possível abrir o projeto. Confira se a pasta existe e tente novamente.'
}

export function ProjectPicker({ activeId, busy }: { activeId: string; busy: boolean }) {
  const api = window.mirante!.projects
  const [recent, setRecent] = useState<Project[]>([])
  const [notice, setNotice] = useState('')
  const [opening, setOpening] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    let mounted = true
    void api.list().then(({ recent }) => {
      if (mounted) setRecent(recent.filter(item => item.id !== activeId))
    }).catch(() => { if (mounted) setNotice('Não foi possível listar os recentes. Use Abrir pasta.') })
    return () => { mounted = false }
  }, [activeId, api])

  const open = async (recentProject?: Project) => {
    if (lock.current || busy) return
    lock.current = true
    setOpening(true)
    setNotice('')
    try {
      const next = await (recentProject ? window.mirante!.projects.resume(recentProject.id) : window.mirante!.projects.choose())
      // Somente o Main confirma a troca. Remontar descarta formulários e sessões da origem.
      if (next && next.id !== activeId) {
        window.location.reload()
        return
      }
    } catch (error) {
      setNotice(projectError(error))
    }
    lock.current = false
    setOpening(false)
  }

  return <div className="project-picker">
    <button type="button" disabled={busy} aria-disabled={opening} onClick={() => void open()}>Abrir pasta</button>
    {opening && <small role="status">Abrindo projeto…</small>}
    {notice && <small role="alert">{notice}</small>}
    {recent.length ? <details>
      <summary>Recentes ({recent.length})</summary>
      <ul>{recent.map(item => <li key={item.id}>
        <button type="button" disabled={busy} aria-disabled={opening} onClick={() => void open(item)}>
          {item.name}<small>{item.workspacePath ?? 'Sem pasta vinculada'}</small>
        </button>
      </li>)}</ul>
    </details> : <small>Sem projetos recentes</small>}
  </div>
}
