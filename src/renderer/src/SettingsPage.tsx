import { useOperatorSession } from './operator-session'

export function SettingsPage() {
  const session = useOperatorSession()
  return <div className="view-page settings-view">
    <div className="view-heading">
      <div><span>Configurações</span><h2>Projeto, governança e auditoria</h2></div>
      <div>
        <button className="secondary" onClick={session.openProjectForm}>Editar projeto</button>
        <button disabled={session.busy} onClick={session.exportAudit}>Exportar auditoria</button>
      </div>
    </div>
    {session.projectConfiguration}
    {!session.showPolicy && <button className="secondary settings-open-policy" onClick={session.openPolicy}>Abrir governança</button>}
    {session.policyConfiguration}
    {session.settingsSummary}
  </div>
}
