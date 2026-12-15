import type { ReactNode } from 'react'

export type NoticeTone = 'info' | 'warning' | 'error'

const noticeMeta: Record<NoticeTone, { glyph: string; label: string }> = {
  info: { glyph: 'i', label: 'Informação' },
  warning: { glyph: '!', label: 'Atenção' },
  error: { glyph: '⊘', label: 'Erro' }
}

export interface NoticeProps {
  tone?: NoticeTone
  title?: ReactNode
  children?: ReactNode
  /** Ações (botões) no pé do aviso. */
  actions?: ReactNode
  className?: string
}

/**
 * Aviso em faixa: ícone + tipo escrito, nunca só cor. Erro anuncia na hora (`role="alert"`);
 * informação e atenção usam `role="status"` (educado).
 */
export function Notice({ tone = 'info', title, children, actions, className }: NoticeProps) {
  const meta = noticeMeta[tone]
  return <div className={['ui-notice', `ui-notice--${tone}`, className].filter(Boolean).join(' ')} role={tone === 'error' ? 'alert' : 'status'}>
    <span className="ui-notice-icon" aria-hidden="true">{meta.glyph}</span>
    <div className="ui-notice-body">
      <p className="ui-notice-title"><span className="ui-visually-hidden">{meta.label}: </span>{title}</p>
      {children !== undefined && <div className="ui-notice-text">{children}</div>}
      {actions !== undefined && <div className="ui-notice-actions">{actions}</div>}
    </div>
  </div>
}

export interface EmptyStateProps {
  title: ReactNode
  children?: ReactNode
  /** Próximo passo possível (um botão), quando houver. */
  action?: ReactNode
  className?: string
}

/** Vazio que explica: o que falta e, se houver, o que fazer. */
export function EmptyState({ title, children, action, className }: EmptyStateProps) {
  return <div className={['ui-empty', className].filter(Boolean).join(' ')}>
    <p className="ui-empty-title">{title}</p>
    {children !== undefined && <p className="ui-empty-text">{children}</p>}
    {action !== undefined && <div className="ui-empty-action">{action}</div>}
  </div>
}
