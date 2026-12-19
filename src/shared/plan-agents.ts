import type { Agent, PlanSpecialist } from './domain'

const PREFERRED_ID: Record<PlanSpecialist['role'], string> = { developer: 'dev', reviewer: 'reviewer' }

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
  const used = { developer: 0, reviewer: 0 }
  const result = new Map<string, Agent>()
  for (const specialist of specialists) {
    const pool = pools.get(specialist.role) ?? []
    if (!pool.length) continue
    result.set(specialist.key, pool[used[specialist.role] % pool.length])
    used[specialist.role] += 1
  }
  return result
}
