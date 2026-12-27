import { useEffect, useId, useRef, useState } from 'react'
import type { Project } from '../../shared/domain'
import { GIT_MISSING_REASON, isGitMissingError } from '../../shared/git-missing'
import { GitMissingNotice } from './cerrado/GitMissingNotice'
import { CloneProjectCard } from './CloneProjectCard'

// "git" como palavra solta: caminhos como /digital/ ou /github/ não contam (nem `.git` ou `/git/`).
const MENTIONS_GIT = /(?<![\w/.-])git(?![\w-])|repositório/i

export function isNonGitProjectError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return !isGitMissingError(error) && MENTIONS_GIT.test(message) && !/commit|HEAD/i.test(message)
}

export function projectError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('há execuções em andamento')) return 'Este projeto tem uma execução em andamento. Aguarde o término para fechá-lo.'
  if (message.includes('projeto inicial')) return 'O projeto inicial fica sempre na lista.'
  if (isGitMissingError(error)) return GIT_MISSING_REASON
  if (/permission|permissão|EACCES|EPERM/i.test(message)) return 'Sem acesso à pasta. Escolha uma pasta com permissão de leitura e escrita.'
  if (/commit|HEAD/i.test(message)) return 'Escolha um repositório Git com pelo menos um commit.'
  if (MENTIONS_GIT.test(message)) return 'Escolha a raiz de um repositório Git válido. Inicialização automática fica fora — o Mirante não inicia o Git.'
  return 'Não foi possível abrir o projeto. Confira se a pasta existe e tente novamente.'
}

export function ProjectPicker({ activeId, busy, chooseLabel = 'Abrir pasta' }: { activeId: string; busy: boolean; chooseLabel?: string }) {
  const api = window.mirante!.projects
  const downloadCardId = `project-download-card-${useId()}`
  const [recent, setRecent] = useState<Project[]>([])
  const [notice, setNotice] = useState('')
  const [nonGitRejected, setNonGitRejected] = useState(false)
  const [gitMissing, setGitMissing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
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
    setNonGitRejected(false)
    setGitMissing(false)
    try {
      const next = await (recentProject ? window.mirante!.projects.resume(recentProject.id) : window.mirante!.projects.choose())
      // Somente o Main confirma a troca. Remontar descarta formulários e sessões da origem.
      if (next && next.id !== activeId) {
        window.location.reload()
        return
      }
    } catch (error) {
      const missing = isGitMissingError(error)
      setGitMissing(missing)
      setNotice(missing ? '' : projectError(error))
      setNonGitRejected(isNonGitProjectError(error))
    }
    lock.current = false
    setOpening(false)
  }

  return <div className="project-picker">
    <div className="project-picker-actions">
      <button type="button" className="is-primary" disabled={busy || opening || downloading} onClick={() => void open()}>{nonGitRejected ? 'Conferir de novo' : chooseLabel}</button>
      <button type="button" className="project-picker-secondary" disabled={busy || opening || downloading} aria-expanded={downloadOpen} aria-controls={downloadCardId} onClick={() => setDownloadOpen((value) => !value)}>Baixar do GitHub</button>
    </div>
    {downloadOpen && <div id={downloadCardId}><CloneProjectCard disabled={busy} onClose={() => setDownloadOpen(false)} onBusyChange={setDownloading} /></div>}
    {opening && <small role="status">Abrindo projeto…</small>}
    {gitMissing && <GitMissingNotice onFound={() => setGitMissing(false)} />}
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
