import type { KeyboardEvent, ReactNode } from 'react'
import { adeUiState, taskStatusText, type AdeAgentRow, type AdeSession, type BoardColumnId, type UsageRow } from './ade-model'
import { providerLabel } from './runtime-provider-view'
import { paletteCssVariables } from './palette'
import { StateBadge } from './ui'
import type { Task } from '../../shared/domain'

export interface AdeShellProps {
  projects: Array<{ id: string; name: string; goal: string; workspacePath?: string }>
  projectPicker?: ReactNode
  activeProjectId?: string
  rows: AdeAgentRow[]
  selectedAgentId?: string
  onSelectAgent: (agentId: string) => void
  session?: AdeSession
  /** Ações reais do cartão "Precisa de você"; ausente quando nada pode ser feito ali. */
  needsYouActions?: ReactNode
  /** G5: posição do pedido visitado por F8, ex. "1 de 7". */
  requestPosition?: string
  sessionExtras?: ReactNode
  /** Terminal do worktree do agente selecionado (A1b-2). */
  terminal?: ReactNode
  board: Array<{ id: BoardColumnId; title: string; tasks: Task[] }>
  selectedTaskId?: string
  onSelectTask: (taskId: string) => void
  tasksExtras?: ReactNode
  usage: UsageRow[]
  leftCollapsed: boolean
  rightCollapsed: boolean
  onToggleLeft: () => void
  onToggleRight: () => void
  onOpenOffice: () => void
}

function runtimeName(runtime: AdeAgentRow['runtime']) {
  if (runtime === 'unsupported') return 'Provedor indisponível'
  return runtime === 'human' ? 'Pessoa' : providerLabel(runtime)
}

/** Selo de estado da ADE: o primitivo `StateBadge` com o mapa único `stateMeta`. */
export function AdeStateBadge({ state }: { state: AdeAgentRow['state'] }) {
  return <StateBadge state={adeUiState[state]} className="ade-state" />
}

/** Setas mudam a seleção e o foco: selecionar um agente leva 1 tecla. */
function moveSelection(event: KeyboardEvent<HTMLButtonElement>, rows: AdeAgentRow[], index: number, onSelect: (id: string) => void) {
  const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (!delta) return
  event.preventDefault()
  const next = rows[(index + delta + rows.length) % rows.length]
  onSelect(next.id)
  const list = event.currentTarget.closest('ul')
  const target = list?.querySelectorAll('button')[(index + delta + rows.length) % rows.length]
  if (target instanceof HTMLElement) target.focus()
}

export function AdeShell(props: AdeShellProps) {
  const { session, rows, selectedAgentId } = props
  const activeProject = props.projects.find((project) => project.id === props.activeProjectId) ?? props.projects[0]
  return <div className="ade" style={paletteCssVariables}>
    <nav className={'ade-left' + (props.leftCollapsed ? ' is-collapsed' : '')} aria-label="Projetos e agentes">
      <button type="button" className="ade-collapse" aria-expanded={!props.leftCollapsed} onClick={props.onToggleLeft}>{props.leftCollapsed ? 'Mostrar projetos' : 'Recolher projetos'}</button>
      {!props.leftCollapsed && <>
        <h2>Projetos</h2>
        <ul className="ade-projects">{props.projects.map((project) => <li key={project.id} aria-current={project.id === activeProject?.id ? 'true' : undefined}><strong>{project.name}</strong><small>{props.projectPicker ? project.workspacePath ?? 'Sem pasta vinculada' : project.goal}</small></li>)}</ul>
        {props.projectPicker}
        <h2 id="ade-agents-title">Agentes</h2>
        {rows.length ? <ul className="ade-agents" aria-labelledby="ade-agents-title">{rows.map((row, index) => <li key={row.id}>
          <button type="button" className={'ade-agent' + (row.id === selectedAgentId ? ' is-selected' : '')} aria-current={row.id === selectedAgentId ? 'true' : undefined}
            onClick={() => props.onSelectAgent(row.id)} onKeyDown={(event) => moveSelection(event, rows, index, props.onSelectAgent)}>
            <span className="ade-identity"><strong>{row.name}</strong><small>{runtimeName(row.runtime)}</small></span>
            <AdeStateBadge state={row.state} />
            {row.reason && <small className="ade-reason">{row.reason}</small>}
          </button>
        </li>)}</ul> : <p className="ade-empty">Nenhum agente registrado no Event Log.</p>}
      </>}
    </nav>

    <section className="ade-center" aria-label="Sessão do agente">
      <header className="ade-session-head">
        {session ? <><div><small>{runtimeName(session.agent.runtime)}</small><h2 id="ade-session-title" className="ade-session-title" tabIndex={-1}>{session.agent.name}</h2></div><AdeStateBadge state={session.agent.state} /></> : <h2>Selecione um agente</h2>}
        <button type="button" className="ade-primary" onClick={props.onOpenOffice}>Ver no escritório</button>
      </header>
      {session?.agent.needsYou && <section className={'ade-needs-you' + (props.requestPosition ? ' is-visited' : '')} aria-labelledby="ade-request-title">
        <h3 id="ade-request-title" className="ade-request-title" tabIndex={-1}>Precisa de você{props.requestPosition && ` · ${props.requestPosition}`}</h3>
        <p>{session.agent.reason}</p>
        {props.needsYouActions}
      </section>}
      {session && <>
        <h3>Atividade</h3>
        {session.activity.length ? <ol className="ade-feed">{session.activity.map((item) => <li key={item.id}><time dateTime={item.at}>{item.at.slice(11, 16)}</time> {item.text}</li>)}</ol> : <p className="ade-empty">Sem atividade registrada.</p>}
        <h3>Mensagens</h3>
        {session.messages.length ? <ol className="ade-feed">{session.messages.map((item) => <li key={item.id}><time dateTime={item.at}>{item.at.slice(11, 16)}</time> {item.text}</li>)}</ol> : <p className="ade-empty">Sem mensagens.</p>}
      </>}
      {props.sessionExtras}
      {props.terminal}
    </section>

    <aside className={'ade-right' + (props.rightCollapsed ? ' is-collapsed' : '')} aria-label="Tarefas do projeto">
      <button type="button" className="ade-collapse" aria-expanded={!props.rightCollapsed} onClick={props.onToggleRight}>{props.rightCollapsed ? 'Mostrar tarefas' : 'Recolher tarefas'}</button>
      {!props.rightCollapsed && <>
        <h2>Tarefas</h2>
        {props.board.map((column) => <section key={column.id} aria-label={column.title} className="ade-column">
          <h3>{column.title} <small>{column.tasks.length}</small></h3>
          {column.tasks.length ? <ul>{column.tasks.map((task) => <li key={task.id}>
            <button type="button" className={'ade-task' + (task.id === props.selectedTaskId ? ' is-selected' : '')} aria-current={task.id === props.selectedTaskId ? 'true' : undefined} onClick={() => props.onSelectTask(task.id)}>
              <strong>{task.title}</strong><small>{taskStatusText[task.status]}</small>
            </button>
          </li>)}</ul> : <p className="ade-empty">Nada aqui.</p>}
        </section>)}
        {props.tasksExtras}
        <h3>Mudanças</h3><p className="ade-soon">em breve</p>
        <h3>Arquivos</h3><p className="ade-soon">em breve</p>
      </>}
    </aside>

    <footer className="ade-bar" aria-label="Uso">
      <strong>Uso</strong>
      {props.usage.map((row) => <span key={row.provider} className="ade-usage"><b>{row.label}</b> entrada {row.inputTokens} · saída {row.outputTokens} · custo {row.cost}</span>)}
    </footer>
  </div>
}
