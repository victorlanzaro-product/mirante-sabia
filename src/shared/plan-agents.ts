import type { Agent, PlanSpecialist } from './domain'

const PREFERRED_ID: Partial<Record<PlanSpecialist['role'], string>> = { developer: 'dev', reviewer: 'reviewer' }

/**
 * Casa cada especialista do plano com um agente que já existe no squad e tem o
 * mesmo papel. Usada na aplicação do plano (Main) e na prévia (Renderer) para
 * que ambas apontem sempre para o mesmo agente. Especialista sem agente
 * existente do papel fica fora do mapa: só ele vira agente novo.
 */
export function resolvePlanSpecialistAgents(
  specialists: readonly PlanSpecialist[],
  agents: readonly Agent[]
): Map<string, Agent> {
  const rank = (agent: Agent, role: PlanSpecialist['role']) =>
    agent.id === PREFERRED_ID[role] ? 0 : agent.id.startsWith('plan-agent:') ? 2 : 1
  const pools = new Map<PlanSpecialist['role'], Agent[]>()
  for (const role of ['developer', 'reviewer'] as const) {
    pools.set(role, agents
      .filter((agent) => agent.role === role && agent.runtime !== 'human')
      .map((agent, index) => ({ agent, index }))
      .sort((a, b) => rank(a.agent, role) - rank(b.agent, role) || a.index - b.index)
      .map(({ agent }) => agent))
  }
  const result = new Map<string, Agent>()
  const usedAgentIds = new Set<string>()
  for (const specialist of specialists) {
    if (specialist.role === 'specialist') {
      const matching = agents.find((agent) => !usedAgentIds.has(agent.id) && agent.role !== 'maestro' && agent.role !== 'human' && agent.runtime !== 'human' && agent.name === specialist.name && agent.mission === specialist.mission)
      if (matching) { result.set(specialist.key, matching); usedAgentIds.add(matching.id) }
      continue
    }
    const pool = pools.get(specialist.role) ?? []
    const matching = pool.find((agent) => !usedAgentIds.has(agent.id))
    if (matching) { result.set(specialist.key, matching); usedAgentIds.add(matching.id) }
  }
  return result
}
