import type { OfficeAgent, OfficeCommandKind } from './office-scene-model'
import { stateLabels } from './Office'

export interface OfficeActionPanelProps {
  agent?: OfficeAgent
  busy: boolean
  onCommand: (kind: OfficeCommandKind, agent: OfficeAgent) => void
}

export function OfficeActionPanel({ agent, busy, onCommand }: OfficeActionPanelProps) {
  if (!agent) return <section className="office-selection-empty">
    <span className="office-selection-kicker">Comando contextual</span>
    <h2>Selecione um agente</h2>
    <p>Clique em um personagem ou percorra o escritório com Tab e as setas.</p>
    <ul>
      <li>O personagem seleciona a pessoa.</li>
      <li>A hot desk seleciona a tarefa.</li>
      <li>Esc fecha a seleção atual.</li>
    </ul>
  </section>

  const commands = agent.role === 'maestro'
    ? agent.commands.filter((command) => command.kind === 'inspect' || command.kind === 'send_instruction')
    : agent.commands

  return <section className="office-action-panel" aria-label={`Comandos de ${agent.name}`} aria-live="polite">
    <div className="office-selected-agent">
      <span>{agent.role}</span>
      <h2>{agent.name}</h2>
      <p><b className={`office-state-dot ${agent.visualState}`} />{stateLabels[agent.visualState]}</p>
      {agent.taskLabel && <small>{agent.taskLabel}</small>}
    </div>
    <div className="office-command-grid">
      {commands.map((command) => <button key={command.kind} type="button" className="office-command"
        disabled={busy || !command.enabled} aria-describedby={command.reason ? `reason-${agent.id}-${command.kind}` : undefined}
        onClick={() => onCommand(command.kind, agent)}>
        <span>{command.label}</span>
        {command.kind === 'inspect' && <kbd>I</kbd>}
        {command.kind === 'send_instruction' && <kbd>M</kbd>}
        {command.kind === 'assign_task' && <kbd>A</kbd>}
        {command.kind === 'consult_agent' && <kbd>C</kbd>}
        {command.kind === 'cancel_execution' && <kbd>×</kbd>}
        {command.reason && <small id={`reason-${agent.id}-${command.kind}`}>{command.reason}</small>}
      </button>)}
    </div>
    {agent.secondaryConsultations > 0 && <p className="office-secondary-run">+{agent.secondaryConsultations} consulta(s) paralela(s), sem clonar o personagem.</p>}
  </section>
}
