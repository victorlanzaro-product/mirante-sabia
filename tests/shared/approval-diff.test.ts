import { describe, expect, it } from 'vitest'
import type { Evidence, Execution } from '../../src/shared/domain'
import { evaluateApprovalDiff } from '../../src/shared/approval-diff'

const P = 'projeto-ficticio-a'
const at = '2026-12-15T10:00:00.000Z'

const exec = (id: string, extra: Partial<Execution> = {}): Execution => ({
  id, projectId: P, taskId: 't-1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, ...extra
})

const diff = (executionId: string, content: string, extra: Partial<Evidence> = {}): Evidence => ({
  id: `evidence:${executionId}:git-diff`, projectId: P, taskId: 't-1', executionId, kind: 'file', label: 'Diff Git · 1 arquivo(s)', content, createdAt: at, ...extra
})

describe('evaluateApprovalDiff', () => {
  it('permite aprovar em git_worktree quando há diff utilizável', () => {
    const decision = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree', commitSha: 'abc1234' }),
      evidence: [diff('run-1', ' a.ts | 1 +\n\n+const x = 1')]
    })
    expect(decision.allowed).toBe(true)
    expect(decision.hasDiff).toBe(true)
  })

  it('permite aprovar em git_worktree quando o diff foi cortado (60k ou 64k)', () => {
    const truncated60k = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree', commitSha: 'abc1234' }),
      evidence: [diff('run-1', '+linha\n… diff truncado')]
    })
    const truncated64k = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree', commitSha: 'abc1234' }),
      evidence: [diff('run-1', '+linha…')]
    })
    expect(truncated60k).toMatchObject({ allowed: true, hasDiff: true })
    expect(truncated64k).toMatchObject({ allowed: true, hasDiff: true })
  })

  it('bloqueia em git_worktree com commitSha mas sem evidência de diff', () => {
    const decision = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree', commitSha: 'abc1234' }),
      evidence: []
    })
    expect(decision).toMatchObject({ allowed: false, hasDiff: false, code: 'missing_diff' })
    if (!decision.allowed) expect(decision.reason).toMatch(/diff/i)
  })

  it('bloqueia em git_worktree quando o conteúdo do diff está vazio ou só com espaços', () => {
    const decision = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree', commitSha: 'abc1234' }),
      evidence: [diff('run-1', '   \n\t  ')]
    })
    expect(decision).toMatchObject({ allowed: false, hasDiff: false, code: 'empty_diff' })
    if (!decision.allowed) expect(decision.reason).toMatch(/vazio/i)
  })

  it('trata explicitamente execução em git_worktree que terminou sem commit (sem alterar arquivo)', () => {
    const decision = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree' }),
      evidence: []
    })
    expect(decision).toMatchObject({ allowed: false, hasDiff: false, code: 'no_commit_diff' })
    if (!decision.allowed) expect(decision.reason).toMatch(/Pedir ajustes/i)
  })

  it('ignora diff de outra execução, tarefa ou projeto', () => {
    const decision = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'git_worktree', commitSha: 'abc1234' }),
      evidence: [
        diff('run-2', '+outra'),
        diff('run-1', '+outra tarefa', { taskId: 't-2' }),
        diff('run-1', '+outro projeto', { projectId: 'outro' })
      ]
    })
    expect(decision).toMatchObject({ allowed: false, code: 'missing_diff' })
  })

  it('permite aprovar em projeto sem Git (shared) com aviso de ausência de diff', () => {
    const decision = evaluateApprovalDiff({
      projectId: P, taskId: 't-1',
      execution: exec('run-1', { isolation: 'shared' }),
      evidence: []
    })
    expect(decision).toMatchObject({ allowed: true, hasDiff: false })
    if (decision.allowed && !decision.hasDiff) expect(decision.warning).toMatch(/sem Git.*diff/i)
  })

  it('bloqueia quando a execução da aprovação não existe na projeção', () => {
    const decision = evaluateApprovalDiff({ projectId: P, taskId: 't-1', execution: undefined, evidence: [] })
    expect(decision).toMatchObject({ allowed: false, hasDiff: false, code: 'missing_execution' })
    if (!decision.allowed) expect(decision.reason).toMatch(/execução.*não foi encontrada/i)
  })

  it('execução antiga que existe sem isolation continua aprovável com aviso', () => {
    const decision = evaluateApprovalDiff({ projectId: P, taskId: 't-1', execution: exec('run-1'), evidence: [] })
    expect(decision).toMatchObject({ allowed: true, hasDiff: false })
  })
})
