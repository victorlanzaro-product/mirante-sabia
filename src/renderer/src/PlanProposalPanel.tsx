import { useEffect, useRef, useState } from 'react'
import type { Agent, PlanProposal } from '../../shared/domain'
import { resolvePlanSpecialistAgents } from '../../shared/plan-agents'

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
  onEdit: () => void
  onDecide: (approved: boolean, reason?: string) => void
}

export function PlanProposalPanel({ plan, busy, agents = [], onEdit, onDecide }: PlanProposalPanelProps) {
  const executors = resolvePlanSpecialistAgents(plan.specialists, agents)
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const reasonField = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setReason('')
    setMissing(false)
  }, [plan.id])

  const reject = () => {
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
      <span>Proposta persistida</span>
      <h3 id="plan-proposal-title" className="plan-proposal-title" tabIndex={-1}>{plan.summary}</h3>
      <p>{plan.goal}</p>
      {plan.impactSummary && <div className="plan-impact-warning">
        <strong>Última revisão registrada</strong>
        <ul>{plan.impactSummary.map((impact) => <li key={impact}>{impact}</li>)}</ul>
      </div>}
    </div>
    <div className="plan-columns">
      <div>
        <h4>Especialistas ({plan.specialists.length})</h4>
        {plan.specialists.map((specialist) => <article key={specialist.key}>
          <strong>{specialist.name}</strong>
          <small>{specialist.role} · {executors.get(specialist.key) ? `executa com ${executors.get(specialist.key)!.name} (já no squad)` : 'agente novo'}</small>
          <p>{specialist.mission}</p>
        </article>)}
      </div>
      <div>
        <h4>DAG ({plan.tasks.length} tarefas)</h4>
        {plan.tasks.map((proposed) => <article key={proposed.key}>
          <strong>{proposed.title}</strong>
          <small>{proposed.dependencyKeys.length ? 'depende de ' + proposed.dependencyKeys.join(', ') : 'pronta no início'}</small>
          <p>{proposed.objective}</p>
        </article>)}
      </div>
    </div>
    <div className="plan-reject-reason">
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
    </div>
    <div className="plan-actions">
      <button type="button" className="secondary" disabled={busy} onClick={onEdit}>Editar proposta</button>
      <button type="button" className="secondary" disabled={busy} onClick={reject}>Rejeitar plano</button>
      <button type="button" disabled={busy} onClick={() => onDecide(true)}>Aplicar squad e DAG</button>
    </div>
  </div>
}
