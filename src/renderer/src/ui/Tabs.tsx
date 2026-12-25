import type { KeyboardEvent, ReactNode } from 'react'

export interface TabItem<T extends string> { id: T; label: ReactNode }

/** Setas, Home e End movem entre as abas em ciclo (padrão WAI-ARIA de abas com ativação automática). */
export function nextTabForKey<T extends string>(items: ReadonlyArray<Pick<TabItem<T>, 'id'>>, current: T, key: string): T | undefined {
  const index = items.findIndex((item) => item.id === current)
  const last = items.length - 1
  const next = key === 'ArrowRight' ? (index + 1) % items.length
    : key === 'ArrowLeft' ? (index - 1 + items.length) % items.length
    : key === 'Home' ? 0
    : key === 'End' ? last
    : undefined
  return next === undefined ? undefined : items[next].id
}

export interface TabsProps<T extends string> {
  items: ReadonlyArray<TabItem<T>>
  /** Aba marcada; `undefined` quando a visão atual não é nenhuma das abas (o foco de Tab cai na primeira). */
  selected?: T
  onSelect: (id: T) => void
  /** Nome acessível da lista de abas. */
  label: string
  /** Id de cada aba (o foco por teclado usa `document.getElementById`). */
  tabId: (id: T) => string
  /** Id do painel controlado. */
  panelId: string
  className?: string
  tabClassName?: string
}

/**
 * Abas no padrão WAI-ARIA: `tablist` > `tab` com `aria-selected`, `aria-controls` e roving tabindex.
 * Um só marcador de aba ativa: o sublinhado menta de `ui.css`.
 */
export function Tabs<T extends string>(props: TabsProps<T>) {
  const { items, selected } = props
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: T) => {
    const next = nextTabForKey(items, id, event.key)
    if (!next) return
    event.preventDefault()
    props.onSelect(next)
    document.getElementById(props.tabId(next))?.focus()
  }
  return <div className={['ui-tabs', props.className].filter(Boolean).join(' ')} role="tablist" aria-label={props.label}>
    {items.map(({ id, label }, index) => {
      const isSelected = selected === id
      return <button key={id} id={props.tabId(id)} type="button" role="tab" aria-selected={isSelected} aria-controls={props.panelId}
        tabIndex={isSelected || (selected === undefined && index === 0) ? 0 : -1}
        className={['ui-tab', props.tabClassName, isSelected && 'is-selected'].filter(Boolean).join(' ')}
        onClick={() => props.onSelect(id)} onKeyDown={(event) => onKeyDown(event, id)}>{label}</button>
    })}
  </div>
}
