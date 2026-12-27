import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { taskStatusLabel } from './ade-model'
import { useTexts } from './idiomas/useTexts'
import { renderInlineMarkdown } from './inline-markdown'
import type { Execution, IntegrationPreview } from '../../shared/domain'
import { formatFailureReason } from './failure-message'
import { deliveryConclusion, summaryParts } from './delivery-conclusion-model'
import { integrationFeedback } from './integration-feedback'
import { paletteCssVariables } from './palette'
import { STAGE_NAMES } from './stage-names'
import { compileAdjustmentReason, diffFileForLine, pullRequestCiLabel, reviewActions, shortSha, type PublishActions, type DiffComment, type ReviewPrimaryAction, type ReviewVerification, type TaskReview } from './task-review-model'
import './task-review-comments.css'

const KIND_LABEL: Record<Execution['kind'], string> = { implementation: 'implementação', consultation: 'consulta', review: 'revisão', planning: 'planejamento', conversation: 'conversa' }
const STATUS_LABEL: Record<Execution['status'], string> = {
  queued: STAGE_NAMES.queue, starting: 'Iniciando', running: STAGE_NAMES.doing, succeeded: 'Concluída', failed: 'Falhou', cancelled: 'Cancelada', timed_out: 'Tempo esgotado'
}
const PROVIDER_LABEL: Record<string, string> = { 'codex-cli': 'Codex', 'claude-code': 'Claude Code', 'cursor-agent': 'Cursor CLI', 'openai-compatible': 'Compatível com OpenAI' }

/** Frase curta anunciada ao leitor de tela; nunca lê o diff. */
export function reviewAnnouncement(review: TaskReview): string {
  const state = review.state
  switch (state.kind) {
    case 'no_implementation': return 'Sem execução de implementação nesta tarefa.'
    case 'running': return 'Execução em andamento. Diff disponível ao concluir.'
    case 'paused': return 'Tarefa pausada por limite de uso; ela continua na fila.'
    case 'failed': return state.permission ? 'Falha registrada por falta de permissão.' : 'Falha registrada nesta execução.'
    case 'no_diff': return state.empty ? 'Diff registrado está vazio nesta execução.' : 'Sem diff registrado nesta execução.'
    case 'diff': return state.completeness === 'partial' ? 'Diff parcial registrado.' : state.completeness === 'possibly_incomplete' ? 'Diff registrado; prévia possivelmente incompleta.' : 'Diff registrado.'
  }
}

function Sha({ label, value, missing }: { label: string; value?: string; missing: string }) {
  return <div><dt>{label}</dt><dd>{value ? <code title={value} aria-label={`${label} ${value}`}>{shortSha(value)}</code> : missing}</dd></div>
}

function StateBody({
  review,
  canComment,
  selectedLineIndex,
  commentedLines,
  onSelectLine
}: {
  review: TaskReview
  canComment: boolean
  selectedLineIndex: number | null
  commentedLines: ReadonlySet<number>
  onSelectLine: (index: number) => void
}) {
  const state = review.state
  const execution = review.execution
  switch (state.kind) {
    case 'no_implementation':
      return <p className="task-review-note">Sem execução de implementação registrada.{state.otherKinds.length > 0 && <> Há {state.otherKinds.map((kind) => KIND_LABEL[kind]).join(', ')}, que não escreve diff.</>}</p>
    case 'running':
      return <p className="task-review-note">Diff disponível ao concluir.{execution?.commitSha && <> Commit registrado; a comparação ainda não chegou.</>}</p>
    case 'paused':
      return <p className="task-review-note">A tentativa foi pausada por limite de uso. A tarefa continua na fila.</p>
    case 'failed':
      return <div className="task-review-note"><p>{state.permission ? 'Sem permissão: a falha registrada cita acesso negado.' : 'Falha registrada ao preparar ou executar a entrega.'}</p>{state.reason && <p>Motivo registrado: {state.reason}</p>}</div>
    case 'no_diff': {
      const lead = state.shared
        ? 'Cópia compartilhada: esta execução não registra diff.'
        : state.empty
          ? 'Diff registrado está vazio nesta execução.'
          : state.noCommit
            ? 'Sem commit nem diff registrado nesta execução em pasta de trabalho separada.'
            : 'Sem diff registrado nesta execução.'
      return <p className="task-review-note">{lead} Ausência de diff não significa zero mudanças.</p>
    }
    case 'diff':
      return <>
        {state.completeness === 'partial' && <p className="task-review-warning" role="note">Diff parcial: o registro foi cortado e não mostra todas as mudanças.</p>}
        {state.completeness === 'possibly_incomplete' && <p className="task-review-warning" role="note">Prévia possivelmente incompleta: o registro termina em reticências e pode ter sido cortado.</p>}
        <p className="task-review-meta">{state.evidence.label} · registrado em {new Date(state.evidence.createdAt).toLocaleString('pt-BR')}</p>
        <p className="task-review-legend">Linhas com + foram adicionadas; linhas com − foram removidas.{canComment ? ' Para comentar, clique em uma linha ou tecle Enter ou Espaço com ela em foco.' : ''}</p>
        <pre className="task-review-diff" tabIndex={0} role="region" aria-label={canComment ? 'Diff registrado, linhas comentáveis' : 'Diff registrado, somente leitura'}>
          {state.lines.map((line, index) => {
            const interactive = canComment && line.kind !== 'meta' && line.text.trim().length > 0
            const active = selectedLineIndex === index
            const hasComment = commentedLines.has(index)
            return (
              <span
                key={index}
                className={`diff-${line.kind}${interactive ? ' is-commentable' : ''}${active ? ' is-selected' : ''}${hasComment ? ' has-comment' : ''}`}
                title={interactive ? 'Clique para comentar esta linha' : undefined}
                {...(interactive ? {
                  role: 'button',
                  tabIndex: 0,
                  'data-line-index': index,
                  onClick: () => onSelectLine(index),
                  onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    onSelectLine(index)
                  }
                } : {})}
              >
                {line.text}{'\n'}
              </span>
            )
          })}
        </pre>
      </>
  }
}

/** Só existe com uma aprovação pendente da execução exibida; sem ela o painel é somente leitura. */
export interface ReviewDecision {
  busy: boolean; adjust?: boolean; error?: string
  onDecide: (approved: boolean, reason?: string) => void
  /** Conferência do destino antes da decisão. Ausente em projeto sem Git. */
  integration?: { loading: boolean; preview?: IntegrationPreview; error?: string; projectName?: string; onApproveAndIntegrate: (input: ConfirmedIntegration) => void }
}
/** Exatamente o que a tela mostrou: se algo mudar até o clique valer, o app recusa. */
export interface ConfirmedIntegration { targetBranch: string; sourceCommitSha: string; targetHeadSha: string; humanConfirmed: true }
const confirmedInput = (preview: IntegrationPreview): ConfirmedIntegration => ({
  targetBranch: preview.targetBranch, sourceCommitSha: preview.sourceCommitSha, targetHeadSha: preview.targetHeadSha, humanConfirmed: true
})

function PublishButton({ publish, label, blocked }: { publish: PublishActions; label: string; blocked?: boolean }) {
  const [confirmed, setConfirmed] = useState(false)
  const { preview, opening } = publish
  return <>
    {preview?.updates ? <p>Vai atualizar o PR #{preview.updates.number}. O merge continua com você.</p>
      : preview?.baseBranch && <p>Vai para {preview.repository}, branch {preview.baseBranch}. O merge continua com você.</p>}
    {preview?.blockReason && <p role="alert">{preview.blockReason}</p>}
    {preview?.possibleSecret && <>
      <p className="task-review-warning">O diff parece conter uma senha ou chave.</p>
      <label><input type="checkbox" checked={confirmed} disabled={publish.busy} onChange={e => setConfirmed(e.target.checked)} />Conferi e quero publicar mesmo assim</label>
    </>}
    <button type="button" className="is-primary" disabled={opening || publish.busy || blocked || !preview?.available || (preview.possibleSecret && !confirmed)}
      onClick={() => publish.open(confirmed)}>{label}</button>
  </>
}

function CommentList({ comments, disabled, onRemove }: { comments: readonly DiffComment[]; disabled?: boolean; onRemove: (id: string) => void }) {
  if (!comments.length) return null
  return <section className="task-review-comments" aria-label="Comentários anexados ao diff">
    <strong>Comentários no diff ({comments.length})</strong>
    <ul>
      {comments.map((comment) => (
        <li key={comment.id}>
          <div>
            <code>{comment.file ?? `linha ${comment.lineIndex + 1}`}</code>
            {comment.excerpt.trim() && <small>{comment.excerpt.trim()}</small>}
            <p>{comment.body}</p>
          </div>
          <button type="button" disabled={disabled} onClick={() => onRemove(comment.id)}>Remover</button>
        </li>
      ))}
    </ul>
  </section>
}

function DecisionForm({ publish, primary, decision, review, comments }: {
  publish?: PublishActions
  primary: ReviewPrimaryAction
  decision: ReviewDecision
  review: TaskReview
  comments: readonly DiffComment[]
}) {
  const { adjustNotice } = useTexts().review
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const approval = review.approvalDiff
  const viaPullRequest = primary.id === 'open_pr'
  const checked = decision.integration?.preview
  const checking = primary.id === 'approve' && Boolean(decision.integration?.loading || publish?.checking)
  const canIntegrate = Boolean(checked?.canIntegrate) && !checking
  const blocked = decision.busy || publish?.opening || !approval.allowed
  useEffect(() => { if (decision.adjust) field.current?.focus() }, [decision.adjust])
  const approve = () => {
    if (!approval.allowed) return
    decision.onDecide(true)
  }
  const approveAndIntegrate = () => {
    if (blocked || !checked?.canIntegrate) return
    decision.integration!.onApproveAndIntegrate(confirmedInput(checked))
  }
  const adjust = () => {
    const compiled = compileAdjustmentReason(reason, comments)
    if (!compiled) { setMissing(true); field.current?.focus(); return }
    decision.onDecide(false, compiled)
  }
  return <section className="task-review-decision" aria-label="Sua decisão">
    <label htmlFor="review-reason">O que precisa mudar {comments.length ? '(opcional com comentários no diff)' : '(obrigatório para pedir ajustes)'}</label>
    <textarea id="review-reason" ref={field} value={reason} aria-invalid={missing || undefined} onChange={(event) => { setReason(event.target.value); setMissing(false) }} />
    {!approval.allowed && <p className="task-review-warning" role="alert">{approval.reason}</p>}
    {approval.allowed && !approval.hasDiff && <p className="task-review-warning" role="note">{approval.warning}</p>}
    {missing && <p role="alert">Escreva o que precisa mudar ou adicione um comentário no diff.</p>}
    {decision.error && <p role="alert">{decision.error}</p>}
    {checked?.blockReason && !viaPullRequest && <p className="task-review-warning" role="note">Dá para aprovar agora e integrar depois. {formatFailureReason(checked.blockReason)}</p>}
    {decision.integration?.error && !checked && !viaPullRequest && <p className="task-review-warning" role="note">Não foi possível conferir o projeto agora. Dá para aprovar e integrar depois. {formatFailureReason(decision.integration.error)}</p>}
    {canIntegrate && <Destination preview={checked!} projectName={decision.integration!.projectName} />}
    <p id="review-adjust-notice">{adjustNotice}</p>
    <div className="task-review-buttons">
      {publish && viaPullRequest && <PublishButton publish={publish} label={primary.label} blocked={!approval.allowed} />}
      {canIntegrate && <button type="button" className={viaPullRequest ? undefined : 'is-primary'} disabled={blocked} onClick={approveAndIntegrate}>Aprovar e integrar em {checked!.targetBranch}</button>}
      <button type="button" className={viaPullRequest || canIntegrate ? undefined : 'is-primary'} disabled={blocked || checking} onClick={approve}>{publish?.preview?.hasGitHub || canIntegrate ? 'Só aprovar' : primary.label}</button>
      <button type="button" aria-describedby="review-adjust-notice" disabled={decision.busy || publish?.opening} onClick={adjust}>Pedir ajustes{comments.length ? ` (${comments.length})` : ''}</button></div>
    <small>{publish?.preview?.hasGitHub ? 'Só aprovar registra sua decisão sem enviar nada ao GitHub.' : review.execution?.isolation === 'shared'
      ? 'Projeto sem Git: aprovar conclui a tarefa sem alteração no Git.'
      : canIntegrate ? 'Só aprovar registra sua decisão sem alterar o Git. Você pode integrar depois.'
      : 'Aprovar registra sua decisão sem alterar o Git. Depois você integra em uma ação separada.'}</small>
  </section>
}

/** Só existe para entregas aprovadas em pasta de trabalho separada ainda não integradas. */
export interface ReviewIntegration {
  busy: boolean
  loading?: boolean
  projectName?: string
  preview?: IntegrationPreview
  error?: string
  onIntegrate: (input: ConfirmedIntegration) => void
  onRefresh?: () => void
}

export interface ReviewTerminalContinuation {
  allowed: boolean
  busy?: boolean
  error?: string
  onContinue: () => void
}

export interface ReviewCiFixAction { onStart: () => Promise<void> }

type ReviewFolderEditorId = 'cursor' | 'vscode' | 'zed' | 'folder'
interface ReviewFolderEditorOption { id: ReviewFolderEditorId; label: string }

export interface ReviewFolderActions {
  editors: ReviewFolderEditorOption[]
  busy?: boolean
  error?: string
  onOpen: (editor: ReviewFolderEditorId) => void
}

function FolderActions({ folder }: { folder: ReviewFolderActions }) {
  const [editor, setEditor] = useState<ReviewFolderEditorId>('folder')
  useEffect(() => {
    if (!folder.editors.some((item) => item.id === editor)) setEditor(folder.editors[0]?.id ?? 'folder')
  }, [folder.editors, editor])
  if (!folder.editors.length) return null
  return <section className="task-review-section task-review-folder" aria-label="Abrir pasta desta tarefa">
    <h3>Abrir pasta desta tarefa</h3>
    <label>Editor<select aria-label="Editor" value={editor} onChange={(event) => setEditor(event.target.value as ReviewFolderEditorId)}>
      {folder.editors.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select></label>
    {folder.error && <p role="alert">{folder.error}</p>}
    <button type="button" disabled={folder.busy} onClick={() => folder.onOpen(editor)}>Abrir pasta</button>
  </section>
}

function IntegrationDetails({ integration }: { integration: ReviewIntegration }) {
  const preview = integration.preview
  const feedback = formatFailureReason(integrationFeedback(integration.error))
  return <>
    <h3>{feedback ? 'Aprovada, ainda não integrada' : 'Integrar entrega aprovada'}</h3>
    {integration.loading && <p className="task-review-note">Conferindo a entrega no Git…</p>}
    {feedback && <p className="task-review-warning" role="alert">{feedback}</p>}
    {preview && <>
      {preview.blockReason && <p className="task-review-warning" role="alert">{formatFailureReason(preview.blockReason)}</p>}
      <p className="task-review-path"><span>Projeto de destino</span><strong>{integration.projectName || 'Projeto atual'}</strong><code title={preview.targetWorkspacePath}>{preview.targetWorkspacePath}</code></p>
      <p className="task-review-path"><span>Branch de destino</span><strong><code>{preview.targetBranch || 'escolhida'}</code></strong></p>
      {preview.summary && <details className="task-review-summary"><summary>Resumo da entrega</summary><div>{renderInlineMarkdown(preview.summary)}</div></details>}
      <details className="task-review-summary">
        <summary>Detalhes técnicos</summary>
        <dl className="task-review-facts">
          <Sha label="SHA da entrega" value={preview.sourceCommitSha} missing="Indisponível" />
          <Sha label="Versão atual do projeto" value={preview.targetHeadSha} missing="Indisponível" />
        </dl>
        <p className="task-review-path"><span>Pasta da entrega</span><code title={preview.sourceWorktreePath}>{preview.sourceWorktreePath || 'Não informado'}</code></p>
      </details>
    </>}
    <small>A entrega será aplicada somente no projeto e na branch mostrados acima. Nada é enviado ao GitHub, e suas edições não são apagadas. Se houver conflito, a tela informa se o projeto voltou ao estado anterior ou o que conferir antes de continuar.</small>
  </>
}

function Destination({ preview, projectName }: { preview: IntegrationPreview; projectName?: string }) {
  return <p className="task-review-destination">Vai para o projeto <strong>{projectName || 'atual'}</strong>, branch <code>{preview.targetBranch || 'não informada'}</code>. Nada é enviado ao GitHub.</p>
}

function IntegrationActions({ integration, label, primary = true }: { integration: ReviewIntegration; label: string; primary?: boolean }) {
  const preview = integration.preview
  if (!preview) return null
  return <>
    <Destination preview={preview} projectName={integration.projectName} />
    <div className="task-review-buttons">
      <button type="button" className={primary ? 'is-primary' : undefined} disabled={integration.busy || integration.loading || !preview.canIntegrate} onClick={() => integration.onIntegrate(confirmedInput(preview))}>{label}</button>
      {integration.onRefresh && <button type="button" disabled={integration.busy || integration.loading} onClick={integration.onRefresh}>Atualizar estado Git</button>}
    </div>
  </>
}

function VerificationGroup({ title, items }: { title: string; items: ReviewVerification[] }) {
  if (!items.length) return null
  return <>
    <strong>{title}</strong>
    <ul>
      {items.map((item) => (
        <li key={item.id}>
          <code>{item.command}</code>
          <span> · {item.status === 'ok' ? 'passou' : item.status === 'error' ? 'falhou' : 'registrado'}{item.exitCode !== undefined ? ` (código ${item.exitCode})` : ''}</span>
          {item.content && (
            <details>
              <summary>Ver saída</summary>
              <pre>{item.content}</pre>
            </details>
          )}
        </li>
      ))}
    </ul>
  </>
}

export function TaskReviewDialog({ review, onClose, decision, integration, publish, continuation, folder, ciFix, pauseNotice, next }: { next?: { label: string; detail?: string; busy?: boolean; onNext: () => void }; publish?: PublishActions; review: TaskReview; onClose: () => void; decision?: ReviewDecision; integration?: ReviewIntegration; continuation?: ReviewTerminalContinuation; folder?: ReviewFolderActions; ciFix?: ReviewCiFixAction; pauseNotice?: string }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [comments, setComments] = useState<DiffComment[]>([])
  const [selectedLineIndex, setSelectedLineIndex] = useState<number | null>(null)
  const [commentDraft, setCommentDraft] = useState('')
  const [ciFixBusy, setCiFixBusy] = useState(false)
  const [ciFixError, setCiFixError] = useState<string>()
  useEffect(() => { if (!decision?.adjust) titleRef.current?.focus() }, [])
  useEffect(() => { setComments([]); setSelectedLineIndex(null); setCommentDraft('') }, [review.taskId, review.execution?.id])
  const execution = review.execution
  const diffState = review.state.kind === 'diff' ? review.state : null
  const pr = execution?.pullRequest
  const published = pr && pr.state !== 'closed'
  const { lead, full } = summaryParts(review.execution?.result?.summary)
  const conclusion = decision || integration ? undefined : deliveryConclusion(review)
  const wasConcluded = useRef(Boolean(conclusion))
  useEffect(() => {
    if (conclusion && !wasConcluded.current) titleRef.current?.focus()
    wasConcluded.current = Boolean(conclusion)
  }, [Boolean(conclusion)])
  const { primary, secondary, close } = reviewActions(review, {
    pending: Boolean(decision),
    approved: Boolean(integration),
    integrationReady: Boolean(integration?.preview ?? decision?.integration?.preview),
    checking: Boolean(decision?.integration?.loading),
    integrableBranch: decision ? decision.integration?.preview?.canIntegrate ? decision.integration.preview.targetBranch : undefined : integration?.preview?.targetBranch,
    integrationFailed: Boolean(integration?.error),
    nextLabel: conclusion && next?.label,
    publish,
    commentCount: comments.length,
    canContinue: continuation?.allowed,
    canOpenFolder: Boolean(folder?.editors.length),
    canFixCi: Boolean(ciFix)
  })
  const viaPullRequest = primary?.id === 'open_pr'
  const requestCiFix = async () => {
    if (!ciFix || ciFixBusy) return
    setCiFixBusy(true)
    setCiFixError(undefined)
    try { await ciFix.onStart() }
    catch (error) { setCiFixError(error instanceof Error ? error.message : String(error)) }
    finally { setCiFixBusy(false) }
  }
  const canComment = Boolean(decision && diffState && !publish?.opening)
  const commentedLines = new Set(comments.map((comment) => comment.lineIndex))
  const selectedLine = selectedLineIndex !== null && diffState ? diffState.lines[selectedLineIndex] : undefined
  const selectedFile = selectedLineIndex !== null && diffState ? diffFileForLine(diffState.lines, selectedLineIndex) : undefined

  /** Fecha o compositor e devolve o foco à linha, para o teclado continuar de onde estava. */
  const closeComposer = () => {
    dialogRef.current?.querySelector<HTMLElement>(`[data-line-index="${selectedLineIndex}"]`)?.focus()
    setCommentDraft('')
    setSelectedLineIndex(null)
  }
  const addComment = () => {
    if (selectedLineIndex === null || !selectedLine || !commentDraft.trim()) return
    setComments((current) => [
      ...current,
      {
        id: `comment-${Date.now()}-${current.length}`,
        lineIndex: selectedLineIndex,
        file: selectedFile,
        excerpt: selectedLine.text,
        body: commentDraft.trim()
      }
    ])
    closeComposer()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // O painel é modal: nenhum atalho (terminal, abas) recebe teclas enquanto ele está aberto.
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); if (!publish?.opening) onClose(); return }
    if (event.key !== 'Tab') return
    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, input:not(:disabled), [tabindex="0"]') ?? [])
    if (!focusable.length) return
    const first = focusable[0]; const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }
  return <div className="task-review-backdrop" style={paletteCssVariables}>
    <div ref={dialogRef} className="task-review" role="dialog" aria-modal="true" aria-labelledby="task-review-title" onKeyDown={onKeyDown}>
      <header>
        <h2 id="task-review-title" ref={titleRef} tabIndex={-1}>{conclusion ? conclusion.title : 'Revisar tarefa'} · {review.taskTitle}</h2>
        <button type="button" className="is-quiet" aria-label="Fechar a revisão" disabled={publish?.opening} onClick={onClose}>{close.label}</button>
      </header>
      <div className="task-review-body">
        <p className="sr-only" role="status">{reviewAnnouncement(review)}</p>
        {pauseNotice && <p className="task-review-warning" role="status">{pauseNotice}</p>}
        {review.newerAttempt && <p className="task-review-warning" role="note">Há uma tentativa mais nova desta tarefa. Feche e reabra para vê-la.</p>}
        {conclusion && <section className="task-review-conclusion" aria-label="Resumo da entrega">
          <dl>{conclusion.facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{renderInlineMarkdown(fact.value)}</dd></div>)}</dl>
          {conclusion.full && <details className="task-review-summary"><summary>Ver a explicação completa</summary><div>{renderInlineMarkdown(conclusion.full)}</div></details>}
        </section>}
        {continuation?.allowed && execution && <section className="task-review-section" aria-label="Continuar tarefa no terminal">
          <button type="button" disabled={continuation.busy} onClick={continuation.onContinue}>{continuation.busy ? 'Abrindo terminal…' : 'Continuar no terminal'}</button>
          {continuation.error && <p role="alert">{continuation.error}</p>}
        </section>}
        {publish?.message && <p role="status">{publish.message}</p>}
        {publish?.error && <p role="alert">{publish.error}</p>}
        {published && <section className="task-review-section">
          <h3>PR #{pr.number} {pr.state === 'open' ? 'aberto' : 'mergeado'}</h3>
          {pr.checks?.state === 'failed' && <>
            <p>{pullRequestCiLabel(pr)}</p>
            <ul className="task-review-failed-checks" aria-label="Checks de CI que falharam">{pr.checks.failed.map((check, index) => <li key={`${check.name}-${index}`}>{check.name}</li>)}</ul>
          </>}
          <button type="button" disabled={publish?.busy} onClick={publish?.visit}>{pr.checks?.state === 'failed' ? 'Ver no GitHub' : 'Abrir no GitHub'}</button>
          {!execution?.integratedAt && <button type="button" disabled={publish?.busy} onClick={publish?.refresh}>Conferir se já foi mergeado</button>}
          {pr.state === 'open' && pr.checks?.state === 'failed' && ciFix && <section className="task-review-ci-fix" aria-label="Corrigir falha de CI">
            <button type="button" disabled={ciFixBusy || Boolean(publish?.busy || publish?.opening)} onClick={() => { void requestCiFix() }}>{ciFixBusy ? 'Pedindo correção…' : 'Pedir correção ao Dev'}</button>
            <small>Usa uma rodada de IA.</small>
            {ciFixError && <p role="alert">{ciFixError}</p>}
          </section>}
        </section>}
        {!published && integration && <>
          {execution?.lastPullRequestError && <p role="alert">{execution.lastPullRequestError.reason}</p>}
          {!viaPullRequest && <section className="task-review-section" aria-label="Integrar entrega aprovada"><IntegrationDetails integration={integration} /></section>}
        </>}
        {decision && lead && <section className="task-review-lead" aria-label="O que mudou">
          <strong>O que mudou</strong>
          <div>{renderInlineMarkdown(lead)}</div>
          {full && <details className="task-review-summary"><summary>Ver a explicação completa</summary><div>{renderInlineMarkdown(full)}</div></details>}
        </section>}
        {review.quick && !conclusion && <p>Modo Rápido: sem revisão de IA. Confira o diff antes de aprovar.</p>}
        {review.quick && review.noTest && <p>Este projeto não tem teste automático.</p>}
        {review.reviewerVerdict && (
          <section className="task-review-verdict" aria-label="Parecer do Revisor">
            <strong>{review.reviewerVerdict.approved ? 'Parecer do Revisor: Aprovado' : 'Parecer do Revisor: Reprovado'}</strong>
            {review.reviewerVerdict.notes && (review.reviewerVerdict.approved
              ? <details className="task-review-summary"><summary>Ver o parecer</summary><div>{renderInlineMarkdown(review.reviewerVerdict.notes)}</div></details>
              : <div>{renderInlineMarkdown(review.reviewerVerdict.notes)}</div>)}
          </section>
        )}
        {review.verificationNotRun && <p className="task-review-empty" role="status">O app não rodou o teste nesta entrega.</p>}
        {review.verifications.length > 0 && (
          <section className="task-review-verifications" aria-label="Verificações executadas">
            {review.verifications.some((item) => item.source === 'app')
              ? <VerificationGroup title="Teste do projeto, rodado pelo app" items={review.verifications.filter((item) => item.source === 'app')} />
              : <VerificationGroup title={`Verificações registradas (${review.verifications.length})`} items={review.verifications} />}
          </section>
        )}
        <StateBody
          review={review}
          canComment={canComment}
          selectedLineIndex={selectedLineIndex}
          commentedLines={commentedLines}
          onSelectLine={(index) => { setSelectedLineIndex(index); setCommentDraft('') }}
        />
        {review.verifications.some((item) => item.source === 'app') && review.verifications.some((item) => item.source === 'agent') && <details className="task-review-summary"><summary>Comandos que o agente rodou</summary>
          <VerificationGroup title="Comandos do agente" items={review.verifications.filter((item) => item.source === 'agent')} />
        </details>}
        <details className="task-review-summary"><summary>Detalhes técnicos</summary>
          <dl className="task-review-facts">
            <div><dt>Tarefa</dt><dd>{taskStatusLabel(review.taskStatus, Boolean(integration))}</dd></div>
            {review.costLabel && <div><dt>Custo da tarefa</dt><dd>{review.costLabel}</dd></div>}
            {execution && <>
              <div><dt>Execução</dt><dd>{STATUS_LABEL[execution.status]} · tentativa {execution.attempt}</dd></div>
              <div><dt>Agente</dt><dd>{review.agentName ?? 'Não informado'} · {PROVIDER_LABEL[execution.provider] ?? execution.provider}{execution.model ? ` · ${execution.model}` : ''}</dd></div>
              <div><dt>Pasta de trabalho</dt><dd>{review.workspaceMode}</dd></div>
              <Sha label="Base" value={execution.isolationBaseSha} missing="Base indisponível" />
              <Sha label="Commit" value={execution.commitSha} missing="Sem commit registrado" />
              {execution.integratedAt && <div><dt>Integração</dt><dd>Integrada{execution.integratedBranch ? ` em ${execution.integratedBranch}` : ''}{execution.integratedHeadSha ? ` (${shortSha(execution.integratedHeadSha)})` : ''}</dd></div>}
              {review.activity && <div><dt>Atividade</dt><dd>{review.activity.tool} · {review.activity.target}</dd></div>}
            </>}
          </dl>
          {folder && execution && <FolderActions key={execution.id} folder={folder} />}
        </details>
        {canComment && selectedLineIndex !== null && selectedLine && (
          <div key={selectedLineIndex} className="task-review-line-composer" role="region" aria-label="Novo comentário no diff">
            <div className="task-review-line-composer-head">
              <strong>Comentar {selectedFile ? `${selectedFile} · ` : ''}linha {selectedLineIndex + 1}</strong>
              <code>{selectedLine.text.trim()}</code>
            </div>
            <textarea
              autoFocus
              rows={2}
              aria-label="Comentário para esta linha"
              value={commentDraft}
              placeholder="Descreva o ajuste esperado neste trecho…"
              onChange={(event) => setCommentDraft(event.target.value)}
            />
            <div className="task-review-line-composer-actions">
              <button type="button" onClick={closeComposer}>Cancelar</button>
              <button type="button" disabled={!commentDraft.trim()} onClick={addComment}>Adicionar comentário</button>
            </div>
          </div>
        )}
        {decision && <CommentList comments={comments} disabled={publish?.opening} onRemove={(id) => setComments((current) => current.filter((item) => item.id !== id))} />}
      </div>
      {!primary && !published && integration?.onRefresh && !integration.loading && !integration.preview && <footer className="task-review-actions"><div className="task-review-buttons"><button type="button" disabled={integration.busy} onClick={integration.onRefresh}>Conferir de novo</button></div></footer>}
      {primary && <footer className="task-review-actions">
        {decision
          ? <DecisionForm publish={publish} primary={primary} decision={decision} review={review} comments={comments} />
          : publish && viaPullRequest
            ? <>
                <div className="task-review-buttons"><PublishButton publish={publish} label={primary.label} /></div>
                {integration && <details className="task-review-summary"><summary>Outras opções</summary>
                  <section className="task-review-section" aria-label="Integrar entrega aprovada">
                    <IntegrationDetails integration={integration} />
                    <IntegrationActions primary={false} label={secondary.find((item) => item.id === 'integrate')?.label ?? 'Integrar'} integration={{ ...integration, busy: integration.busy || publish.opening }} />
                  </section>
                </details>}
              </>
            : integration ? <IntegrationActions integration={integration} label={primary.label} />
              : primary.id === 'next' && next && <>
                {next.detail && <p className="task-review-destination">{next.detail}</p>}
                <div className="task-review-buttons"><button type="button" className="is-primary" disabled={next.busy} onClick={next.onNext}>{primary.label}</button></div>
              </>}
      </footer>}
    </div>
  </div>
}
