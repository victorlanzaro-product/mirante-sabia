import type { Execution } from '../../shared/domain'

/** Custo de uma tarefa: soma de todas as execuções dela (Dev, nova tentativa e Reviewer). */
export interface TaskCost { usd?: number; partial: boolean; runs: number }

const FINISHED: ReadonlyArray<Execution['status']> = ['succeeded', 'failed', 'cancelled', 'timed_out']
const reported = (execution: Execution): number | undefined => {
  const value = execution.usage?.estimatedCostUsd
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/**
 * Só execução encerrada sem custo informado deixa o total parcial; a que ainda roda não conta.
 * Custo 0 informado é custo informado.
 */
export function taskCost(taskId: string, executions: readonly Execution[]): TaskCost {
  const runs = executions.filter((execution) => execution.taskId === taskId)
  const costs = runs.map(reported).filter((value): value is number => value !== undefined)
  const partial = runs.some((execution) => FINISHED.includes(execution.status) && reported(execution) === undefined)
  return { ...(costs.length ? { usd: costs.reduce((sum, value) => sum + value, 0) } : {}), partial, runs: runs.length }
}

const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function taskCostLabel(cost: TaskCost): string | undefined {
  if (cost.usd === undefined) return cost.runs > 0 && cost.partial ? 'custo não informado' : undefined
  const cents = Math.round(cost.usd * 100)
  const amount = cost.usd > 0 && cost.usd < 0.01 ? 'menos de US$ 0,01' : `US$ ${money.format(cents / 100)}`
  return cost.partial ? `${amount} + parte sem dado` : amount
}
