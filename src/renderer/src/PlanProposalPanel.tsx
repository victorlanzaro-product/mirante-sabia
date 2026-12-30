import { useEffect, useRef, useState } from 'react'
import type { Agent, PlanProposal, ProviderId } from '../../shared/domain'
import { resolvePlanSpecialistAgents } from '../../shared/plan-agents'
import { isToolProvider } from '../../shared/mirante-chat'
import { modelForWork, type ProjectModels } from '../../shared/work-models'
import { renderInlineMarkdown } from './inline-markdown'
import { modelLabel } from './onboarding-model'
import { providerLabel } from './runtime-provider-view'

/** Seleciona o plano do pedido clicado quando ainda está pendente; aberto sem pedido, mantém o último proposto. */
export function selectPendingPlan(plans: PlanProposal[], requestedPlanId?: string | null): PlanProposal | undefined {
  if (requestedPlanId) {
    const requested = plans.find((plan) => plan.id === requestedPlanId && plan.status === 'proposed')
    if (requested) return requested
  }
  return [...plans].reverse().find((plan) => plan.status === 'proposed')
}

export interface PlanProposalPanelProps {
  plan: PlanProposal
  busy: boolean
  agents?: readonly Agent[]
  reviewPreference?: 'always' | 'as-needed'
  /** Modelos por tipo de trabalho, que valem mais que os do agente. */
  models?: ProjectModels
  onEdit: () => void
  onDecide: (approved: boolean, reason?: string) => void
}

export function PlanProposalPanel({ plan, busy, agents = [], reviewPreference, models, onEdit, onDecide }: PlanProposalPanelProps) {
  const executors = resolvePlanSpecialistAgents(plan.specialists, agents)
  // Quem já está no time roda com a própria ferramenta e o próprio modelo, não com os da proposta.
  const runsOn = (specialist: PlanProposal['specialists'][number]) => {
    const member = executors.get(specialist.key)
    const provider = member?.runtime ?? specialist.provider
    if (!provider) return 'Ferramenta conforme o projeto'
    const model = modelForWork({ models, agent: { runtime: provider, model: member ? member.model : specialist.model }, work: specialist.role === 'reviewer' ? 'review' : 'standard' })
    return isToolProvider(provider) ? modelLabel(provider, model) : providerLabel(provider as ProviderId)
  }
  const memberNote = (specialist: PlanProposal['specialists'][number]) => {
    const member = executors.get(specialist.key)
    return !member ? 'Entra no time' : member.name === specialist.name ? 'Já no time' : `Já no time · ${member.name}`
  }
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const reasonField = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setReason('')
    setMissing(false)
    setRejecting(false)
  }, [plan.id])

  useEffect(() => {
    if (rejecting) reasonField.current?.focus()
  }, [rejecting])

  const reject = () => {
    if (!rejecting) {
      setRejecting(true)
      return
    }
    const trimmed = reason.trim()
    if (!trimmed) {
      setMissing(true)
      reasonField.current?.focus()
      return
    }
    onDecide(false, trimmed)
  }

  return <div className="plan-proposal">
    <div className="plan-summary">
      <span>Plano para você aprovar</span>
      <h3 id="plan-proposal-title" className="plan-proposal-title" tabIndex={-1}>{plan.summary}</h3>
      <p>{plan.goal}</p>
      {plan.impactSummary && <div className="plan-impact-warning">
        <strong>Última revisão registrada</strong>
        <ul>{plan.impactSummary.map((impact) => <li key={impact}>{impact}</li>)}</ul>
      </div>}
      <p className="plan-review-note">{reviewPreference === 'always' ? 'Este projeto exige revisão por outro agente antes da sua aprovação.' : 'Você aprova todas as entregas. Quando não houver revisor, a entrega vem direto para você.'}</p>
    </div>
    <div className="plan-columns">
      <div>
        <h4>Ordem das tarefas ({plan.tasks.length})</h4>
        {plan.tasks.map((proposed) => <article key={proposed.key}>
          <strong>{proposed.title}</strong>
          <small>Responsável: {plan.specialists.find((item) => item.key === (proposed.assigneeKey || proposed.developerKey))?.name ?? 'a definir'}</small>
          <p>{proposed.objective}</p>
          <small>{proposed.reviewerKey ? `Revisão: ${plan.specialists.find((item) => item.key === proposed.reviewerKey)?.name ?? 'outro especialista'}` : 'Sem revisor · você aprova a entrega'}</small>
          {proposed.dependencyKeys.length > 0 && <small>Depois de: {proposed.dependencyKeys.map((key) => plan.tasks.find((item) => item.key === key)?.title ?? key).join(', ')}</small>}
        </article>)}
      </div>
      <div>
        <h4>Quem faz ({plan.specialists.length})</h4>
        {plan.specialists.map((specialist) => <article key={specialist.key}>
          <strong>{specialist.name}</strong>
          <small>{memberNote(specialist)}</small>
          <p>{runsOn(specialist)}</p>
          <details><summary>Instruções</summary><div>{renderInlineMarkdown(specialist.mission)}</div></details>
        </article>)}
      </div>
    </div>
    {rejecting && <div className="plan-reject-reason">
      <label htmlFor="plan-reject-reason">Motivo da rejeição (obrigatório para rejeitar o plano)</label>
      <textarea
        id="plan-reject-reason"
        ref={reasonField}
        rows={2}
        value={reason}
        aria-invalid={missing || undefined}
        placeholder="Explique o que precisa mudar neste plano"
        onChange={(event) => { setReason(event.target.value); setMissing(false) }}
      />
      {missing && <p role="alert">Informe o motivo para rejeitar o plano.</p>}
      <button type="button" disabled={busy} onClick={() => { setRejecting(false); setReason(''); setMissing(false) }}>Cancelar</button>
    </div>}
    <div className="plan-actions">
      <button type="button" disabled={busy} onClick={onEdit}>Editar proposta</button>
      <button type="button" disabled={busy} onClick={reject}>Rejeitar plano</button>
      <button type="button" className="is-primary" disabled={busy || (reviewPreference === 'always' && plan.tasks.some((task) => !task.reviewerKey))} onClick={() => onDecide(true)}>Montar time e começar</button>
    </div>
    {reviewPreference === 'always' && plan.tasks.some((task) => !task.reviewerKey) && <p role="alert">Este projeto exige revisor em cada tarefa. Edite a proposta para escolher quem revisa.</p>}
  </div>
}
