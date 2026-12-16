import { projectEvents } from '../core/projector'
import type { DomainEvent } from '../shared/domain'
import type { ProjectSummary } from '../shared/bridge'
// Mesma projeção que desenha o sino e o Escritório: o número na faixa de projetos bate com o de dentro do projeto.
import { projectOperational } from '../renderer/src/operational-projection'

/** Resumo de um projeto para a faixa de projetos: quem está trabalhando e quantos pedidos esperam você. */
export function summarizeProject(projectId: string, events: DomainEvent[], now: number): Omit<ProjectSummary, 'project'> {
  const { counters } = projectOperational(projectEvents(events), { now, projectId })
  return { working: counters.running + counters.reviewing, needsYou: counters.awaitingYou }
}

/** Pedidos abertos do projeto (id estável + texto curto), na ordem em que chegaram. */
export function pendingRequests(projectId: string, events: DomainEvent[], now: number): Array<{ id: string; label: string }> {
  return projectOperational(projectEvents(events), { now, projectId }).requests.map((request) => ({ id: request.id, label: request.label }))
}
