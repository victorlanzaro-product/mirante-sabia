import { miranteActionLabel, type MiranteAction } from '../../../shared/mirante-chat'
import { AGENT_SUGGESTIONS } from '../agent-suggestions'
import { renderInlineMarkdown } from '../inline-markdown'
import type { MiranteChatMessage } from '../mirante-chat-model'
import { Icon } from './icons'

const suggestionName = (id: string) => AGENT_SUGGESTIONS.find((item) => item.id === id)?.name

/** Callbacks da conversa com o Mirante; os botões só chamam, nunca agem sozinhos. */
export interface MiranteChatControls {
  onAction: (action: MiranteAction) => void
  onRetry: () => void
  onStop: () => void
  /** Id da única mensagem que pode ser refeita (a última, quando falhou ou foi interrompida). */
  retryableId?: string
  /** A última mensagem da conversa; sem ela, toda mensagem oferece as próprias ações. */
  latestId?: string
  /** Uma resposta está sendo escrita agora: não dá para refazer outra ao mesmo tempo. */
  answering: boolean
}

/** Corpo de uma resposta do Mirante: texto, aviso de falha, botões de ação e "Tentar de novo". */
export function MiranteReplyBody({ message, controls }: { message: MiranteChatMessage; controls?: MiranteChatControls }) {
  // Um botão antigo repetiria um pedido já feito: só a última mensagem oferece ação.
  const actions = !controls?.latestId || controls.latestId === message.id ? message.actions ?? [] : []
  const quick = actions.some((action) => action.type === 'quick_task')
  const canRetry = controls && controls.retryableId === message.id && !controls.answering
  return <>
    {message.body && <div className="cz-md">{renderInlineMarkdown(message.body)}</div>}
    {message.outcome && <p className={'cz-reply-outcome' + (message.outcome === 'failed' ? ' is-failed' : '')}>
      <Icon name={message.outcome === 'failed' ? 'cross' : 'clock'} size={16} />
      <span>{message.outcome === 'stopped' ? 'Resposta interrompida.' : message.failureReason ?? 'A resposta falhou.'}</span>
    </p>}
    {controls && (actions.length > 0 || canRetry) && <div className="cz-actions cz-reply-actions">
      {actions.map((action, index) => <button key={index} type="button" className={index === 0 ? 'cz-primary is-primary' : 'cz-outline'} onClick={() => controls.onAction(action)}>{quick && action.type === 'propose_plan' ? 'Planejar com revisão' : miranteActionLabel(action, suggestionName)}</button>)}
      {canRetry && <button type="button" className="cz-outline" onClick={controls.onRetry}>Tentar de novo</button>}
    </div>}
    {controls && quick && <p className="cz-reply-note">No Rápido, o Desenvolvedor começa agora e nenhum outro agente revisa. A entrega ainda espera a sua aprovação.</p>}
  </>
}

/**
 * Resposta sendo escrita. Fora de qualquer região aria-live de propósito: o leitor de tela
 * não lê palavra por palavra; o anúncio sai uma vez, quando termina.
 */
export function MiranteLiveBody({ text, onStop }: { text: string; onStop: () => void }) {
  return <div className="cz-live-reply" aria-busy="true">
    {text ? <div className="cz-md">{renderInlineMarkdown(text)}</div> : null}
    <p className="cz-thinking"><span className="cz-thinking-dots" aria-hidden="true"><i /><i /><i /></span>{text ? 'Mirante está escrevendo…' : 'Mirante está pensando…'}</p>
    <div className="cz-actions"><button type="button" className="cz-outline" aria-keyshortcuts="Escape" onClick={onStop}><Icon name="cross" size={16} />Parar <kbd>Esc</kbd></button></div>
  </div>
}
