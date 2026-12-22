import type { Evidence, Execution } from './domain'

export const gitDiffEvidenceId = (executionId: string): string => `evidence:${executionId}:git-diff`

export interface ApprovalDiffInput {
  projectId: string
  taskId: string
  execution: Execution | undefined
  evidence: Iterable<Evidence>
}

export type ApprovalDiffDecision =
  | { allowed: true; hasDiff: true; evidence: Evidence }
  | { allowed: true; hasDiff: false; warning: string }
  | { allowed: false; hasDiff: false; code: 'missing_diff' | 'empty_diff' | 'no_commit_diff' | 'missing_execution'; reason: string }

export function findGitDiffEvidence(input: ApprovalDiffInput): Evidence | undefined {
  if (!input.execution) return undefined
  const expectedId = gitDiffEvidenceId(input.execution.id)
  for (const item of input.evidence) {
    if (item.id === expectedId && item.executionId === input.execution.id && item.taskId === input.taskId && item.projectId === input.projectId) {
      return item
    }
  }
  return undefined
}

export function hasUsableDiffContent(evidence: Evidence | undefined): boolean {
  return typeof evidence?.content === 'string' && evidence.content.trim().length > 0
}

/**
 * Regra compartilhada entre Main e Renderer:
 * - Execução em worktree Git exige diff utilizável na evidência (diff cortado segue válido).
 * - Execução ausente da projeção bloqueia; execução antiga sem isolation segue aprovável com aviso.
 * - Projeto sem Git (cópia compartilhada ou sem isolamento registrado) segue aprovável com aviso.
 */
export function evaluateApprovalDiff(input: ApprovalDiffInput): ApprovalDiffDecision {
  if (!input.execution) {
    return {
      allowed: false, hasDiff: false, code: 'missing_execution',
      reason: 'Não é possível aprovar porque a execução desta entrega não foi encontrada no registro, então não há diff para conferir; use Pedir ajustes para devolver a tarefa.'
    }
  }
  const diffEvidence = findGitDiffEvidence(input)
  if (diffEvidence && hasUsableDiffContent(diffEvidence)) {
    return { allowed: true, hasDiff: true, evidence: diffEvidence }
  }
  if (input.execution?.isolation === 'git_worktree') {
    if (diffEvidence) {
      return {
        allowed: false, hasDiff: false, code: 'empty_diff',
        reason: 'Não é possível aprovar porque o diff registrado desta execução está vazio; use Pedir ajustes para devolver a tarefa.'
      }
    }
    if (!input.execution.commitSha) {
      return {
        allowed: false, hasDiff: false, code: 'no_commit_diff',
        reason: 'Não é possível aprovar sem diff visível porque nenhum commit ou alteração de arquivo foi registrado na pasta de trabalho desta tarefa; use Pedir ajustes para devolver a tarefa.'
      }
    }
    return {
      allowed: false, hasDiff: false, code: 'missing_diff',
      reason: 'Não é possível aprovar porque não há diff registrado para a pasta de trabalho desta tarefa; use Pedir ajustes para devolver a tarefa.'
    }
  }
  if (input.execution?.isolation === 'shared') {
    return {
      allowed: true, hasDiff: false,
      warning: 'Projeto sem Git: não há diff para conferir; ao aprovar, você confirma a entrega como está.'
    }
  }
  return {
    allowed: true, hasDiff: false,
    warning: 'Sem diff registrado para conferir; ao aprovar, você confirma a entrega como está.'
  }
}
