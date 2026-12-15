import type { ReactNode } from 'react'

const cx = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ')

export interface PanelProps {
  /** Nome da região. Com `labelledBy`, use o id do título do `PanelHeader`. */
  label?: string
  labelledBy?: string
  /** `section` vira região nomeada; `div` só agrupa. */
  as?: 'section' | 'div' | 'aside'
  /** `raised` usa o fundo elevado (cartão dentro de painel). */
  tone?: 'surface' | 'raised'
  className?: string
  children: ReactNode
}

/** Painel: fundo de painel, borda fina de divisória e raio de 10px. */
export function Panel({ label, labelledBy, as: Tag = 'section', tone = 'surface', className, children }: PanelProps) {
  return <Tag className={cx('ui-panel', tone === 'raised' && 'ui-panel--raised', className)} aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy}>{children}</Tag>
}

export interface PanelHeaderProps {
  title: ReactNode
  /** Id do título, para `Panel labelledBy`. */
  id?: string
  /** Nível do título; o padrão é h2. */
  level?: 2 | 3 | 4
  /** Texto curto à direita do título (contagem, legenda). */
  meta?: ReactNode
  /** Ações à direita (botões de texto, menu). */
  actions?: ReactNode
}

export function PanelHeader({ title, id, level = 2, meta, actions }: PanelHeaderProps) {
  const Heading = `h${level}` as const
  return <header className="ui-panel-header">
    <Heading id={id} className="ui-panel-title">{title}</Heading>
    {meta !== undefined && <span className="ui-panel-meta">{meta}</span>}
    {actions !== undefined && <div className="ui-panel-actions">{actions}</div>}
  </header>
}
