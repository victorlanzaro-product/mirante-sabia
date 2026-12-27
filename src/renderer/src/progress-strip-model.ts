import type { Projection } from '../../core/projector'
import type { Execution } from '../../shared/domain'
import { isToolProvider } from '../../shared/mirante-chat'
import { modelLabel } from './onboarding-model'
import type { OperationalRequest } from './operational-projection'

export interface ProgressStrip { now: string; next: string; you: string; needsYou: boolean }

const LIVE: ReadonlySet<Execution['status']> = new Set(['queued', 'starting', 'running'])
const VERB: Partial<Record<Execution['kind'], string>> = { implementation: 'trabalha em', review: 'confere', consultation: 'analisa' }
const ORDER: Partial<Record<Execution['kind'], number>> = { implementation: 0, review: 1, planning: 2, consultation: 3 }

/** O que decidir, em uma frase curta. Usa a mesma lista de pedidos da tela: a faixa nunca a contradiz. */
const YOU: Record<OperationalRequest['kind'], string> = {
  permission: 'Responder um pedido de permissão', delivery_approval: 'Revisar a entrega', delivery_integration: 'Integrar a entrega aprovada',
  plan: 'Revisar o plano', failure: 'Ver o erro e tentar de novo', block: 'Resolver o que travou', start_task: 'Começar a próxima tarefa',
  ci_fix: 'Ver a falha no GitHub', session: 'Responder no Terminal'
}

/** Agora, Próximo e Você. Sem trabalho nem pedido no projeto, a faixa não aparece. */
export function progressStrip(state: Pick<Projection, 'executions' | 'tasks' | 'agents' | 'connections'> & Partial<Pick<Projection, 'projects'>>, requests: readonly OperationalRequest[], projectId?: string): ProgressStrip | undefined {
  const mine = <T extends { projectId: string }>(items: Record<string, T>) => Object.values(items).filter((item) => !projectId || item.projectId === projectId)
  const tasks = mine(state.tasks)
  const live = mine(state.executions).filter((item) => LIVE.has(item.status) && item.kind !== 'conversation')
    .sort((a, b) => (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9))
  if (!live.length && !requests.length && !tasks.length) return undefined

  const current = live[0]
  const waiting = tasks.filter((task) => task.status === 'queued' || task.status === 'draft')
  let now = 'Ninguém está trabalhando'
  if (current) {
    const name = state.agents[current.agentId]?.name ?? 'Um agente'
    const task = state.tasks[current.taskId]
    const work = current.kind === 'planning' ? 'prepara o plano' : `${VERB[current.kind] ?? 'trabalha em'} ${task ? `“${task.title}”` : 'uma tarefa'}`
    const tool = isToolProvider(current.provider) ? ` · ${modelLabel(current.provider, current.model)}` : ''
    now = `${name} ${work}${tool}${live.length > 1 ? ` · e mais ${live.length - 1}` : ''}`
  }

  let next: string
  if (current?.kind === 'planning') next = 'Você confere o plano'
  else if (current?.kind === 'review') next = 'Você decide sobre a entrega'
  else if (current?.kind === 'implementation') {
    // Mesma regra do Main: o revisor da tarefa vale mais que a ligação do agente; no Rápido, ou com plano "Sem revisor", não há revisor.
    const task = state.tasks[current.taskId]
    const ai = (id?: string) => id && id !== current.agentId && state.agents[id]?.runtime !== 'human' ? state.agents[id] : undefined
    const route = Object.values(state.connections).filter((item) => item.kind === 'reviews' && item.sourceId === current.agentId && ai(item.targetId)).at(-1)
    const reviewer = task?.mode === 'quick' ? undefined
      : ai(task?.reviewerId) ?? (task?.skipReview && state.projects?.[task.projectId]?.reviewPreference !== 'always' ? undefined : ai(route?.targetId))
    next = reviewer ? `${reviewer.name} confere a entrega` : 'Você revisa a entrega'
  } else if (current) next = 'O trabalho continua com a análise'
  else if (requests.length) next = waiting.length && !requests.some((item) => item.kind === 'start_task') ? `“${waiting[0].title}”, depois da sua decisão` : 'O trabalho continua depois da sua decisão'
  else if (waiting.length) next = `“${waiting[0].title}” está na fila`
  else next = 'Um novo pedido ao Mirante'

  const more = requests.length - 1
  const you = requests.length ? `${YOU[requests[0].kind]}${more ? ` · e mais ${more}` : ''}` : 'Nada a fazer por enquanto'
  return { now, next, you, needsYou: requests.length > 0 }
}
