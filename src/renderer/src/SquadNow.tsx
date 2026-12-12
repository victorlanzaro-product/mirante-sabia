import type { OfficeAgent } from './office-scene-model'
import { stateLabels } from './Office'
import type { SquadNowRow } from './squad-now'
import { useEffect, useRef, useState } from 'react'
import { attentionReasonLabel } from './project-attention'

const relativeTime = (value: string) => { const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60000)); return minutes < 1 ? 'agora' : `há ${minutes} min` }

export function SquadNow({ rows, selectedAgentId, onSelect }: {
  rows: SquadNowRow[]
  selectedAgentId?: string
  onSelect: (agent: OfficeAgent) => void
}) {
  const previous = useRef(new Set<string>())
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    const current = new Set(rows.filter((row) => row.needsYou).map((row) => row.agent.id))
    const added = rows.filter((row) => current.has(row.agent.id) && !previous.current.has(row.agent.id))
    if (added.length) setAnnouncement(`${added.map((row) => row.agent.name).join(', ')} precisa de você.`)
    previous.current = current
  }, [rows])
  return <section className="squad-now" aria-label="Squad agora">
    <span className="sr-only" aria-live="polite">{announcement}</span>
    <header><h2>Squad agora</h2><span>{rows.length} agentes</span></header>
    <div className="squad-now-list">
      {rows.length ? rows.map(({ agent, activity, activityAt, currentActivity, activityCount, needsYou }) => <button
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
          {needsYou && <span className="squad-now-attention">Precisa de você: {attentionReasonLabel(needsYou.reason)} · {relativeTime(needsYou.since)}</span>}
          <span className="squad-now-activity">{currentActivity ? `${currentActivity.tool} · ${currentActivity.target} · Ações: ${activityCount}` : activity}{activityAt ? ` · ${new Date(activityAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        </span>
      </button>) : <p className="squad-now-empty">Os agentes aparecerão aqui quando o squad for criado.</p>}
    </div>
  </section>
}
