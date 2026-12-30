import { useId } from 'react'
import type { ProjectInspection } from '../../../shared/bridge'
import type { AutonomyMode } from '../../../shared/mirante-intent'
import { API_KEY_PROVIDER, API_KEY_TOOL_LABEL, TOOL_CATALOG, type ConnectableProvider } from '../../../shared/tool-detection'
import { providerCanImplement } from '../../../shared/provider-capabilities'
import type { PrepareProjectDraft } from '../prepare-project-model'
import { useTexts } from '../idiomas/useTexts'
import { PROFILE_DECLARATION_NOTICE } from '../tool-status-model'
import { verificationFieldState } from '../VerificationCommandField'
import { Button, Field } from '../ui'
import { GitMissingNotice } from './GitMissingNotice'

export interface PrepareProjectCardProps {
  draft: PrepareProjectDraft
  /** Ferramentas conectadas neste computador. */
  readyTools: readonly ConnectableProvider[]
  /** Verificação das ferramentas ainda em andamento: não é o mesmo que nenhuma pronta. */
  checkingTools?: boolean
  hasTestSuggestion: boolean
  /** A pasta é reconhecidamente sem Git. Fica falso enquanto a inspeção não terminou. */
  notGit?: boolean
  onChooseOtherFolder?: () => void
  /** Presente só enquanto falta o Git no computador. */
  onGitFound?: (inspection: ProjectInspection) => void
  busy: boolean
  error?: string
  onChange: (draft: PrepareProjectDraft) => void
  onSubmit: () => void
}

const AUTONOMY_OPTIONS: ReadonlyArray<{ mode: AutonomyMode; label: string; detail: string }> = [
  { mode: 'approval', label: 'Sempre pedir minha aprovação', detail: 'Nada começa sem você aprovar o plano ou a tarefa.' },
  { mode: 'autonomous', label: 'Executar sozinho', detail: 'As tarefas começam sem perguntar. Aprovar a entrega continua com você.' }
]

type PrepareFieldsProps = Pick<PrepareProjectCardProps, 'draft' | 'readyTools' | 'checkingTools' | 'hasTestSuggestion' | 'busy' | 'onChange'> & { base: string }

export const canPrepare = ({ draft, readyTools, checkingTools = false, busy }: Pick<PrepareProjectCardProps, 'draft' | 'readyTools' | 'checkingTools' | 'busy'>): boolean =>
  !busy && !checkingTools && readyTools.some(providerCanImplement) && Boolean(draft.provider && providerCanImplement(draft.provider)) && verificationFieldState(draft.verificationCommand).valid

/** Campos do preparo, iguais no cartão da conversa e em "Ajustar" do onboarding. */
export function PrepareProjectFields({ base, draft, readyTools, checkingTools = false, hasTestSuggestion, busy, onChange }: PrepareFieldsProps) {
  const test = verificationFieldState(draft.verificationCommand)
  const preparationTools = readyTools.filter(providerCanImplement)
  const noTool = preparationTools.length === 0 && !checkingTools
  const update = (patch: Partial<PrepareProjectDraft>) => onChange({ ...draft, ...patch })
  return <>
    <Field id={`${base}-tool`} control="select" label="Ferramenta" value={draft.provider ?? ''} disabled={busy || checkingTools || noTool} onChange={(event) => update({ provider: event.target.value as ConnectableProvider })}>
      {checkingTools && readyTools.length === 0 && <option value="">Verificando…</option>}
      {noTool && <option value="">Nenhuma conectada</option>}
      {TOOL_CATALOG.filter((tool) => preparationTools.includes(tool.provider)).map((tool) => <option key={tool.provider} value={tool.provider}>{tool.name}</option>)}
      {preparationTools.includes(API_KEY_PROVIDER) && <option value={API_KEY_PROVIDER}>{API_KEY_TOOL_LABEL}</option>}
    </Field>
    <Field id={`${base}-model`} label="Modelo para o time (opcional)" value={draft.model} disabled={busy} maxLength={80} autoComplete="off" hint="Vale para todos os agentes. Vazio usa o modelo padrão da ferramenta. Dá para trocar um a um depois, em Configurações." onChange={(event) => update({ model: event.target.value })} />
    <Field
      id={`${base}-test`} label="Comando de teste" value={draft.verificationCommand} disabled={busy} autoComplete="off" spellCheck={false}
      hint={<>O Mirante roda este comando no seu computador, com as suas permissões, na cópia de trabalho do agente. Ele roda antes da revisão.{hasTestSuggestion && ' Sugerido a partir do projeto.'}</>}
      error={test.valid ? undefined : test.error}
      onChange={(event) => update({ verificationCommand: event.target.value })}
    />
    <fieldset className="cz-prepare-autonomy" disabled={busy}>
      <legend>Como o Mirante deve agir</legend>
      {AUTONOMY_OPTIONS.map((option) => <label key={option.mode}>
        <input type="radio" name={`${base}-autonomy`} value={option.mode} checked={draft.autonomy === option.mode} onChange={() => update({ autonomy: option.mode })} />
        <span>{option.label}<small>{option.detail}</small></span>
      </label>)}
    </fieldset>
  </>
}

/** Reúne conta, agentes, comando de teste e autonomia num único passo para um projeto novo. */
export function PrepareProjectCard({ draft, readyTools, checkingTools = false, hasTestSuggestion, notGit = false, onChooseOtherFolder, onGitFound, busy, error, onChange, onSubmit }: PrepareProjectCardProps) {
  const base = useId()
  const { noTest } = useTexts().onboarding.team
  const test = verificationFieldState(draft.verificationCommand)
  const preparationTools = readyTools.filter(providerCanImplement)
  const noTool = preparationTools.length === 0 && !checkingTools
  const canSubmit = canPrepare({ draft, readyTools, checkingTools, busy })
  return <form className="cz-welcome cz-prepare" aria-labelledby={`${base}-title`} onSubmit={(event) => { event.preventDefault(); if (canSubmit) onSubmit() }}>
    <strong id={`${base}-title`}>Preparar projeto</strong>
    <p>Confira e clique em Começar. Eu crio um Desenvolvedor e um Revisor se ainda faltarem.</p>
    <PrepareProjectFields {...{ base, draft, readyTools, checkingTools, hasTestSuggestion, busy, onChange }} />
    {test.effectiveValue === '' && <p className="cz-prepare-warning">{noTest}</p>}
    {onGitFound && <GitMissingNotice onFound={onGitFound} />}
    {notGit && <div className="cz-prepare-warning" role="alert">
      <p>Esta pasta não tem Git. O comando de teste não roda antes da revisão. Escolha a raiz de um projeto Git existente; o Mirante não inicia o Git automaticamente.</p>
      {onChooseOtherFolder && <button type="button" disabled={busy} onClick={onChooseOtherFolder}>Conferir de novo</button>}
    </div>}
    {checkingTools && readyTools.length === 0 && <p className="cz-prepare-warning" role="status">Verificando as ferramentas…</p>}
    {noTool && readyTools.includes('cursor-agent')
      ? <p className="cz-prepare-warning">Cursor só conversa e lê. Para escolher quem pode editar, conecte Claude ou Codex.</p>
      : noTool && <p className="cz-prepare-warning">Conecte uma ferramenta para começar.</p>}
    {error && <p className="cz-prepare-error" role="alert">{error}</p>}
    <small className="cz-prepare-note">{PROFILE_DECLARATION_NOTICE}</small>
    <div className="cz-welcome-actions"><Button type="submit" variant="primary" disabled={!canSubmit}>Começar</Button></div>
  </form>
}
