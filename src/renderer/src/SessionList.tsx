import type { FormEvent } from 'react'
import type { AgentSessionItem, SessionAgent } from '../../shared/domain'
import type { KnownWorktree } from './terminal-controller'
import { modelLabel } from './onboarding-model'
import { sessionRows } from './session-list-model'

export interface SessionListProps {
  items: AgentSessionItem[]
  worktrees: KnownWorktree[]
  selectedWorktreeId: string
  agent: SessionAgent
  newSessionOpen: boolean
  projectPath?: string
  /** Ferramenta e modelo do agente aberto: a sessão começa com eles quando a ferramenta é a mesma. */
  member?: { runtime: string; model?: string }
  starting: boolean
  startError?: string
  demo: boolean
  showNewSessionButton?: boolean
  onSelectWorktree: (id: string) => void
  onSelectAgent: (agent: SessionAgent) => void
  onNewSession: () => void
  onStart: () => void
  onOpenSession: (sessionId: string) => void
}

const folderLabel = (worktree: KnownWorktree, projectPath?: string) => worktree.path === projectPath ? 'Pasta do projeto' : worktree.path.split(/[\\/]/).filter(Boolean).at(-1) ?? worktree.path

export function SessionList(props: SessionListProps) {
  const previous = props.items.filter((item) => item.state === 'closed')
  const rows = sessionRows(previous)
  const projectFolderSelected = props.worktrees.find((item) => item.id === props.selectedWorktreeId)?.path === props.projectPath
  const submit = (event: FormEvent) => { event.preventDefault(); if (!props.starting) props.onStart() }

  return <section className="cz-session-list" aria-label="Sessões do terminal">
    {!props.demo && props.showNewSessionButton !== false && <div className="cz-session-list-actions">
      <button type="button" className="cz-outline" aria-expanded={props.newSessionOpen} aria-controls={props.newSessionOpen ? 'cz-new-session' : undefined} onClick={props.onNewSession}>Nova sessão</button>
    </div>}
    {!props.demo && props.newSessionOpen && <form id="cz-new-session" className="cz-new-session" onSubmit={submit}>
      <label>Agente<select value={props.agent} onChange={(event) => props.onSelectAgent(event.target.value as SessionAgent)}>
        <option value="claude-code">Claude Code</option>
        <option value="codex-cli">Codex</option>
        <option value="cursor-agent">Cursor CLI</option>
      </select></label>
      <label>Pasta<select value={props.selectedWorktreeId} onChange={(event) => props.onSelectWorktree(event.target.value)} disabled={!props.worktrees.length}>
        {props.worktrees.map((worktree) => <option key={worktree.id} value={worktree.id}>{folderLabel(worktree, props.projectPath)}</option>)}
      </select></label>
      <p className="cz-session-model">Vai abrir {modelLabel(props.agent, props.member?.runtime === props.agent ? props.member.model : undefined)}</p>
      {projectFolderSelected && <p className="cz-session-warning" role="note">O agente vai alterar a pasta do projeto diretamente.</p>}
      {props.startError && <p className="cz-session-error" role="alert">{props.startError}</p>}
      <div className="cz-session-actions"><button type="submit" className="cz-primary is-primary" disabled={props.starting || !props.worktrees.length}>{props.starting ? 'Abrindo…' : 'Começar'}</button></div>
    </form>}
    <section className="cz-session-history" aria-labelledby="cz-session-history-title">
      <h4 id="cz-session-history-title">Sessões anteriores</h4>
      {rows.length ? <ul>{rows.map((row) => <li key={row.id}>
        <span><strong>{row.title}</strong><small>{row.detail}</small>{row.disabled && <small role="status">{row.disabled}</small>}</span>
        <button type="button" className="cz-outline" disabled={Boolean(row.disabled)} title={row.disabled} onClick={() => props.onOpenSession(row.id)}>{row.action}</button>
      </li>)}</ul> : <p className="cz-empty">As sessões encerradas aparecerão aqui.</p>}
    </section>
  </section>
}
