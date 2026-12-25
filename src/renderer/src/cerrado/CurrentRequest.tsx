import { useEffect, useRef, useState } from 'react'
import type { OperationalRequest } from '../operational-projection'
import { currentRequestView, type CurrentRequestActionLabels } from '../current-request-model'
import { failureCause, failureHelp } from '../failure-help-model'
import { Icon } from './icons'

/** Uma falha se explica no próprio pedido: o que houve, o que fazer e o texto original recolhido. */
export interface FailureInfo { technical?: string; busy?: boolean; retry?: () => void }

export interface CurrentRequestAgent { id: string; name: string; sprite: string; state: string; activity?: string }

/** Frase do pedido como a pessoa lê no centro da tela. */
export const requestHeadline = (request: OperationalRequest) => request.kind === 'delivery_approval' ? 'A entrega está pronta para sua revisão.'
  : request.kind === 'delivery_integration' ? 'Entrega aprovada. Confira as opções de publicação e integração local.'
  : request.kind === 'plan' ? 'Há um plano aguardando sua decisão.'
  : request.kind === 'ci_fix' ? `${request.label}${request.detail ? ` · ${request.detail}` : ''}`
  : request.detail ?? request.label

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** O pedido que espera você no alto da Conversa: uma ação principal, o resto neutro. Só navega, nunca decide. */
export function CurrentRequest({ requests: allRequests, focus, agents, requestAction, requestPosition, workingCount, onOpenRequest, failureInfo, quiet }: {
  failureInfo?: (request: OperationalRequest) => FailureInfo
  /** A faixa de andamento já diz quem trabalha e que nada espera você. */
  quiet?: boolean
  requests: OperationalRequest[]
  focus: CurrentRequestAgent
  agents: CurrentRequestAgent[]
  requestAction: CurrentRequestActionLabels
  requestPosition?: string
  workingCount: number
  onOpenRequest: (request: OperationalRequest, adjust?: boolean) => void
}) {
  // A permissão do agente em foco já tem cartão próprio na conversa, com os botões de decidir.
  const requests = allRequests.filter((request) => request.kind !== 'permission' || request.agentId !== focus.id)
  const decidedBelow = !requests.length && allRequests.length > 0
  const active = focus.state === 'running' || focus.state === 'reviewing'
  const view = currentRequestView({
    requests, focusAgentId: focus.id, requestAction, workingAgentCount: workingCount,
    ...(active ? { activeAgent: { id: focus.id, name: focus.name, state: focus.state as 'running' | 'reviewing', liveActivity: focus.activity ?? '' } } : {})
  })
  const announced = useRef(new Set(allRequests.map((request) => request.id)))
  const [news, setNews] = useState('')
  useEffect(() => {
    const fresh = allRequests.find((request) => !announced.current.has(request.id))
    for (const request of allRequests) announced.current.add(request.id)
    if (fresh) setNews(`Novo pedido: ${requestHeadline(fresh)}`)
  }, [allRequests])
  const status = <span className="sr-only" role="status" aria-live="polite">{news}</span>

  if (decidedBelow || (quiet && view.kind !== 'request')) return status
  if (view.kind !== 'request') return <section className="cz-current is-quiet" aria-labelledby="cz-current-title">
    {view.kind === 'active' && <span className="cz-avatar is-current" aria-hidden="true"><img src={focus.sprite} alt="" draggable={false} /></span>}
    <div><h3 id="cz-current-title">{view.title}</h3>{view.detail && <p>{view.detail}</p>}</div>
    {status}
  </section>

  const request = requests.find((item) => item.id === view.primary.requestId)!
  const owner = agents.find((item) => item.id === view.agentId)
  const own = view.agentId === focus.id
  const failure = request.kind === 'failure' ? failureInfo?.(request) ?? {} : undefined
  const primary = failure?.retry ? { label: 'Tentar de novo', run: failure.retry }
    : { label: request.needsYou.action === 'open_settings' ? 'Abrir Configurações' : failure ? 'Ver histórico' : view.primary.label, run: () => onOpenRequest(request) }
  return <section className="cz-current" aria-labelledby="ade-request-title">
    {owner && <span className="cz-avatar is-current" aria-hidden="true"><img src={owner.sprite} alt="" draggable={false} /></span>}
    <div>
      {!own && owner && <small className="cz-current-owner">Pedido de {owner.name}</small>}
      <h3 id="ade-request-title" tabIndex={-1}>{failure ? 'O trabalho parou antes de terminar.' : sentence(requestHeadline(request))}{positionTag(requestPosition)}</h3>
      {failure && <><p><strong>O que houve: </strong>{failureCause(request.detail ?? request.label)}</p><p><strong>O que fazer: </strong>{failureHelp(request.detail)}</p></>}
      {view.facts.length > 0 && <ul className="cz-current-facts">{view.facts.map((fact) => <li key={fact.text} className={`is-${fact.tone}`}>{fact.text}</li>)}</ul>}
      {view.diff.length > 0 && <pre className="cz-current-diff" tabIndex={0}>{view.diff.map((line, index) => <span key={index} className={`is-${line.kind}`}>{line.kind === 'add' ? '+ ' : line.kind === 'del' ? '− ' : '  '}{line.text}{'\n'}</span>)}</pre>}
      <div className="cz-actions">
        <button type="button" className="cz-primary is-primary" disabled={failure?.busy} onClick={primary.run}>{(request.kind === 'delivery_approval' || request.kind === 'delivery_integration') && <Icon name="check" />}{primary.label}</button>
        {view.secondary.map((item) => <button key={item.action} type="button" className="cz-outline" onClick={() => onOpenRequest(request, true)}><Icon name="pencil" />{item.label}</button>)}
        {view.diffHasMore && <button type="button" className="cz-outline" onClick={() => onOpenRequest(request)}>Ver tudo</button>}
      </div>
      {(failure?.technical ?? (failure && request.detail)) && <details className="cz-technical"><summary>Detalhes técnicos</summary><pre tabIndex={0}>{failure!.technical ?? request.detail}</pre></details>}
    </div>
    {status}
  </section>
}

const positionTag = (position?: string) => position ? <small> Pedido {position}</small> : null
