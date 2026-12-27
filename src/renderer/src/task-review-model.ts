import type { Agent, DomainEvent, Evidence, Execution, Task } from '../../shared/domain'
import { evaluateApprovalDiff, findGitDiffEvidence, hasUsableDiffContent, type ApprovalDiffDecision } from '../../shared/approval-diff'
import { commandMatchesVerification, parseVerificationCommands } from '../../shared/verification-command'
import { relativeTargetForExecution } from './activity-path'
import { formatFailureReason } from './failure-message'
import { taskCost, taskCostLabel } from './task-cost'

/** Marcador que o Main acrescenta ao patch cortado em 60.000 caracteres (git-workspace.ts). */
export const PATCH_TRUNCATION_MARKER = '… diff truncado'
const ACTIVE: ReadonlyArray<Execution['status']> = ['queued', 'starting', 'running']
const FAILED: ReadonlyArray<Execution['status']> = ['failed', 'cancelled', 'timed_out']
const USAGE_LIMIT_PAUSE_ERROR = 'Pausada: limite de uso'

/** Mesmo prefixo que o Main grava (main/verify-delivery.ts): resultado do teste rodado pelo app. */
export const appVerificationPrefix = (executionId: string) => `evidence:${executionId}:verification:`

export type WorkspaceMode = 'Separada para esta tarefa' | 'Compartilhada' | 'Não informado'
export type DiffCompleteness = 'partial' | 'possibly_incomplete' | 'as_recorded'
export type DiffLineKind = 'added' | 'removed' | 'context' | 'meta'
export interface DiffLine { kind: DiffLineKind; text: string }

export type ReviewState =
  | { kind: 'no_implementation'; otherKinds: Execution['kind'][] }
  | { kind: 'running' }
  | { kind: 'paused' }
  | { kind: 'failed'; reason?: string; permission: boolean }
  | { kind: 'no_diff'; shared: boolean; empty?: boolean; noCommit?: boolean }
  | { kind: 'diff'; evidence: Evidence; completeness: DiffCompleteness; lines: DiffLine[] }

export interface ReviewVerification {
  id: string
  /** `app`: teste que o Mirante rodou; `agent`: comando que o próprio agente rodou. */
  source: 'app' | 'agent'
  command: string
  status?: 'ok' | 'error'
  exitCode?: number
  content?: string
}

export interface ReviewerVerdict {
  approved: boolean
  notes: string
  occurredAt: string
}

export interface TaskReview {
  quick: boolean
  noTest?: boolean
  projectId: string
  taskId: string
  taskTitle: string
  taskStatus: Task['status']
  /** Soma de todas as execuções da tarefa (Dev, nova tentativa e Reviewer); ausente sem execuções. */
  costLabel?: string
  execution?: Execution
  agentName?: string
  activity?: NonNullable<Agent['currentActivity']>
  workspaceMode?: WorkspaceMode
  /** Há implementação mais nova que a fixada: o painel pede para fechar e reabrir. */
  newerAttempt: boolean
  state: ReviewState
  approvalDiff: ApprovalDiffDecision
  verifications: ReviewVerification[]
  /** Havia teste salvo, a entrega terminou e o app não rodou nenhum teste nela. */
  verificationNotRun?: boolean
  reviewerVerdict?: ReviewerVerdict
}

export interface ReviewInput {
  projectId: string | undefined
  task: Task | undefined
  executions: Execution[]
  evidence: Evidence[]
  agents: Agent[]
  events?: DomainEvent[]
  verificationCommand?: string
}

/** Implementação mais recente pela ordem de criação registrada na tarefa (task.executionIds). */
export function latestImplementationId(task: Task, executions: Execution[], projectId: string): string | undefined {
  const byId = new Map(executions.map((execution) => [execution.id, execution]))
  for (let index = task.executionIds.length - 1; index >= 0; index -= 1) {
    const execution = byId.get(task.executionIds[index])
    if (execution && execution.kind === 'implementation' && execution.taskId === task.id && execution.projectId === projectId) return execution.id
  }
  return undefined
}

export function workspaceModeOf(execution: Execution): WorkspaceMode {
  return execution.isolation === 'git_worktree' ? 'Separada para esta tarefa' : execution.isolation === 'shared' ? 'Compartilhada' : 'Não informado'
}

/** O corte agregado de 64.000 só acrescenta "…" e pode esconder o marcador do patch: reticências finais ficam ambíguas. */
export function diffCompleteness(content: string): DiffCompleteness {
  if (content.includes(PATCH_TRUNCATION_MARKER)) return 'partial'
  if (content.trimEnd().endsWith('…')) return 'possibly_incomplete'
  return 'as_recorded'
}

const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/

/**
 * Dentro de um trecho, o tamanho anunciado em `@@` diz quais linhas são conteúdo: `+++ x` ali é uma linha
 * adicionada que começa com `++ `, não um cabeçalho. Conteúdo sempre tem prefixo, então `@@` e `diff ` no
 * início da linha encerram o trecho mesmo quando o registro foi cortado.
 */
export function diffLines(content: string): DiffLine[] {
  let oldLeft = 0
  let newLeft = 0
  return content.split('\n').map((text) => {
    if (text.startsWith('@@') || text.startsWith('diff ')) {
      const hunk = HUNK.exec(text)
      oldLeft = hunk ? Number(hunk[1] ?? 1) : 0
      newLeft = hunk ? Number(hunk[2] ?? 1) : 0
      return { kind: 'meta', text }
    }
    if (oldLeft > 0 || newLeft > 0) {
      if (text.startsWith('+')) { newLeft -= 1; return { kind: 'added', text } }
      if (text.startsWith('-')) { oldLeft -= 1; return { kind: 'removed', text } }
      // "\ No newline at end of file" não é linha do arquivo.
      if (!text.startsWith('\\')) { oldLeft -= 1; newLeft -= 1 }
      return { kind: 'context', text }
    }
    if (text.startsWith('+++') || text.startsWith('---')) return { kind: 'meta', text }
    if (text.startsWith('+')) return { kind: 'added', text }
    if (text.startsWith('-')) return { kind: 'removed', text }
    return { kind: 'context', text }
  })
}

export interface DiffComment {
  id: string
  lineIndex: number
  file?: string
  excerpt: string
  body: string
}

/** Encontra o arquivo do diff correspondente à linha informada, lendo cabeçalhos `+++ b/...` ou `diff --git`. */
export function diffFileForLine(lines: readonly DiffLine[], index: number): string | undefined {
  for (let i = Math.min(index, lines.length - 1); i >= 0; i -= 1) {
    if (lines[i].kind !== 'meta') continue
    const text = lines[i].text
    if (text.startsWith('+++ b/')) return text.slice(6).trim()
    if (text.startsWith('+++ ') && text !== '+++ /dev/null') return text.slice(4).trim()
    const gitMatch = /^diff --git a\/.+ b\/(.+)$/.exec(text)
    if (gitMatch) return gitMatch[1].trim()
  }
  return undefined
}

/** Compila o resumo geral e os comentários por trecho em um pedido de ajuste estruturado para o Dev. */
export function compileAdjustmentReason(summary: string, comments: readonly DiffComment[]): string {
  const parts: string[] = []
  const trimmedSummary = summary.trim()
  if (trimmedSummary) parts.push(trimmedSummary)
  if (comments.length) {
    const formatted = comments.map((comment) => {
      const location = comment.file ? `\`${comment.file}\`` : `linha ${comment.lineIndex + 1}`
      const excerpt = comment.excerpt.trim()
      const snippet = excerpt ? ` (\`${excerpt.slice(0, 80)}\`)` : ''
      return `- ${location}${snippet}: ${comment.body.trim()}`
    })
    parts.push(`Comentários no diff:\n${formatted.join('\n')}`)
  }
  return parts.join('\n\n')
}

const PERMISSION = /permiss|EACCES|EPERM|permission denied/i

/**
 * Leitura de revisão da tarefa, só com a projeção já carregada do projeto ativo.
 * `pinnedExecutionId` é a implementação fixada ao abrir; execuções novas não a substituem.
 */
export function taskReview(input: ReviewInput, pinnedExecutionId?: string): TaskReview | undefined {
  const { projectId, task } = input
  if (!projectId || !task || task.projectId !== projectId) return undefined
  const latestId = latestImplementationId(task, input.executions, projectId)
  const executionId = pinnedExecutionId ?? latestId
  const execution = input.executions.find((item) => item.id === executionId && item.taskId === task.id && item.projectId === projectId && item.kind === 'implementation')
  const costLabel = taskCostLabel(taskCost(task.id, input.executions.filter((item) => item.projectId === projectId)))
  const base = { quick: task.mode === 'quick', noTest: !parseVerificationCommands(input.verificationCommand).length, projectId, taskId: task.id, taskTitle: task.title, taskStatus: task.status, ...(costLabel ? { costLabel } : {}), newerAttempt: Boolean(execution && latestId && latestId !== execution.id) }
  const approvalDiff = evaluateApprovalDiff({ projectId, taskId: task.id, execution, evidence: input.evidence })
  if (!execution) {
    const otherKinds = [...new Set(input.executions.filter((item) => item.taskId === task.id && item.projectId === projectId).map((item) => item.kind))]
    return { ...base, state: { kind: 'no_implementation', otherKinds }, approvalDiff, verifications: [] }
  }
  const agent = input.agents.find((item) => item.id === execution.agentId)
  const rawActivity = agent?.currentActivity?.executionId === execution.id ? agent.currentActivity : undefined
  const activity = rawActivity ? { ...rawActivity, target: relativeTargetForExecution(rawActivity.target, execution) } : undefined
  const configuredChecks = parseVerificationCommands(input.verificationCommand)
  const verifications: ReviewVerification[] = input.evidence
    .filter((item) => item.projectId === projectId && item.executionId === execution.id && item.id !== `evidence:${execution.id}:git-diff` && Boolean(item.command) && (
      item.kind === 'test' || configuredChecks.some((cmd) => commandMatchesVerification(item.command!, cmd))
    ))
    .map((item): ReviewVerification => ({
      id: item.id,
      source: item.id.startsWith(appVerificationPrefix(execution.id)) ? 'app' : 'agent',
      command: item.command!,
      ...(item.status ? { status: item.status } : {}),
      ...(item.exitCode !== undefined ? { exitCode: item.exitCode } : {}),
      ...(item.content ? { content: item.content } : {})
    }))
    .sort((a, b) => Number(b.source === 'app') - Number(a.source === 'app'))
  const latestReviewEvent = [...(input.events ?? [])]
    .reverse()
    .find((event) => event.type === 'review.completed' && event.projectId === projectId && (
      event.payload.subjectExecutionId === execution.id || (!event.payload.subjectExecutionId && event.payload.taskId === task.id)
    ))
  const reviewerVerdict: ReviewerVerdict | undefined = latestReviewEvent && typeof latestReviewEvent.payload.approved === 'boolean'
    ? {
        approved: latestReviewEvent.payload.approved,
        notes: typeof latestReviewEvent.payload.notes === 'string' ? latestReviewEvent.payload.notes : '',
        occurredAt: latestReviewEvent.occurredAt
      }
    : undefined
  const appRan = input.evidence.some((item) => item.projectId === projectId && item.executionId === execution.id && item.id.startsWith(appVerificationPrefix(execution.id)))
  const verificationNotRun = configuredChecks.length > 0 && execution.status === 'succeeded' && !appRan
  const view = { ...base, execution, agentName: agent?.name, activity, workspaceMode: workspaceModeOf(execution), approvalDiff, verifications, ...(verificationNotRun ? { verificationNotRun } : {}), ...(!base.quick && reviewerVerdict ? { reviewerVerdict } : {}) }
  const evidence = findGitDiffEvidence({ projectId, taskId: task.id, execution, evidence: input.evidence })
  if (evidence && hasUsableDiffContent(evidence)) {
    const content = evidence.content!
    return { ...view, state: { kind: 'diff', evidence, completeness: diffCompleteness(content), lines: diffLines(content) } }
  }
  if (ACTIVE.includes(execution.status)) return { ...view, state: { kind: 'running' } }
  if (execution.status === 'cancelled' && task.status === 'queued' && execution.error === USAGE_LIMIT_PAUSE_ERROR) {
    return { ...view, state: { kind: 'paused' } }
  }
  if (FAILED.includes(execution.status)) return { ...view, state: { kind: 'failed', reason: formatFailureReason(execution.error), permission: PERMISSION.test(execution.error ?? '') } }
  return {
    ...view,
    state: {
      kind: 'no_diff',
      shared: execution.isolation === 'shared',
      ...(evidence ? { empty: true } : {}),
      ...(execution.isolation === 'git_worktree' && !execution.commitSha ? { noCommit: true } : {})
    }
  }
}

export const shortSha = (sha: string) => sha.slice(0, 7)

/** Rótulo textual do estado do CI que pode aparecer no Quadro e nos detalhes do PR. */
export function pullRequestCiLabel(pullRequest: Pick<NonNullable<Execution['pullRequest']>, 'number' | 'checks'> | undefined): string | undefined {
  if (!pullRequest) return undefined
  const state = pullRequest.checks?.state
  if (state === 'pending') return `PR #${pullRequest.number} · CI rodando`
  if (state === 'passed') return `PR #${pullRequest.number} · CI passou`
  if (state === 'failed') return `PR #${pullRequest.number} · CI falhou`
  return `PR #${pullRequest.number}`
}

export interface PublishActions {
  preview?: import('../../shared/domain').PullRequestPreview
  opening: boolean
  /** Ainda conferindo se a entrega pode virar PR: a ação principal espera, para não trocar debaixo do clique. */
  checking?: boolean
  busy: boolean
  message?: string
  error?: string
  open(confirmed: boolean): void
  visit(): void
  refresh(): void
}

export interface ReviewPrimaryAction { id: 'approve' | 'approve_integrate' | 'integrate' | 'open_pr' | 'next'; label: string }
export interface ReviewActions {
  primary?: ReviewPrimaryAction
  secondary: Array<{ id: string; label: string }>
  close: { label: 'Fechar' }
}

/** O que está ao alcance da pessoa agora, além do que a revisão já registra. */
export interface ReviewActionContext {
  /** Há aprovação pendente desta execução. */
  pending?: boolean
  /** Entrega aprovada e ainda não integrada. */
  approved?: boolean
  /** A conferência no Git terminou e a integração pode ser oferecida. */
  integrationReady?: boolean
  /** Branch conferida, quando nada impede integrar agora. */
  integrableBranch?: string
  /** A conferência ainda não voltou: a ação principal não pode mudar debaixo do clique. */
  checking?: boolean
  /** A integração já falhou uma vez nesta entrega. */
  integrationFailed?: boolean
  /** Entrega concluída: a ação principal é seguir adiante. */
  nextLabel?: string
  publish?: Pick<PublishActions, 'preview' | 'opening' | 'checking'>
  commentCount?: number
  canContinue?: boolean
  canOpenFolder?: boolean
  canFixCi?: boolean
}

/** Quais ações a revisão oferece e qual delas é a principal (a única com fundo verde). */
export function reviewActions(review: Pick<TaskReview, 'execution'>, context: ReviewActionContext = {}): ReviewActions {
  const { pending = false, approved = false, integrationReady = false, publish, commentCount = 0 } = context
  const pr = review.execution?.pullRequest
  const published = Boolean(pr && pr.state !== 'closed')
  const viaPullRequest = Boolean(publish?.preview?.hasGitHub || publish?.opening)
  const integrable = approved && !published
  const updates = publish?.preview?.updates
  const secondary: ReviewActions['secondary'] = []
  const integrateLabel = context.integrationFailed ? 'Tentar integrar de novo' : context.integrableBranch ? `Integrar em ${context.integrableBranch}` : 'Integrar'

  if (review.execution && context.canOpenFolder) secondary.push({ id: 'open_folder', label: 'Abrir pasta' })
  if (review.execution && context.canContinue) secondary.push({ id: 'continue', label: 'Continuar no terminal' })
  if (pr && published) {
    const failed = pr.checks?.state === 'failed'
    secondary.push({ id: 'visit_pr', label: failed ? 'Ver no GitHub' : 'Abrir no GitHub' })
    if (!review.execution?.integratedAt) secondary.push({ id: 'refresh_pr', label: 'Conferir se já foi mergeado' })
    if (failed && pr.state === 'open' && context.canFixCi) secondary.push({ id: 'fix_ci', label: 'Pedir correção ao Dev' })
  }

  let primary: ReviewPrimaryAction | undefined
  if ((pending || integrable) && viaPullRequest) {
    primary = {
      id: 'open_pr',
      label: publish?.opening ? updates ? `Atualizando PR #${updates.number}…` : 'Abrindo PR…'
        : updates ? `Aprovar e atualizar PR #${updates.number}` : pending ? 'Aprovar e abrir PR' : 'Abrir PR'
    }
  } else if (pending) {
    primary = context.checking || publish?.checking ? { id: 'approve', label: 'Conferindo o projeto…' }
      : context.integrableBranch ? { id: 'approve_integrate', label: `Aprovar e integrar em ${context.integrableBranch}` }
        : { id: 'approve', label: integrationReady ? 'Só aprovar' : 'Aprovar entrega' }
  } else if (integrable && integrationReady) primary = { id: 'integrate', label: integrateLabel }
  else if (context.nextLabel) primary = { id: 'next', label: context.nextLabel }

  if (pending) {
    if (viaPullRequest && context.integrableBranch) secondary.push({ id: 'approve_integrate', label: `Aprovar e integrar em ${context.integrableBranch}` })
    if (primary?.id === 'approve_integrate') secondary.push({ id: 'approve', label: 'Só aprovar' })
    if (viaPullRequest) secondary.push({ id: 'approve', label: publish?.preview?.hasGitHub ? 'Só aprovar' : 'Aprovar entrega' })
    secondary.push({ id: 'adjust', label: `Pedir ajustes${commentCount ? ` (${commentCount})` : ''}` })
  } else if (integrable && integrationReady) {
    if (viaPullRequest) secondary.push({ id: 'integrate', label: integrateLabel })
    secondary.push({ id: 'refresh_git', label: 'Atualizar estado Git' })
  }
  return { ...(primary ? { primary } : {}), secondary, close: { label: 'Fechar' } }
}
