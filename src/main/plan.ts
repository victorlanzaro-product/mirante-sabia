import type { PlanProposal, PlanSpecialist, PlanTask } from '../shared/domain'

const required = (value: unknown, field: string, max = 2_000): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Plano inválido: ${field} é obrigatório.`)
  return value.trim().slice(0, max)
}

const key = (value: unknown, field: string): string => {
  const result = required(value, field, 64)
  if (!/^[a-z][a-z0-9_-]*$/.test(result)) throw new Error(`Plano inválido: ${field} deve ser uma chave estável em minúsculas.`)
  return result
}

export function parsePlanProposal(output: string, input: { id: string; projectId: string; goal: string; createdAt: string }): PlanProposal {
  const candidates: string[] = []
  let start = -1
  let depth = 0
  let quoted = false
  let escaped = false
  for (let index = 0; index < output.length; index += 1) {
    const character = output[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quoted = false
      continue
    }
    if (character === '"') { quoted = true; continue }
    if (character === '{') { if (depth === 0) start = index; depth += 1 }
    else if (character === '}' && depth > 0) {
      depth -= 1
      if (depth === 0 && start >= 0) { candidates.push(output.slice(start, index + 1)); start = -1 }
    }
  }
  if (!candidates.length) throw new Error('O Mirante não retornou JSON estruturado.')
  let raw: Record<string, unknown> | undefined
  for (const candidate of candidates.reverse()) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>
      if (Array.isArray(parsed.specialists) && Array.isArray(parsed.tasks)) { raw = parsed; break }
    } catch { /* try the next balanced object */ }
  }
  if (!raw) throw new Error('O Mirante retornou JSON inválido.')
  if (!Array.isArray(raw.specialists) || raw.specialists.length < 1 || raw.specialists.length > 3) throw new Error('O plano deve propor entre 1 e 3 especialistas.')
  if (!Array.isArray(raw.tasks) || raw.tasks.length < 1 || raw.tasks.length > 20) throw new Error('O plano deve propor entre 1 e 20 tarefas.')
  const specialists: PlanSpecialist[] = raw.specialists.map((item, index) => {
    const source = item && typeof item === 'object' ? item as Record<string, unknown> : {}
    const role = source.role === undefined ? 'specialist' : source.role
    if (role !== 'developer' && role !== 'reviewer' && role !== 'specialist') throw new Error(`Plano inválido: specialists[${index}].role.`)
    return { key: key(source.key, `specialists[${index}].key`), name: required(source.name, `specialists[${index}].name`, 120), role, mission: required(source.mission, `specialists[${index}].mission`), ...(typeof source.provider === 'string' ? { provider: source.provider as PlanSpecialist['provider'] } : {}), ...(typeof source.model === 'string' ? { model: source.model.trim() } : {}) }
  })
  if (new Set(specialists.map((item) => item.key)).size !== specialists.length) throw new Error('O plano contém chaves de especialistas duplicadas.')
  const specialistByKey = new Map(specialists.map((item) => [item.key, item]))
  const tasks: PlanTask[] = raw.tasks.map((item, index) => {
    const source = item && typeof item === 'object' ? item as Record<string, unknown> : {}
    const acceptanceCriteria = Array.isArray(source.acceptanceCriteria) ? source.acceptanceCriteria.map((criterion) => required(criterion, `tasks[${index}].acceptanceCriteria`, 500)) : []
    if (!acceptanceCriteria.length) throw new Error(`Plano inválido: tasks[${index}] precisa de critérios de aceite.`)
    const dependencyKeys = Array.isArray(source.dependencyKeys) ? [...new Set(source.dependencyKeys.map((dependency) => key(dependency, `tasks[${index}].dependencyKeys`)))] : []
    const reviewerKey = typeof source.reviewerKey === 'string' && source.reviewerKey.trim() ? key(source.reviewerKey, `tasks[${index}].reviewerKey`) : undefined
    // O modelo às vezes omite o responsável. Só completa quando existe um único candidato possível.
    const candidates = specialists.filter((item) => item.role !== 'reviewer' && item.key !== reviewerKey)
    const assigneeKey = key(source.assigneeKey ?? source.developerKey ?? (candidates.length === 1 ? candidates[0].key : undefined), `tasks[${index}].assigneeKey`)
    return {
      key: key(source.key, `tasks[${index}].key`), title: required(source.title, `tasks[${index}].title`, 160), objective: required(source.objective, `tasks[${index}].objective`),
      ...(typeof source.scope === 'string' && source.scope.trim() ? { scope: source.scope.trim().slice(0, 1_000) } : {}), acceptanceCriteria,
      assigneeKey, developerKey: assigneeKey, ...(reviewerKey ? { reviewerKey } : {}), dependencyKeys
    }
  })
  if (new Set(tasks.map((item) => item.key)).size !== tasks.length) throw new Error('O plano contém chaves de tarefas duplicadas.')
  const taskKeys = new Set(tasks.map((item) => item.key))
  for (const task of tasks) {
    if (!specialistByKey.has(task.assigneeKey)) throw new Error(`A tarefa ${task.key} referencia um especialista inválido.`)
    if (task.reviewerKey && (!specialistByKey.has(task.reviewerKey) || task.reviewerKey === task.assigneeKey)) throw new Error(`A tarefa ${task.key} referencia um revisor inválido.`)
    if (task.dependencyKeys.includes(task.key) || task.dependencyKeys.some((dependency) => !taskKeys.has(dependency))) throw new Error(`A tarefa ${task.key} possui dependências inválidas.`)
  }
  topologicalTasks(tasks)
  return { id: input.id, projectId: input.projectId, goal: required(input.goal, 'goal'), summary: required(raw.summary, 'summary'), specialists, tasks, status: 'proposed', createdAt: input.createdAt }
}

/**
 * Re-validates a plan edited by the operator before it is persisted. Keeping
 * this contract in Main means the renderer can never create an invalid DAG or
 * route a task to a specialist with the wrong role.
 */
export function validatePlanDraft(input: {
  goal: unknown
  summary: unknown
  specialists: unknown
  tasks: unknown
}): { goal: string; summary: string; specialists: PlanSpecialist[]; tasks: PlanTask[] } {
  if (!Array.isArray(input.specialists) || input.specialists.length < 1 || input.specialists.length > 3) throw new Error('O plano deve conter entre 1 e 3 especialistas.')
  if (!Array.isArray(input.tasks) || input.tasks.length < 1 || input.tasks.length > 20) throw new Error('O plano deve conter entre 1 e 20 tarefas.')
  const specialists: PlanSpecialist[] = input.specialists.map((item, index) => {
    const source = item && typeof item === 'object' ? item as Record<string, unknown> : {}
    const role = source.role === undefined ? 'specialist' : source.role
    if (role !== 'developer' && role !== 'reviewer' && role !== 'specialist') throw new Error(`Plano inválido: specialists[${index}].role.`)
    return { key: key(source.key, `specialists[${index}].key`), name: required(source.name, `specialists[${index}].name`, 120), role, mission: required(source.mission, `specialists[${index}].mission`), ...(typeof source.provider === 'string' ? { provider: source.provider as PlanSpecialist['provider'] } : {}), ...(typeof source.model === 'string' ? { model: source.model.trim() } : {}) }
  })
  if (new Set(specialists.map((item) => item.key)).size !== specialists.length) throw new Error('O plano contém chaves de especialistas duplicadas.')
  const specialistByKey = new Map(specialists.map((item) => [item.key, item]))
  const tasks: PlanTask[] = input.tasks.map((item, index) => {
    const source = item && typeof item === 'object' ? item as Record<string, unknown> : {}
    const acceptanceCriteria = Array.isArray(source.acceptanceCriteria) ? source.acceptanceCriteria.map((criterion) => required(criterion, `tasks[${index}].acceptanceCriteria`, 500)) : []
    if (!acceptanceCriteria.length) throw new Error(`Plano inválido: tasks[${index}] precisa de critérios de aceite.`)
    const dependencyKeys = Array.isArray(source.dependencyKeys) ? [...new Set(source.dependencyKeys.map((dependency) => key(dependency, `tasks[${index}].dependencyKeys`)))] : []
    const assigneeKey = key(source.assigneeKey ?? source.developerKey, `tasks[${index}].assigneeKey`)
    const reviewerKey = typeof source.reviewerKey === 'string' && source.reviewerKey.trim() ? key(source.reviewerKey, `tasks[${index}].reviewerKey`) : undefined
    return {
      key: key(source.key, `tasks[${index}].key`), title: required(source.title, `tasks[${index}].title`, 160), objective: required(source.objective, `tasks[${index}].objective`),
      ...(typeof source.scope === 'string' && source.scope.trim() ? { scope: source.scope.trim().slice(0, 1_000) } : {}), acceptanceCriteria,
      assigneeKey, developerKey: assigneeKey, ...(reviewerKey ? { reviewerKey } : {}), dependencyKeys
    }
  })
  if (new Set(tasks.map((item) => item.key)).size !== tasks.length) throw new Error('O plano contém chaves de tarefas duplicadas.')
  const taskKeys = new Set(tasks.map((item) => item.key))
  for (const task of tasks) {
    if (!specialistByKey.has(task.assigneeKey)) throw new Error(`A tarefa ${task.key} referencia um especialista inválido.`)
    if (task.reviewerKey && (!specialistByKey.has(task.reviewerKey) || task.reviewerKey === task.assigneeKey)) throw new Error(`A tarefa ${task.key} referencia um revisor inválido.`)
    if (task.dependencyKeys.includes(task.key) || task.dependencyKeys.some((dependency) => !taskKeys.has(dependency))) throw new Error(`A tarefa ${task.key} possui dependências inválidas.`)
  }
  topologicalTasks(tasks)
  return { goal: required(input.goal, 'goal'), summary: required(input.summary, 'summary'), specialists, tasks }
}

export function topologicalTasks(tasks: PlanTask[]): PlanTask[] {
  const remaining = new Map(tasks.map((task) => [task.key, task]))
  const ordered: PlanTask[] = []
  while (remaining.size) {
    const ready = [...remaining.values()].filter((task) => task.dependencyKeys.every((dependency) => !remaining.has(dependency)))
    if (!ready.length) throw new Error('O plano contém um ciclo de dependências.')
    for (const task of ready) { ordered.push(task); remaining.delete(task.key) }
  }
  return ordered
}

/** Confere os agentes resolvidos antes da aplicação gravar especialistas, rotas ou tarefas. */
export function assertDistinctResolvedPlanAgents(tasks: readonly PlanTask[], agentIdsByKey: ReadonlyMap<string, string>): void {
  for (const task of tasks) {
    if (!task.reviewerKey) continue
    const assigneeId = agentIdsByKey.get(task.assigneeKey ?? task.developerKey)
    const reviewerId = agentIdsByKey.get(task.reviewerKey)
    if (assigneeId && reviewerId && assigneeId === reviewerId) {
      throw new Error(`A tarefa “${task.title}” não pode ter o mesmo agente como responsável e revisor.`)
    }
  }
}
