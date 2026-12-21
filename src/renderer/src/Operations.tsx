import { useAppStore } from './store'
import { projectOperations, type OperationsLane } from './operations-model'
import { taskStatusLabel } from './ade-model'
import { Button } from './ui'
import { NOT_REPORTED } from './usage-format'

const laneLabels: Record<OperationsLane, string> = { backlog: 'Fila', active: 'Em execução', gate: 'Gate humano', attention: 'Atenção', done: 'Concluídas' }
const compactNumber = (value: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

export function Operations({ selectedTaskId, onSelectTask, onDispatchBatch, busy, workspaceReady, awaitingIntegrationTaskIds = [], awaitingYou }: { selectedTaskId?: string; onSelectTask: (taskId: string) => void; onDispatchBatch?: () => void; busy?: boolean; workspaceReady?: boolean; awaitingIntegrationTaskIds?: string[]; awaitingYou: number }) {
  const { tasks, executions, approvals, contexts, messages, policy } = useAppStore()
  const operations = projectOperations(tasks, executions, approvals, contexts, messages, policy, new Set(awaitingIntegrationTaskIds))
  const usage = Math.min(100, Math.round((operations.activeExecutions / operations.maxConcurrentExecutions) * 100))
  const readyCount = operations.tasks.filter((item) => item.task.status === 'queued' || item.task.status === 'failed').length
  return <section className="operations panel" aria-label="Operations Center">
    <div className="panel-title"><span>Operations center</span><small>fila → execução → gate → entrega</small></div>
    {onDispatchBatch && readyCount > 1 && <div className="operations-batch-action"><span>{readyCount} missões prontas</span><Button variant="secondary" size="sm" disabled={busy || !workspaceReady} onClick={onDispatchBatch}>Mirante: despachar fila</Button></div>}
    <div className="operations-summary">
      <div className="capacity"><span>Capacidade</span><strong>{operations.activeExecutions} / {operations.maxConcurrentExecutions}</strong><i><b style={{ width: `${usage}%` }} /></i></div>
      <div><span>Precisa de você</span><strong>{awaitingYou}</strong></div>
      <div><span>Context Packs</span><strong>{operations.contextCount}</strong></div>
      <div><span>Handoffs</span><strong>{operations.handoffCount}</strong></div>
      <div><span>Output processado</span><strong>{(operations.outputBytes / 1024).toFixed(1)} KB</strong><small>{operations.outputLines} linhas</small></div>
      <div><span>Tokens do provider</span><strong>{operations.tokensKnown ? compactNumber(operations.inputTokens + operations.outputTokens) : NOT_REPORTED}</strong><small>{operations.costKnown ? `US$ ${operations.estimatedCostUsd.toFixed(4)} estimado` : 'custo não informado'}</small></div>
      <div className={operations.breakerOpen ? 'breaker-open' : 'breaker-closed'}><span>Circuit breaker</span><strong>{operations.breakerOpen ? 'Aberto' : 'OK'}</strong></div>
    </div>
    <div className="operations-board">{(Object.keys(laneLabels) as OperationsLane[]).map((lane) => <div className={`operations-lane ${lane}`} key={lane}><header><span>{laneLabels[lane]}</span><b>{operations.lanes[lane].length}</b></header><div>{operations.lanes[lane].length ? operations.lanes[lane].map((item) => <button key={item.task.id} className={item.task.id === selectedTaskId ? 'selected' : ''} onClick={() => onSelectTask(item.task.id)}><strong>{item.task.title}</strong><small>{taskStatusLabel(item.task.status, awaitingIntegrationTaskIds.includes(item.task.id))}</small><footer><span>{item.activeExecutions ? `${item.activeExecutions} run(s)` : 'sem run ativo'}</span><span>{item.contextCount} ctx · {item.handoffCount} handoff</span></footer></button>) : <p>Sem tarefas</p>}</div></div>)}</div>
  </section>
}
