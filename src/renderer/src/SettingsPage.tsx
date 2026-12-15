import { useOperatorSession } from './operator-session'
import { Button } from './ui'

export function SettingsPage() {
  const session = useOperatorSession()
  return <div className="view-page settings-view">
    <div className="view-heading">
      <div><span>Configurações</span><h2>Projeto, governança e auditoria</h2></div>
      <div>
        <Button variant="secondary" onClick={session.openProjectForm}>Editar projeto</Button>
        <Button variant="primary" disabled={session.busy} onClick={session.exportAudit}>Exportar auditoria</Button>
      </div>
    </div>
    {session.projectConfiguration}
    {!session.showPolicy && <Button variant="secondary" className="settings-open-policy" onClick={session.openPolicy}>Abrir governança</Button>}
    {session.policyConfiguration}
    {session.settingsSummary}
  </div>
}
