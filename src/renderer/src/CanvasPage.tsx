import { useOperatorSession } from './operator-session'

export function CanvasPage() {
  const session = useOperatorSession()
  return <div className="view-page canvas-view">
    <div className="view-heading">
      <div><span>Arquitetura do squad</span><h2>Conecte pessoas, papéis e rotas</h2></div>
      <div>
        <button className="secondary" onClick={session.toggleTaskForm}>Nova missão</button>
        <button onClick={session.toggleSquadForm}>Configurar squad</button>
      </div>
    </div>
    {session.taskForm}
    {session.squadConfiguration}
    {session.maestroChat}
    {session.maestroPanel}
    {session.canvasWorkspace}
  </div>
}
