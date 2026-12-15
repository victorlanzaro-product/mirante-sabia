import { useEffect, useState } from 'react'
import { isVerificationCommand } from '../../shared/verification-command'
import { Button, Field, Notice } from './ui'

export const VERIFICATION_COMMAND_NOTICE =
  'O agente poderá rodar esse comando sem perguntar e ele executa código do projeto, inclusive o que o próprio agente escreveu. Deixe vazio para retirar a permissão.'

export interface VerificationFieldState {
  effectiveValue: string
  valid: boolean
  dirty: boolean
  willRevoke: boolean
  showSuggestion: boolean
  error?: string
}

export function verificationFieldState(draft: string, saved?: string, suggestion?: string): VerificationFieldState {
  const effectiveValue = draft.trim()
  const savedValue = (saved ?? '').trim()
  const valid = effectiveValue === '' || isVerificationCommand(effectiveValue)
  const dirty = effectiveValue !== savedValue
  const willRevoke = effectiveValue === '' && savedValue !== ''
  const showSuggestion = Boolean(suggestion && isVerificationCommand(suggestion) && effectiveValue !== suggestion)
  return {
    effectiveValue,
    valid,
    dirty,
    willRevoke,
    showSuggestion,
    error: valid ? undefined : 'Use apenas palavras simples separadas por espaço, sem encadear comandos ou redirecionar.'
  }
}

export interface VerificationCommandFieldProps {
  id?: string
  savedCommand?: string
  suggestedCommand?: string
  busy: boolean
  disabled?: boolean
  onSave: (command: string) => void
}

export function VerificationCommandField({
  id = 'verification-command',
  savedCommand,
  suggestedCommand,
  busy,
  disabled = false,
  onSave
}: VerificationCommandFieldProps) {
  // Começa sempre com o valor explicitamente salvo (vazio por padrão); nunca preenche nem salva sozinho.
  const [draft, setDraft] = useState(savedCommand ?? '')
  useEffect(() => { setDraft(savedCommand ?? '') }, [savedCommand])

  const state = verificationFieldState(draft, savedCommand, suggestedCommand)
  const canSubmit = !busy && !disabled && state.valid && state.dirty

  return <div className="verification-command-field">
    <Field
      id={id}
      label="Comando de verificação"
      hint={savedCommand ? `Liberado atualmente: ${savedCommand}` : 'Vazio por padrão: nenhum comando liberado.'}
      error={state.error}
      type="text"
      value={draft}
      disabled={busy || disabled}
      placeholder="Deixe vazio ou digite ex.: npm test"
      onChange={(event) => setDraft(event.target.value)}
    />
    <div className="verification-command-actions">
      <Button
        variant="primary"
        size="sm"
        disabled={!canSubmit}
        onClick={() => onSave(state.effectiveValue)}
      >
        {state.willRevoke ? 'Retirar permissão' : 'Salvar comando'}
      </Button>
      {savedCommand && !state.willRevoke && <Button
        variant="text"
        size="sm"
        disabled={busy || disabled}
        onClick={() => { setDraft(''); onSave('') }}
      >
        Retirar permissão
      </Button>}
    </div>
    {state.showSuggestion && suggestedCommand && <div className="verification-suggestion">
      <small>Sugestão encontrada no package.json: <code>{suggestedCommand}</code> (confirme clicando em Salvar comando).</small>
      <Button
        variant="text"
        size="sm"
        disabled={busy || disabled}
        onClick={() => setDraft(suggestedCommand)}
      >
        Usar sugestão
      </Button>
    </div>}
    <Notice tone="warning" title="Permissão de execução automática">
      {VERIFICATION_COMMAND_NOTICE}
    </Notice>
  </div>
}
