import type { OfficeAgent } from './office-scene-model'
import type { SquadNowRow } from './squad-now'
import { useEffect, useRef, useState } from 'react'
import { attentionReasonLabel } from './project-attention'
import { attentionAnnouncement } from './attention-announcements'

const relativeTime = (value: string, now = Date.now()) => { const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000)); return minutes < 1 ? 'agora' : minutes < 60 ? `há ${minutes} min` : minutes < 1440 ? `há ${Math.floor(minutes / 60)} h` : `há ${Math.floor(minutes / 1440)} d` }
const readableLabels: Record<string, string> = { 'aguardando você': 'Precisa de você', falhou: 'Falhou', pronto: 'Pronto', trabalhando: 'Trabalhando', ocioso: 'Ocioso', desconhecido: 'Sem sinal' }

export function SquadNow({ rows, selectedAgentId, onSelect, now = Date.now() }: {
  rows: SquadNowRow[]
  selectedAgentId?: string
  onSelect: (agent: OfficeAgent) => void
  now?: number
}) {
  const previous = useRef<Set<string> | null>(null)
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    const result = attentionAnnouncement(previous.current, rows.filter((row) => row.needsYou).map((row) => ({ id: row.agent.id, name: row.agent.name })))
    if (result.text) setAnnouncement(result.text)
    previous.current = result.ids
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
          <span className="squad-now-heading"><strong>{agent.name}</strong><span className={`squad-now-state ${agent.visualState}`}>{readableLabels[agent.readableState] ?? 'Sem sinal'}</span></span>
          <span className="squad-now-task">{agent.taskLabel ?? 'Sem tarefa atual'}</span>
          {needsYou && <span className="squad-now-attention">Precisa de você: {attentionReasonLabel(needsYou.reason)} · {relativeTime(needsYou.since, now)}</span>}
          <span className="squad-now-activity">{currentActivity ? `${currentActivity.tool} · ${currentActivity.target} · Ações: ${activityCount}` : activity}{activityAt ? ` · ${new Date(activityAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        </span>
      </button>) : <p className="squad-now-empty">Os agentes aparecerão aqui quando o squad for criado.</p>}
    </div>
  </section>
}
