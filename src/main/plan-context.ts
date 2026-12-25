import type { Agent, PlanProposal, Project } from '../shared/domain'
import { providerCanImplement } from '../shared/provider-capabilities'
import type { ProviderId } from '../runtimes/domain'

/**
 * O que o Mirante precisa saber para planejar: ferramentas preparadas, time que já existe e
 * preferência de revisão. Sem isso, ele propunha ferramentas que a pessoa não usa e repetia agentes.
 */
export function planningRules({ project, agents, readyProviders }: {
  project?: Pick<Project, 'reviewPreference'>
  agents: readonly Agent[]
  readyProviders: readonly ProviderId[]
}): string[] {
  const team = agents
    .filter((agent) => agent.role !== 'maestro' && agent.role !== 'human' && agent.runtime !== 'human')
    .map((agent) => JSON.stringify({ role: agent.role, name: agent.name, mission: agent.mission ?? '', provider: agent.runtime }))
  return [
    `Ferramentas preparadas neste projeto: ${readyProviders.join(', ')}. Provedor é opcional; se informar, use só uma destas.${readyProviders.includes('cursor-agent') ? ' Cursor só conversa e lê: nunca o atribua como responsável por tarefa de edição; pode ser consultor ou revisor.' : ''}`,
    team.length
      ? `Time que já existe:\n${team.join('\n')}\nUse esse time sempre que ele servir, copiando role, name e mission exatamente como estão. Só proponha um especialista novo, com role "specialist", se a operação pedir algo que o time não cobre.`
      : 'O projeto ainda não tem time: proponha especialistas com nome e missão que façam sentido, com role "specialist".',
    project?.reviewPreference === 'always'
      ? 'Preferência de revisão salva: sempre. Portanto, toda tarefa precisa de reviewerKey, de um agente diferente do responsável.'
      : 'Preferência de revisão salva: quando fizer sentido. Inclua reviewerKey só quando ajudar.'
  ]
}

/** O modelo pode ignorar o pedido: ferramenta não preparada nunca chega à proposta, porque a execução seria recusada. */
export function keepPlanOnReadyProviders(plan: PlanProposal, { readyProviders, maestro }: {
  readyProviders: readonly ProviderId[]
  maestro: { provider: ProviderId; model?: string }
}): PlanProposal {
  const fallback = providerCanImplement(maestro.provider) ? maestro.provider : readyProviders.find(providerCanImplement) ?? maestro.provider
  return {
    ...plan,
    specialists: plan.specialists.map((specialist) => {
      if (!specialist.provider || readyProviders.includes(specialist.provider)) return specialist
      const { model: _model, ...rest } = specialist
      return { ...rest, provider: fallback, ...(fallback === maestro.provider && maestro.model ? { model: maestro.model } : {}) }
    })
  }
}
