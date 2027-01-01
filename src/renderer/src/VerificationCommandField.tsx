import { useEffect, useState } from 'react'
import { isVerificationCommand } from '../../shared/verification-command'
import { Button, Field, Notice } from './ui'

export const VERIFICATION_COMMAND_NOTICE =
  'O Mirante roda este comando sozinho depois de cada entrega, antes da revisão. Ele executa código do projeto, inclusive o que o agente escreveu, com as suas permissões: esse código consegue ler seus arquivos, como chaves SSH e credenciais de nuvem. Só salve um comando em projetos em que você confia. Deixe vazio para não rodar nada.'

export const VERIFICATION_COMMAND_NOTICE_TITLE = 'Este comando roda no seu computador, fora do isolamento'

export function VerificationCommandNotice() {
  return <Notice tone="warning" title={VERIFICATION_COMMAND_NOTICE_TITLE}>
    {VERIFICATION_COMMAND_NOTICE}
  </Notice>
}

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
    <VerificationCommandNotice />
  </div>
}
