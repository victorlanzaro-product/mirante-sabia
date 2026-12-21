import type { ProviderId } from '../../shared/domain'
import type { UsageLimitItem } from './usage-limit-model'

export function UsageLimitNotice({ items, busyProvider, error, errorProvider, onRetry }: {
  items: UsageLimitItem[]
  busyProvider?: ProviderId
  error?: string
  errorProvider?: ProviderId
  onRetry: (provider: ProviderId) => void
}) {
  if (!items.length) return null
  return <section className="usage-limit-notice" role="status" aria-label="Pausa por limite de uso" aria-live="polite">
    {items.map((item, index) => <div className="usage-limit-item" key={item.provider}>
      <div className="usage-limit-copy"><strong>{item.title}</strong><span>{item.detail}</span></div>
      <button type="button" className={index === 0 ? 'is-primary' : undefined} disabled={busyProvider === item.provider} onClick={() => onRetry(item.provider)}>
        {busyProvider === item.provider ? 'Tentando…' : 'Tentar agora'}
      </button>
    </div>)}
    {error && items.some((item) => item.provider === errorProvider) && <p className="usage-limit-error" role="alert">{error}</p>}
  </section>
}
