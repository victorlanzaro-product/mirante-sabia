import { useState } from 'react'
import type { PermissionDecision, PermissionRequest } from '../../shared/domain'

interface Props {
  request: PermissionRequest
  name: string
  decide(decision: PermissionDecision): Promise<void>
}

export function PermissionCard({ request, name, decide }: Props) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  async function send(decision: PermissionDecision) {
    if (sending) return
    setSending(true)
    setError('')
    try { await decide(decision) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setSending(false) }
  }
  const title = 'permission-' + request.id
  return <section className="cz-permission" aria-labelledby={title}>
    <h3 id={title} tabIndex={-1}>{name} {request.command ? 'quer rodar um comando' : `pede permissão para usar ${request.tool}`}</h3>
    <pre><code>{request.command ?? request.target ?? request.tool}</code></pre>
    {request.description && <p><strong>Explicação do agente</strong> {request.description}</p>}
    {request.warning && <p>{request.warning}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="cz-actions">
      <button type="button" className="is-primary" disabled={sending} onClick={() => void send('allow_once')}>Permitir uma vez</button>
      {request.canAlwaysAllow && <button type="button" disabled={sending} onClick={() => void send('allow_always')}>Sempre neste projeto</button>}
      <button type="button" disabled={sending} onClick={() => void send('deny')}>Recusar</button>
    </div>
    {request.canAlwaysAllow && <small>“Sempre neste projeto” libera este mesmo comando daqui em diante, sem perguntar.</small>}
  </section>
}
