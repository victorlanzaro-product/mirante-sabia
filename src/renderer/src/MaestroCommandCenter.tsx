import type { PlanProposal } from '../../shared/domain'
import type { OfficeSceneModel } from './office-scene-model'
import { resolveOperatorActionRow, type NextOperatorAction } from './operator-next-action'

export interface MaestroCommandCenterProps {
  summary: OfficeSceneModel['summary']
  projectGoal: string
  pendingPlan?: PlanProposal
  planning: boolean
  pendingApproval?: { title: string; count: number }
  busy: boolean
  workspaceReady: boolean
  onSelectMaestro: () => void
  onOpenPlanner: () => void
  onOpenTask: () => void
  onDecidePlan: (approved: boolean) => void
  onDecideApproval: (approved: boolean) => void
  setupAction?: NextOperatorAction
  onChooseWorkspace?: () => void
  onStartDev?: () => void
  onOpenSettings?: () => void
}

/**
 * The office is the visual layer; this is the operator's command layer.
 * It stays visible while the selected character changes so the chief's next
 * decision never gets buried beneath an individual agent inspector.
 */
export function MaestroCommandCenter({
  summary,
  projectGoal,
  pendingPlan,
  planning,
  pendingApproval,
  busy,
  workspaceReady,
  onSelectMaestro,
  onOpenPlanner,
  onOpenTask,
  onDecidePlan,
  onDecideApproval,
  setupAction,
  onChooseWorkspace,
  onStartDev,
  onOpenSettings
}: MaestroCommandCenterProps) {
  const attention = Boolean(pendingPlan || pendingApproval)
  const idle = !pendingPlan && !pendingApproval && !planning
  const plannerDisabled = busy || planning || !workspaceReady
  const actionRow = resolveOperatorActionRow(
    setupAction ?? { kind: 'create_mission', label: '', detail: '' },
    { busy, planning, workspaceReady }
  )
  const primaryOnClick = setupAction?.primaryCta === 'choose_workspace'
    ? onChooseWorkspace
    : setupAction?.primaryCta === 'start_dev'
      ? onStartDev
      : setupAction?.primaryCta === 'open_settings'
        ? onOpenSettings
        : onOpenPlanner
  const secondaryOnClick = setupAction?.kind === 'start_dev' ? onOpenPlanner : setupAction?.kind === 'install_codex' ? onChooseWorkspace : onOpenTask

  return <section className={`maestro-command-center${attention ? ' has-decision' : ''}`} aria-label="Posto de comando do Maestro">
    <header className="maestro-command-header">
      <div>
        <span className="maestro-command-kicker">Maestro</span>
        <h2>Posto de comando</h2>
        <p>Você define a missão. O Maestro coordena o squad.</p>
      </div>
      <button type="button" className="secondary maestro-room-button" onClick={onSelectMaestro}>Ver sala</button>
    </header>

    <div className="maestro-readout" aria-label="Resumo do squad">
      <div><strong>{summary.working}</strong><span>em fluxo</span></div>
      <div className={summary.blocked ? 'has-alert' : ''}><strong>{summary.blocked}</strong><span>atenção</span></div>
      <div><strong>{summary.activeTasks}</strong><span>tarefas</span></div>
    </div>

    <div className="maestro-command-next" aria-live="polite">
      {pendingPlan && <>
        <span className="maestro-command-label">Decisão necessária</span>
        <strong>{pendingPlan.summary}</strong>
        <p>{pendingPlan.specialists.length} especialistas · {pendingPlan.tasks.length} tarefas na proposta do Maestro.</p>
        <div className="maestro-decision-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => onDecidePlan(false)}>Rejeitar plano</button>
          <button type="button" disabled={busy} onClick={() => onDecidePlan(true)}>Aplicar plano</button>
        </div>
      </>}
      {!pendingPlan && pendingApproval && <>
        <span className="maestro-command-label">Gate humano</span>
        <strong>{pendingApproval.title}</strong>
        <p>{pendingApproval.count > 1 ? `${pendingApproval.count} entregas aguardam sua decisão.` : 'Uma entrega aguarda sua decisão.'}</p>
        <div className="maestro-decision-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => onDecideApproval(false)}>Solicitar ajustes</button>
          <button type="button" disabled={busy} onClick={() => onDecideApproval(true)}>Aprovar entrega</button>
        </div>
      </>}
      {!pendingPlan && !pendingApproval && planning && <>
        <span className="maestro-command-label">Maestro em análise</span>
        <strong>Lendo o workspace</strong>
        <p>A proposta de squad e tarefas aparecerá aqui quando estiver pronta.</p>
      </>}
      {!pendingPlan && !pendingApproval && !planning && <>
        <span className="maestro-command-label">Próxima ação</span>
        <strong>{setupAction?.label ?? 'Descrever o resultado desejado'}</strong>
        <p>{setupAction?.detail ?? (workspaceReady ? projectGoal : 'Escolha um workspace para o Maestro poder planejar.')}</p>
      </>}
    </div>

    <div className="maestro-command-actions">
      <button type="button" disabled={idle ? actionRow.primary.disabled : plannerDisabled} onClick={idle ? primaryOnClick : onOpenPlanner}>{idle ? actionRow.primary.label : planning ? 'Planejando…' : 'Planejar missão'}</button>
      <button type="button" className="secondary" disabled={idle ? actionRow.secondary.disabled : busy} onClick={idle ? secondaryOnClick : onOpenTask}>{idle ? actionRow.secondary.label : 'Nova tarefa'}</button>
    </div>
    <small className="maestro-command-hint">O Maestro permanece na sala; planos e entregas são decididos dentro da revisão.</small>
  </section>
}
