import type { Projection } from '../../core/projector'
import type { Execution, ProviderId, Task } from '../../shared/domain'

export interface UsageLimitItem {
  provider: ProviderId
  toolName: string
  title: string
  detail: string
  canRetry: true
}

export interface PausedTaskUsageLimit {
  toolName: string
  until?: string
}

const TOOL_NAMES: Record<ProviderId, string> = {
  'claude-code': 'Claude Code',
  'codex-cli': 'Codex',
  'openai-compatible': 'OpenAI'
}

const dateParts = (value: number) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value)
  return Object.fromEntries(parts.map((part) => [part.type, part.value])) as Record<'year' | 'month' | 'day', string>
}

function returnPhrase(resetsAt: string, now: number): string | undefined {
  const reset = Date.parse(resetsAt)
  if (!Number.isFinite(reset) || reset <= now) return undefined
  const resetParts = dateParts(reset)
  const today = dateParts(now)
  const todayValue = Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day))
  const resetValue = Date.UTC(Number(resetParts.year), Number(resetParts.month) - 1, Number(resetParts.day))
  const dayDistance = Math.round((resetValue - todayValue) / 86_400_000)
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(reset)
  if (dayDistance === 0) return `às ${time} de hoje`
  if (dayDistance === 1) return `amanhã às ${time}`
  return `dia ${resetParts.day.replace(/^0/, '')} às ${time}`
}

export function usageLimitView(limits: Projection['usageLimits'], now: number): UsageLimitItem[] {
  return (Object.entries(limits) as Array<[ProviderId, NonNullable<Projection['usageLimits'][ProviderId]> | undefined]>)
    .flatMap(([provider, pause]) => {
      if (!pause) return []
      const phrase = pause.resetsAt ? returnPhrase(pause.resetsAt, now) : undefined
      if (pause.resetsAt && !phrase) return []
      return [{
        provider,
        toolName: TOOL_NAMES[provider],
        title: `${TOOL_NAMES[provider]} atingiu o limite de uso`,
        detail: phrase ? `Volta ${phrase}. As tarefas esperam na fila.` : 'Ele não disse quando volta. Tente de novo quando quiser.',
        canRetry: true as const
      }]
    })
}

export function pausedTaskUsageLimit(
  task: Task,
  executions: readonly Execution[],
  limits: Projection['usageLimits'],
  now: number
): PausedTaskUsageLimit | undefined {
  if (task.status !== 'queued') return undefined
  const byId = new Map(executions.map((execution) => [execution.id, execution]))
  for (let index = task.executionIds.length - 1; index >= 0; index -= 1) {
    const execution = byId.get(task.executionIds[index])
    if (!execution || execution.taskId !== task.id || execution.status !== 'cancelled' || execution.error !== 'Pausada: limite de uso') continue
    const pause = limits[execution.provider]
    if (!pause || (pause.resetsAt && !returnPhrase(pause.resetsAt, now))) continue
    return { toolName: TOOL_NAMES[execution.provider], ...(pause.resetsAt ? { until: pause.resetsAt } : {}) }
  }
  return undefined
}

export function pausedTaskReviewText(pause: PausedTaskUsageLimit, now: number): string {
  if (!pause.until) return `Pausada porque o ${pause.toolName} atingiu o limite. Ele não disse quando volta.`
  const phrase = returnPhrase(pause.until, now)
  if (!phrase) return `Pausada porque o ${pause.toolName} atingiu o limite. A pausa terminou.`
  return `Pausada porque o ${pause.toolName} atingiu o limite. Volta ${phrase}.`
}
