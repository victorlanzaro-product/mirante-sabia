import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'text'
export type ButtonSize = 'sm' | 'md'

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Ícone decorativo antes do texto (fica `aria-hidden`). */
  icon?: ReactNode
  className?: string
}

/**
 * Botão retangular discreto (raio 6px). Desabilitado não usa opacidade: troca para fundo elevado e texto
 * secundário, que mantêm 4,5:1, e a borda forte mantém 3:1 (ver `usedPairs`).
 */
export function Button({ variant = 'secondary', size = 'md', icon, className, type = 'button', children, ...rest }: ButtonProps) {
  const roleClass = variant === 'primary' ? 'is-primary' : variant === 'text' ? 'is-quiet' : ''
  const classes = ['ui-button', `ui-button--${variant}`, `ui-button--${size}`, roleClass, className].filter(Boolean).join(' ')
  return <button type={type} className={classes} {...rest}>
    {icon !== undefined && <span className="ui-button-icon" aria-hidden="true">{icon}</span>}
    {children}
  </button>
}
