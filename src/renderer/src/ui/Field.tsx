import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

type Control =
  | ({ control?: 'input' } & InputHTMLAttributes<HTMLInputElement>)
  | ({ control: 'select'; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>)
  | ({ control: 'textarea' } & TextareaHTMLAttributes<HTMLTextAreaElement>)

export type FieldProps = Control & {
  /** Obrigatório: liga rótulo, dica e erro ao controle. */
  id: string
  label: ReactNode
  hint?: ReactNode
  /** Mensagem de erro; quando presente, o controle fica `aria-invalid`. */
  error?: ReactNode
  className?: string
}

/** Ids da dica e do erro, na ordem em que entram em `aria-describedby`. */
export const fieldDescriptionIds = (id: string, hint: boolean, error: boolean) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined

/** Campo: rótulo visível acima, controle, dica e erro (com ícone e texto) ligados por `aria-describedby`. */
export function Field(props: FieldProps) {
  const { id, label, hint, error, className, ...control } = props
  const describedBy = fieldDescriptionIds(id, hint !== undefined, error !== undefined)
  const shared = { id, 'aria-describedby': describedBy, 'aria-invalid': error !== undefined ? true : undefined, className: 'ui-field-control' }
  let element: ReactNode
  if (control.control === 'select') {
    const { control: _kind, children, ...rest } = control
    element = <select {...rest} {...shared}>{children}</select>
  } else if (control.control === 'textarea') {
    const { control: _kind, ...rest } = control
    element = <textarea {...rest} {...shared} />
  } else {
    const { control: _kind, ...rest } = control
    element = <input {...rest} {...shared} />
  }
  return <div className={['ui-field', error !== undefined && 'has-error', className].filter(Boolean).join(' ')}>
    <label className="ui-field-label" htmlFor={id}>{label}</label>
    {element}
    {hint !== undefined && <p id={`${id}-hint`} className="ui-field-hint">{hint}</p>}
    {error !== undefined && <p id={`${id}-error`} className="ui-field-error"><span aria-hidden="true">⊘</span> {error}</p>}
  </div>
}
