import { useOperatorSession } from './operator-session'

export function ActivityPage() {
  const session = useOperatorSession()
  return <div className="view-page activity-view">
    {session.recoveryPanel}
    {session.operationsBoard}
    {session.activityTimeline}
  </div>
}
