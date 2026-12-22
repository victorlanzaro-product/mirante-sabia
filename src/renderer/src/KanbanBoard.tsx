import { useMemo, useRef, useState } from 'react'
import type { Agent, Approval, Execution, PolicyConfig, Task, UsageLimitPause } from '../../shared/domain'
import { buildKanbanCards, dispatchableTasks, filterKanbanCards, KANBAN_COLUMNS, kanbanCardAction, kanbanCardOpen, kanbanCardStatus, type KanbanCard, type KanbanQuickFilter } from './kanban-model'
import { projectOperations } from './operations-model'
import { STAGE_NAMES, stageInSentence } from './stage-names'
import { taskCost, taskCostLabel } from './task-cost'
import { pullRequestCiLabel } from './task-review-model'
import { Button } from './ui'
import { CURSOR_WRITE_BLOCK_MESSAGE, providerCanImplement } from '../../shared/provider-capabilities'
import './kanban.css'

export interface KanbanBoardProps {
  tasks: readonly Task[]
  agents: readonly Agent[]
  executions: readonly Execution[]
  approvals: readonly Approval[]
  policy?: PolicyConfig
  awaitingIntegrationTaskIds: readonly string[]
  usageLimits?: Partial<Record<Agent['runtime'], UsageLimitPause>>
  now?: number
  /** Única contagem de pedidos: `projectOperational(...).counters.awaitingYou`. */
  awaitingYou: number
  spritesByAgentId?: ReadonlyMap<string, string>
  selectedTaskId?: string
  busy?: boolean
  workspaceReady?: boolean
  showNewTaskForm?: boolean
  onToggleNewTask?: () => void
  onSelectTask: (taskId: string) => void
  onOpenAgentSession: (agentId: string, taskId: string) => void
  onStartTask: (task: Task) => void
  onReviewTask: (task: Task, agentId: string) => void
  /** Recebe exatamente as tarefas contadas no botão. */
  onDispatchBatch?: (tasks: Task[]) => void
}

const QUICK_FILTERS: ReadonlyArray<{ id: KanbanQuickFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'needs_you', label: STAGE_NAMES.needsYou },
  { id: 'active', label: 'Em andamento' },
  { id: 'blocked', label: 'Bloqueadas / falhas' }
]

export function KanbanBoard(props: KanbanBoardProps) {
  const [quick, setQuick] = useState<KanbanQuickFilter>('all')
  const [agentId, setAgentId] = useState('')
  const [query, setQuery] = useState('')
  const [focusedTaskId, setFocusedTaskId] = useState<string>()

  const cards = useMemo(() => buildKanbanCards({
    tasks: props.tasks,
    agents: props.agents,
    executions: props.executions,
    approvals: props.approvals,
    awaitingIntegrationTaskIds: props.awaitingIntegrationTaskIds,
    usageLimits: props.usageLimits,
    now: props.now,
    spritesByAgentId: props.spritesByAgentId
  }), [props.tasks, props.agents, props.executions, props.approvals, props.awaitingIntegrationTaskIds, props.usageLimits, props.now, props.spritesByAgentId])

  const filtered = useMemo(() => filterKanbanCards(cards, { quick, agentId, query }), [cards, quick, agentId, query])
  const operationalAgents = useMemo(() => props.agents.filter((agent) => agent.role !== 'human'), [props.agents])

  // Ocupação do limite: conta execuções, não cards. Consulta e planejamento também ocupam vaga.
  const { activeExecutions, maxConcurrentExecutions } = projectOperations([], [...props.executions], [], [], [], props.policy)
  const needsYouCount = props.awaitingYou
  const reviewingCount = cards.filter((card) => card.column === 'reviewing').length
  const readyTasks = dispatchableTasks(cards)
  const hasActiveFilter = quick !== 'all' || agentId !== '' || query.trim() !== ''
  const allChip = useRef<HTMLButtonElement>(null)
  // O botão some ao limpar; devolve o foco ao filtro "Todas" para o Esc continuar fechando o Quadro.
  const clearFilters = () => { setQuick('all'); setAgentId(''); setQuery(''); allChip.current?.focus() }

  // Uma ação principal por tela: a do primeiro cartão que espera a pessoa ou, sem ele, `Nova tarefa`.
  const primaryTaskId = filtered.find((card) => kanbanCardAction(card, false))?.task.id

  const openCard = (card: KanbanCard) => {
    const { kind } = kanbanCardOpen(card)
    props.onSelectTask(card.task.id)
    if (kind === 'review') props.onReviewTask(card.task, card.agentId)
    else if (kind === 'session') props.onOpenAgentSession(card.agentId, card.task.id)
  }

  const triggerCardAction = (card: KanbanCard) => {
    props.onSelectTask(card.task.id)
    if (card.actionKind === 'start' || card.actionKind === 'retry') {
      props.onStartTask(card.task)
    } else if (card.actionKind === 'review') {
      props.onReviewTask(card.task, card.agentId)
    }
  }

  return <section className="kanban-shell" aria-label="Quadro Kanban do squad">
    <div className="kanban-toolbar">
      <p className="kanban-summary" aria-label="Resumo do quadro">
        <span>
          Execuções ativas <strong>{activeExecutions}</strong> · limite configurado <strong>{maxConcurrentExecutions}</strong> (execuções incluem consultas e planejamento)
        </span>
        <span aria-hidden="true" className="kanban-summary-sep">|</span>
        <span>
          Tarefas: <strong>{cards.length}</strong> no total · <strong>{reviewingCount}</strong> {stageInSentence('review')} ·{' '}
          <strong className={needsYouCount > 0 ? 'is-attention' : undefined}>{needsYouCount}</strong> {stageInSentence('needsYou')}
        </span>
      </p>
      <div className="kanban-toolbar-actions">
        {props.onDispatchBatch && readyTasks.length > 1 && (
          <Button variant="secondary" size="sm" disabled={props.busy || !props.workspaceReady} onClick={() => props.onDispatchBatch?.(readyTasks)}>
            Começar todas ({readyTasks.length})
          </Button>
        )}
        {props.onToggleNewTask && (
          <Button variant={primaryTaskId || props.showNewTaskForm ? 'secondary' : 'primary'} size="sm" onClick={props.onToggleNewTask}>
            {props.showNewTaskForm ? 'Fechar nova tarefa' : '+ Nova tarefa'}
          </Button>
        )}
      </div>
    </div>

    <div className="kanban-filters">
      <div className="kanban-filter-chips" role="group" aria-label="Filtrar tarefas do quadro">
        {QUICK_FILTERS.map((item) => (
          <button
            key={item.id}
            ref={item.id === 'all' ? allChip : undefined}
            type="button"
            className={'kanban-chip' + (quick === item.id ? ' is-active' : '')}
            aria-pressed={quick === item.id}
            onClick={() => setQuick(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="kanban-filter-controls">
        <select aria-label="Filtrar por agente" value={agentId} onChange={(event) => setAgentId(event.target.value)}>
          <option value="">Todos os agentes</option>
          {operationalAgents.map((agent) => (
            <option key={agent.id} value={agent.id}>{agent.name}</option>
          ))}
        </select>
        <input
          type="search"
          aria-label="Buscar tarefas no quadro"
          placeholder="Buscar tarefa ou atividade…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {hasActiveFilter && <button type="button" className="kanban-clear-filters" onClick={clearFilters}>Limpar filtros</button>}
      </div>
    </div>

    <div className="kanban-columns">
      {KANBAN_COLUMNS.map((column) => {
        const items = filtered.filter((card) => card.column === column.id)
        return (
          <section key={column.id} className={`kanban-column tone-${column.tone}`} aria-label={column.title}>
            <header className="kanban-column-head">
              <span className="kanban-column-title">
                <i className="kanban-column-dot" aria-hidden="true" />
                {column.title}
              </span>
              <span className="kanban-column-count">{items.length}</span>
            </header>

            <div className="kanban-card-list">
              {items.length === 0 ? (
                <p className="kanban-empty">Sem tarefas</p>
              ) : (
                items.map((card) => {
                  const selected = card.task.id === props.selectedTaskId
                  const pr = props.executions.filter(e => e.taskId === card.task.id && e.kind === 'implementation').at(-1)?.pullRequest
                  const prLabel = pullRequestCiLabel(pr)
                  const costLabel = taskCostLabel(taskCost(card.task.id, props.executions))
                  const cursorWriteBlocked = (card.actionKind === 'start' || card.actionKind === 'retry') && !providerCanImplement(props.agents.find((agent) => agent.id === card.task.assigneeId)?.runtime ?? '')
                  const actionDisabled = Boolean(props.busy) || cursorWriteBlocked || ((card.actionKind === 'start' || card.actionKind === 'retry') && (!props.workspaceReady || card.isBlockedByDeps))
                  const actionLabel = kanbanCardAction(card, selected || card.task.id === focusedTaskId)
                  const statusLabel = kanbanCardStatus(card)
                  // Na fila o rodapé já fica reservado: `Começar` surge sem cobrir o nome nem mudar a altura do cartão.
                  const reservesAction = card.column === 'backlog' && !card.paused
                  const action = actionLabel && <Button
                    className="kanban-card-action"
                    variant={card.task.id === primaryTaskId ? 'primary' : 'secondary'}
                    size="sm"
                    aria-label={`${actionLabel}: ${card.task.title}`}
                    disabled={actionDisabled}
                    onClick={() => triggerCardAction(card)}
                  >
                    {actionLabel}
                  </Button>
                  const name = [prLabel, card.task.title, card.task.mode === 'quick' && 'Rápido'].filter(Boolean).join(' ')
                  return (
                    <article
                      key={card.task.id}
                      className={'kanban-card' + (selected ? ' is-selected' : '')}
                      onFocus={() => setFocusedTaskId(card.task.id)}
                      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTaskId(undefined) }}
                    >
                      <div className="kanban-card-head">
                        <div className="kanban-card-agent">
                          {card.agentSprite && <img src={card.agentSprite} alt="" aria-hidden="true" />}
                          <span>{card.agentName}</span>
                        </div>
                        {card.isRunning && <span className="kanban-card-live-dot" title="Agente trabalhando agora" aria-label={STAGE_NAMES.doing} onClick={() => openCard(card)} />}
                      </div>

                      <button
                        type="button"
                        className="kanban-card-title"
                        aria-label={`${name}: ${kanbanCardOpen(card).label}`}
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => openCard(card)}
                      >
                        {prLabel && <small>{prLabel} </small>}{card.task.title} {card.task.mode === 'quick' && <small>Rápido</small>}
                      </button>

                      {card.liveActivity && (
                        <p className="kanban-card-activity">
                          {card.activityCode ? <>{card.liveActivity.slice(0, -card.activityCode.length)}<code>{card.activityCode}</code></> : card.liveActivity}
                        </p>
                      )}

                      {costLabel && <p className="kanban-card-cost" title="Custo da tarefa" onClick={() => openCard(card)}>{costLabel}</p>}
                      {cursorWriteBlocked && <small className="kanban-card-warning" role="status"><i aria-hidden="true">!</i><span>{CURSOR_WRITE_BLOCK_MESSAGE}</span></small>}

                      {(statusLabel || action || reservesAction) && <div className="kanban-card-foot">
                        {statusLabel && <span className="kanban-card-status">{statusLabel}</span>}
                        {action}
                      </div>}
                    </article>
                  )
                })
              )}
            </div>
          </section>
        )
      })}
    </div>
  </section>
}
