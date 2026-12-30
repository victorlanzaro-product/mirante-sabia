import { useState } from 'react'
import type { Agent } from '../../shared/domain'
import type { ToolDetection, ToolProvider } from '../../shared/tool-detection'
import { applyRolePresetInputs, buildRolePresetPreview, buildTaskStartPreview, swapNeedsConfirmation } from './task-preview-model'
import { Button, Notice, Panel, PanelHeader } from './ui'

export interface RolePresetActionsProps {
  agents: readonly Agent[]
  detections: readonly ToolDetection[] | null
  busy: boolean
  initialPendingTarget?: ToolProvider | null
  onApplyPreset: (changes: Array<{ agentId: string; provider: ToolProvider; model: undefined }>) => void
}

export function RolePresetActions({
  agents,
  detections,
  busy,
  initialPendingTarget = null,
  onApplyPreset
}: RolePresetActionsProps) {
  const [pendingTarget, setPendingTarget] = useState<ToolProvider | null>(initialPendingTarget)
  const claudePreview = buildRolePresetPreview({ agents, targetProvider: 'claude-code', detections })
  const codexPreview = buildRolePresetPreview({ agents, targetProvider: 'codex-cli', detections })
  const activePreview = pendingTarget === 'claude-code' ? claudePreview : pendingTarget === 'codex-cli' ? codexPreview : null

  return <div className="role-preset-actions">
    <div className="role-preset-buttons">
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || claudePreview.alreadyApplied}
        onClick={() => setPendingTarget('claude-code')}
      >
        {claudePreview.actionLabel}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || codexPreview.alreadyApplied}
        onClick={() => setPendingTarget('codex-cli')}
      >
        {codexPreview.actionLabel}
      </Button>
    </div>

    {activePreview && <div className="role-preset-confirm" role="region" aria-label={`Prévia: ${activePreview.actionLabel}`}>
      <strong>Prévia · {activePreview.actionLabel}</strong>
      <small>Sem mudar escolhas existentes sem confirmação.</small>
      {!activePreview.targetReady && <Notice tone="warning" title={`${activePreview.targetLabel} não está pronto`}>
        A ferramenta escolhida ainda não está pronta. Você pode confirmar a troca agora e concluir o login depois em Configurações.
      </Notice>}
      <ul>
        {activePreview.items.map((item) => <li key={item.agentId}>
          <span>{item.roleLabel} ({item.agentName})</span>
          <small>
            {item.willChange
              ? `${item.fromLabel}${item.fromModel ? ` (${item.fromModel})` : ''} → ${item.toLabel} (modelo padrão)`
              : `Já usa ${item.toLabel} (sem alteração)`}
          </small>
        </li>)}
      </ul>
      <div className="role-preset-confirm-buttons">
        <Button
          variant="primary"
          size="sm"
          disabled={busy || activePreview.alreadyApplied}
          onClick={() => {
            onApplyPreset(applyRolePresetInputs(activePreview))
            setPendingTarget(null)
          }}
        >
          Confirmar troca
        </Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPendingTarget(null)}>
          Cancelar
        </Button>
      </div>
    </div>}
  </div>
}

export interface TaskStartPreviewProps {
  agents: readonly Agent[]
  taskAssigneeId?: string
  detections: readonly ToolDetection[] | null
  apiKeyConfigured?: boolean
  verificationCommand?: string
  busy: boolean
  onSwapAgentProvider: (input: { agentId: string; provider: ToolProvider; model?: string }) => void
  onApplyPreset: (changes: Array<{ agentId: string; provider: ToolProvider; model: undefined }>) => void
  onOpenSettings: () => void
  initialPendingSwapAgentId?: string | null
}

export function TaskStartPreview({
  agents,
  taskAssigneeId,
  detections,
  apiKeyConfigured,
  verificationCommand,
  busy,
  onSwapAgentProvider,
  onApplyPreset,
  onOpenSettings,
  initialPendingSwapAgentId = null
}: TaskStartPreviewProps) {
  const [pendingSwapAgentId, setPendingSwapAgentId] = useState<string | null>(initialPendingSwapAgentId)
  const preview = buildTaskStartPreview({ agents, taskAssigneeId, detections, verificationCommand, apiKeyConfigured })

  return <Panel labelledBy="task-start-preview-title" tone="raised" className="task-start-preview">
    <PanelHeader
      id="task-start-preview-title"
      level={4}
      title="Prévia antes de iniciar"
      meta={preview.hasUnreadyRole ? 'Há papel com ferramenta pendente' : 'Papéis prontos'}
    />
    <ul className="task-preview-roles">
      {preview.roles.map((role) => <li key={role.agentId} className={role.toolReady ? 'is-ready' : 'is-unready'}>
        <div className="task-preview-role-head">
          <strong>{role.roleLabel} · {role.agentName}</strong>
          <span>{role.providerLabel} · {role.modelLabel}</span>
        </div>
        <small>{role.permissions}</small>
        {!role.toolReady && role.unreadyMessage && <div className="task-preview-unready">
          <small>{role.unreadyMessage}</small>
          {role.swapTo
            ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => swapNeedsConfirmation(role) ? setPendingSwapAgentId(role.agentId) : onSwapAgentProvider({ agentId: role.agentId, provider: role.swapTo!.provider, model: undefined })}>
              {role.swapTo.label}
            </Button>
            : <Button variant="text" size="sm" disabled={busy} onClick={onOpenSettings}>
              Abrir Configurações
            </Button>}
        </div>}
        {pendingSwapAgentId === role.agentId && role.swapTo && role.explicitModel && <div className="role-preset-confirm" role="region" aria-label={`Confirmar troca de ${role.agentName}`}>
          <small>{role.agentName} usa o modelo {role.explicitModel}. Ao trocar para {role.swapTo.label.replace('Trocar para ', '')}, esse modelo será removido e o agente voltará ao modelo padrão da ferramenta.</small>
          <div className="role-preset-confirm-buttons">
            <Button variant="primary" size="sm" disabled={busy} onClick={() => { onSwapAgentProvider({ agentId: role.agentId, provider: role.swapTo!.provider, model: undefined }); setPendingSwapAgentId(null) }}>Confirmar troca</Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPendingSwapAgentId(null)}>Cancelar</Button>
          </div>
        </div>}
      </li>)}
    </ul>
    <Notice
      tone={preview.verificationStatus.allowed ? 'info' : 'warning'}
      title={preview.verificationStatus.allowed ? 'Verificação liberada' : 'Sem comando de verificação'}
    >
      {preview.verificationStatus.message}
    </Notice>
    <RolePresetActions
      agents={agents}
      detections={detections}
      busy={busy}
      onApplyPreset={onApplyPreset}
    />
  </Panel>
}
