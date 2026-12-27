import { useEffect, useId, useReducer, useRef, useState } from 'react'
import { isGitMissingError } from '../../shared/git-missing'
import { GitMissingNotice } from './cerrado/GitMissingNotice'
import { canStartClone, cloneDraft, cloneStatusText, emptyCloneDraft } from './clone-project-model'

export function CloneProjectCard({ disabled = false, onDone, onClose, onBusyChange }: { disabled?: boolean; onDone?: () => void; onClose?: () => void; onBusyChange?: (busy: boolean) => void }) {
  const api = typeof window === 'undefined' ? undefined : window.mirante?.projects
  const id = useId()
  const urlId = `clone-project-url-${id}`
  const [draft, dispatch] = useReducer(cloneDraft, undefined, emptyCloneDraft)
  const [choosingParent, setChoosingParent] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const handledDone = useRef(false)
  const running = draft.phase === 'starting' || draft.phase === 'running'
  const isBusy = running || choosingParent
  const canDownload = canStartClone(draft) && !disabled

  useEffect(() => api?.onCloneProgress((progress) => dispatch({ type: 'progress', progress })), [api])

  useEffect(() => {
    if (draft.phase !== 'done' || handledDone.current) return
    handledDone.current = true
    if (onDone) onDone()
    else window.location.reload()
  }, [draft.phase, onDone])

  useEffect(() => {
    if (draft.phase === 'failed') field.current?.focus()
  }, [draft.phase, draft.error])

  useEffect(() => { onBusyChange?.(isBusy) }, [isBusy, onBusyChange])

  const chooseParent = async () => {
    if (!api || choosingParent || running || disabled) return
    setChoosingParent(true)
    dispatch({ type: 'parent_started' })
    try {
      const name = await api.chooseCloneParent()
      dispatch({ type: 'parent_chosen', name })
    } catch (error) {
      dispatch({ type: 'failed', message: error instanceof Error ? error.message : 'Não consegui escolher a pasta de destino.' })
    } finally {
      setChoosingParent(false)
    }
  }

  const start = async () => {
    if (!api || !canStartClone(draft)) return
    dispatch({ type: 'start_started' })
    try {
      const result = await api.startClone({ url: draft.url })
      dispatch({ type: 'started', cloneId: result.cloneId })
    } catch (error) {
      dispatch({ type: 'failed', message: error instanceof Error ? error.message : 'Não foi possível baixar o projeto.' })
    }
  }

  const cancel = async () => {
    if (!api || !draft.cloneId) return
    try { await api.cancelClone({ cloneId: draft.cloneId }) }
    catch (error) { dispatch({ type: 'failed', message: error instanceof Error ? error.message : 'Não consegui cancelar o download.' }) }
  }

  return <section
    className="clone-project-card"
    aria-label="Baixar projeto do GitHub"
    onKeyDown={(event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (running) void cancel()
      else onClose?.()
    }}
  >
    <div className="clone-project-head">
      <strong>Baixar projeto do GitHub</strong>
      {onClose && !isBusy && <button type="button" className="clone-project-close" onClick={onClose} aria-label="Fechar baixar projeto">Fechar</button>}
    </div>
    <form onSubmit={(event) => { event.preventDefault(); void start() }}>
      <label htmlFor={urlId}>Endereço do projeto</label>
      <input
        ref={field}
        id={urlId}
        type="text"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        value={draft.url}
        placeholder="https://github.com/dono/projeto"
        disabled={running || disabled}
        aria-describedby={draft.urlError ? `${urlId}-help` : undefined}
        onChange={(event) => dispatch({ type: 'url_changed', value: event.target.value })}
        onBlur={() => dispatch({ type: 'url_blurred' })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); void start() }
        }}
      />
      {draft.urlError && <small id={`${urlId}-help`} className="clone-project-help" role="status"><span aria-hidden="true">ⓘ </span>{draft.urlError}</small>}

      <div className="clone-project-actions">
        <button type="button" disabled={running || choosingParent || disabled} onClick={() => void chooseParent()}>
          {choosingParent ? 'Escolhendo pasta…' : draft.parentName ? `Pasta de destino: ${draft.parentName}` : 'Escolher pasta de destino'}
        </button>
        {draft.parentName && !running && <button type="button" disabled={disabled} onClick={() => dispatch({ type: 'parent_cleared' })}>Escolher outra pasta</button>}
        <button type="submit" className="clone-project-submit is-primary" disabled={!canDownload}>Baixar</button>
      </div>

      {draft.phase === 'starting' && <p className="clone-project-status" role="status">Preparando o download…</p>}
      {draft.phase === 'running' && draft.progress && <div className="clone-project-running">
        <div
          className="clone-project-progress"
          role="progressbar"
          aria-label="Andamento do download"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={draft.progress.percent}
          aria-valuetext={cloneStatusText(draft.progress)}
        >
          <span style={draft.progress.percent === undefined ? undefined : { width: `${draft.progress.percent}%` }} />
        </div>
        <p className="clone-project-status" role="status">{cloneStatusText(draft.progress)}</p>
        <button type="button" onClick={() => void cancel()}>Cancelar</button>
      </div>}
      {draft.notice && <p className="clone-project-notice" role="status">{draft.notice}</p>}
      {draft.phase === 'failed' && draft.error && <div className="clone-project-error" role="alert">
        {isGitMissingError(draft.error)
          ? <GitMissingNotice onFound={() => dispatch({ type: 'retry' })} />
          : <><p>{draft.error}</p><button type="button" onClick={() => dispatch({ type: 'retry' })}>Tentar de novo</button></>}
      </div>}
    </form>
  </section>
}
