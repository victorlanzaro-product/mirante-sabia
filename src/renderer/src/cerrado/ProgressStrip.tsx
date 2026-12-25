import type { ProgressStrip as Strip } from '../progress-strip-model'

/** Agora, Próximo e Você, no alto da conversa. Só informa: os botões ficam no pedido logo abaixo. */
export function ProgressStrip({ strip }: { strip: Strip }) {
  return <dl className="cz-strip" aria-label="Andamento do projeto">
    <div><dt>Agora</dt><dd>{strip.now}</dd></div>
    <div><dt>Próximo</dt><dd>{strip.next}</dd></div>
    <div className={strip.needsYou ? 'is-you' : undefined}><dt>Você</dt><dd>{strip.you}</dd></div>
  </dl>
}
