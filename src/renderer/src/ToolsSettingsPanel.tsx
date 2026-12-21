import type { ToolDetection, ToolProvider } from '../../shared/tool-detection'
import { PROFILE_DECLARATION_NOTICE, toolStatusRows } from './tool-status-model'
import { Button, Notice, Panel, PanelHeader } from './ui'

export interface ToolsSettingsPanelProps {
  detections: readonly ToolDetection[] | null
  profiles: Partial<Record<ToolProvider, string>>
  workspaceReady: boolean
  busy: boolean
  checking: boolean
  /** Mensagem da última verificação que falhou (a tela não pode ficar em "Verificando…"). */
  error?: string | null
  onRecheck: () => void
  onDeclareProfile: (provider: ToolProvider) => void
}

export function ToolsSettingsPanel({
  detections,
  profiles,
  workspaceReady,
  busy,
  checking,
  error = null,
  onRecheck,
  onDeclareProfile
}: ToolsSettingsPanelProps) {
  const rows = toolStatusRows(detections, { profiles, workspaceReady, checking, failed: Boolean(error) && !detections })
  return <Panel labelledBy="tools-settings-title" className="tools-settings-panel">
    <PanelHeader
      id="tools-settings-title"
      title="Ferramentas locais"
      meta="Detecção sem enviar prompt"
      actions={<Button variant="secondary" size="sm" disabled={busy || checking} onClick={onRecheck}>{checking ? 'Verificando…' : 'Verificar novamente'}</Button>}
    />
    {error && <Notice tone="warning" title="Não foi possível verificar as ferramentas" actions={<Button variant="secondary" size="sm" disabled={busy || checking} onClick={onRecheck}>{checking ? 'Verificando…' : 'Verificar novamente'}</Button>}>
      {error}
    </Notice>}
    <div className="tools-status-list">
      {rows.map((row) => <article key={row.provider} className={`tool-status-card tone-${row.tone}`}>
        <div className="tool-status-head">
          <strong>{row.label}</strong>
          <span className={`tool-state-pill tone-${row.tone}`}>{row.stateLabel}</span>
        </div>
        <div className="tool-status-meta">
          {row.version && <small>Versão {row.version}</small>}
          <small>{row.checkedLabel}</small>
          {row.ready && <small>Perfil pessoal: {row.declaredProfile ?? 'não declarado'}</small>}
        </div>
        {row.detail && <p className="tool-status-detail">{row.detail}</p>}
        {row.capabilityNote && <p className="tool-capability-note" role="note">{row.capabilityNote}</p>}
        <p className="tool-status-next">{row.nextAction}</p>
        {row.loginCommand && <div className="tool-login-hint">
          <small>Entre pela própria CLI no terminal:</small>
          <code>{row.loginCommand}</code>
        </div>}
        {row.actionKind === 'recheck' && <div className="tool-status-action">
          <Button variant="secondary" size="sm" disabled={busy || checking} onClick={onRecheck}>
            {checking ? 'Verificando…' : row.actionLabel ?? 'Verificar novamente'}
          </Button>
        </div>}
        {row.actionKind === 'declare_profile' && <div className="tool-status-action">
          <Button variant="secondary" size="sm" disabled={busy || !workspaceReady} onClick={() => onDeclareProfile(row.provider)}>
            {row.actionLabel ?? 'Declarar perfil pessoal'}
          </Button>
        </div>}
      </article>)}
    </div>
    <Notice tone="info" title="Perfil declarado">{PROFILE_DECLARATION_NOTICE}</Notice>
  </Panel>
}
