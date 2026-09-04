import { useOperatorSession } from './operator-session'

export function OfficeHome() {
  const session = useOperatorSession()
  return <div className="view-page office-view">
    {session.recoveryPanel}
    {session.maestroPanel}
    {session.officeWorkspace}
    {session.showTaskForm && <div className="office-drawer">{session.taskForm}</div>}
  </div>
}
