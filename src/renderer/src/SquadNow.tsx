import type { OfficeAgent } from './office-scene-model'
import { stateLabels } from './Office'
import type { SquadNowRow } from './squad-now'

export function SquadNow({ rows, selectedAgentId, onSelect }: {
  rows: SquadNowRow[]
  selectedAgentId?: string
  onSelect: (agent: OfficeAgent) => void
}) {
  return <section className="squad-now" aria-label="Squad agora">
    <header><h2>Squad agora</h2><span>{rows.length} agentes</span></header>
    <div className="squad-now-list">
      {rows.length ? rows.map(({ agent, activity, activityAt, currentActivity, activityCount }) => <button
        key={agent.id}
        type="button"
        className="squad-now-row"
        aria-label={`Inspecionar ${agent.name}`}
        aria-pressed={agent.id === selectedAgentId}
        onClick={() => onSelect(agent)}
      >
        <span className="squad-now-avatar" aria-hidden="true" style={{ backgroundColor: agent.appearance.shirt }}>
          <i className="squad-now-hair" style={{ backgroundColor: agent.appearance.hair }} />
          <i className="squad-now-face" style={{ backgroundColor: agent.appearance.skin }} />
        </span>
        <span className="squad-now-copy">
          <span className="squad-now-heading"><strong>{agent.name}</strong><span className={`squad-now-state ${agent.visualState}`}>{stateLabels[agent.visualState]}</span></span>
          <span className="squad-now-task">{agent.taskLabel ?? 'Sem tarefa atual'}</span>
          <span className="squad-now-activity">{currentActivity ? `${currentActivity.tool} · ${currentActivity.target} · Ações: ${activityCount}` : activity}{activityAt ? ` · ${new Date(activityAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        </span>
      </button>) : <p className="squad-now-empty">Os agentes aparecerão aqui quando o squad for criado.</p>}
    </div>
  </section>
}
