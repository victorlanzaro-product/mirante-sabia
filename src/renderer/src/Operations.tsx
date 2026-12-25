import { useAppStore } from './store'
import { projectOperations, type OperationsLane } from './operations-model'
import { taskStatusLabel } from './ade-model'
import { STAGE_NAMES } from './stage-names'
import { Button } from './ui'
import { NOT_REPORTED } from './usage-format'

const laneLabels: Record<OperationsLane, string> = { backlog: STAGE_NAMES.queue, active: STAGE_NAMES.doing, gate: STAGE_NAMES.needsYou, attention: 'Atenção', done: STAGE_NAMES.done }
const compactNumber = (value: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

export function Operations({ selectedTaskId, onSelectTask, onDispatchBatch, busy, workspaceReady, awaitingIntegrationTaskIds = [], awaitingYou }: { selectedTaskId?: string; onSelectTask: (taskId: string) => void; onDispatchBatch?: () => void; busy?: boolean; workspaceReady?: boolean; awaitingIntegrationTaskIds?: string[]; awaitingYou: number }) {
  const { tasks, executions, approvals, contexts, messages, policy } = useAppStore()
  const operations = projectOperations(tasks, executions, approvals, contexts, messages, policy, new Set(awaitingIntegrationTaskIds))
  const usage = Math.min(100, Math.round((operations.activeExecutions / operations.maxConcurrentExecutions) * 100))
  const readyCount = operations.tasks.filter((item) => item.task.status === 'queued' || item.task.status === 'failed').length
  return <section className="operations panel" aria-label="Visão geral">
    <div className="panel-title"><span>Visão geral</span><small>{[STAGE_NAMES.queue, STAGE_NAMES.doing, STAGE_NAMES.needsYou, STAGE_NAMES.done].join(' → ')}</small></div>
    {onDispatchBatch && readyCount > 1 && <div className="operations-batch-action"><span>{readyCount} missões prontas</span><Button variant="secondary" size="sm" disabled={busy || !workspaceReady} onClick={onDispatchBatch}>Mirante: começar todas</Button></div>}
    <div className="operations-summary">
      <div className="capacity"><span>Capacidade</span><strong>{operations.activeExecutions} / {operations.maxConcurrentExecutions}</strong><i><b style={{ width: `${usage}%` }} /></i></div>
      <div><span>{STAGE_NAMES.needsYou}</span><strong>{awaitingYou}</strong></div>
      <div><span>Contextos compartilhados</span><strong>{operations.contextCount}</strong></div>
      <div><span>Passagens entre agentes</span><strong>{operations.handoffCount}</strong></div>
      <div><span>Texto recebido das ferramentas</span><strong>{(operations.outputBytes / 1024).toFixed(1)} KB</strong><small>{operations.outputLines} linhas</small></div>
      <div><span>Tokens da ferramenta</span><strong>{operations.tokensKnown ? compactNumber(operations.inputTokens + operations.outputTokens) : NOT_REPORTED}</strong><small>{operations.costKnown ? `US$ ${operations.estimatedCostUsd.toFixed(4)} estimado` : 'custo não informado'}</small></div>
      <div className={operations.breakerOpen ? 'breaker-open' : 'breaker-closed'}><span>Pausa após falhas seguidas</span><strong>{operations.breakerOpen ? 'Pausado' : 'Sem pausa'}</strong></div>
    </div>
    <div className="operations-board">{(Object.keys(laneLabels) as OperationsLane[]).map((lane) => <div className={`operations-lane ${lane}`} key={lane}><header><span>{laneLabels[lane]}</span><b>{operations.lanes[lane].length}</b></header><div>{operations.lanes[lane].length ? operations.lanes[lane].map((item) => <button key={item.task.id} className={item.task.id === selectedTaskId ? 'selected' : ''} onClick={() => onSelectTask(item.task.id)}><strong>{item.task.title}</strong><small>{taskStatusLabel(item.task.status, awaitingIntegrationTaskIds.includes(item.task.id))}</small><footer><span>{item.activeExecutions ? `${item.activeExecutions} em andamento` : 'ninguém trabalhando'}</span><span>{item.contextCount} {item.contextCount === 1 ? 'contexto' : 'contextos'} · {item.handoffCount} {item.handoffCount === 1 ? 'passagem' : 'passagens'}</span></footer></button>) : <p>Sem tarefas</p>}</div></div>)}</div>
  </section>
}
