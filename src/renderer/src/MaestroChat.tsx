import { useMemo, useState, type FormEvent } from 'react'
import type { Message } from '../../shared/domain'

export interface MaestroChatProps {
  messages: Message[]
  feedback?: string
  busy: boolean
  hasWorkspace: boolean
  hasPendingPlan: boolean
  hasActiveExecution: boolean
  selectedTarget?: { name: string; task?: string }
  onIntent: (text: string) => string | void | Promise<unknown>
}

function shortMessage(value: string): string {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length > 140 ? `${compact.slice(0, 137)}…` : compact
}

export function MaestroChat({ messages, feedback, busy, hasWorkspace, hasPendingPlan, hasActiveExecution, selectedTarget, onIntent }: MaestroChatProps) {
  const [draft, setDraft] = useState('')
  const [localTurns, setLocalTurns] = useState<Array<{ id: string; from: 'human' | 'maestro'; body: string }>>([])
  const conversation = useMemo(() => {
    const persisted = messages
      .filter((message) => (message.from === 'human' && message.to === 'maestro') || (message.from === 'maestro' && message.to === 'human'))
      .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
      .map((message) => ({ id: message.id, from: message.from, body: message.body }))
    return [...persisted, ...localTurns].slice(-6)
  }, [localTurns, messages])
  const lastBody = conversation.at(-1)?.body
  const liveFeedback = feedback && feedback !== lastBody ? feedback : undefined
  const dispatch = (text: string) => {
    const result = onIntent(text)
    if (typeof result === 'string') {
      setLocalTurns((turns) => [
        ...turns,
        { id: `local-chief-${turns.length}`, from: 'human', body: text },
        { id: `local-maestro-${turns.length}`, from: 'maestro', body: result }
      ])
    }
  }
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const text = draft.trim()
    if (!text || busy) return
    dispatch(text)
    setDraft('')
  }
  const quick = hasPendingPlan
    ? [['Aplicar este plano', 'Aplique o plano atual'], ['Ajustar o plano', 'Quero ajustar o plano atual']]
    : [['Planejar missão', 'Planeje uma nova missão'], ['Como está o fluxo?', 'Mostre o status do squad']]
  return <section className="maestro-chat" aria-label="Conversa com o Maestro">
    <div className="maestro-chat-heading"><div><span className="maestro-command-label">Linha direta</span><h3>Fale com o Maestro</h3></div><small>{selectedTarget ? `foco: ${selectedTarget.name}${selectedTarget.task ? ` · ${selectedTarget.task}` : ''}` : hasWorkspace ? 'workspace conectado' : 'workspace necessário para executar'}</small></div>
    <div className="maestro-chat-log" aria-live="polite">
      {!conversation.length && !liveFeedback && <p className="maestro-chat-empty">Descreva o resultado. O Maestro transforma sua intenção em plano, delegação ou intervenção.</p>}
      {conversation.map((message) => <div key={message.id} className={`maestro-chat-message ${message.from === 'human' ? 'from-chief' : 'from-maestro'}`}><span>{message.from === 'human' ? 'Você' : 'Maestro'}</span><p>{shortMessage(message.body)}</p></div>)}
      {liveFeedback && <div className="maestro-chat-feedback"><span>Maestro</span><p>{liveFeedback}</p></div>}
    </div>
    <div className="maestro-chat-quick" aria-label="Comandos rápidos">{quick.map(([label, value]) => <button type="button" className="secondary" key={label} disabled={busy} onClick={() => dispatch(value)}>{label}</button>)}{hasActiveExecution && <button type="button" className="secondary" disabled={busy} onClick={() => dispatch('Pause o fluxo atual')}>Pausar fluxo</button>}</div>
    <form className="maestro-chat-form" onSubmit={submit}><label htmlFor="maestro-chat-input">Comando ao Maestro</label><div><textarea id="maestro-chat-input" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ex.: priorize a autenticação e avise os impactos" rows={2} /><button type="submit" disabled={busy || !draft.trim()}>{busy ? 'Agindo…' : 'Enviar'}</button></div></form>
  </section>
}
