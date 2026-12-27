import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import {
  bootstrapProject,
  createProject,
  createTask,
  decideHumanApproval,
  integrateExecution,
  previewIntegration
} from '../../src/main/command-service'
import { deleteProjectHistory } from '../../src/main/history-service'
import { commitWriterWorkspace, prepareWriterWorkspace } from '../../src/main/git-workspace'
import { createWorkspaceCleanup } from '../../src/main/workspace-cleanup'
import { configurePolicy } from '../../src/main/policy-service'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { LEGACY_PROJECT_ID, type Approval, type DomainEvent, type Evidence, type Execution } from '../../src/shared/domain'

const tempDirs: string[] = []

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
}

function createTempRepo(initialFiles: Record<string, string> = { 'README.md': '# Fictício\n' }): string {
  const dir = mkdtempSync(join(tmpdir(), 'mirante-g4-repo-'))
  tempDirs.push(dir)
  git(dir, ['init', '-b', 'main'])
  git(dir, ['config', 'user.name', 'Teste Fictício'])
  git(dir, ['config', 'user.email', 'teste@ficticio.local'])
  for (const [name, content] of Object.entries(initialFiles)) {
    writeFileSync(join(dir, name), content, 'utf8')
  }
  git(dir, ['add', '-A'])
  git(dir, ['commit', '-m', 'chore: commit inicial fictício'])
  return dir
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore cleanup */ }
  }
})

async function setupPendingGitDelivery(options: {
  initialFiles?: Record<string, string>
  worktreeChanges: Record<string, string>
  taskTitle?: string
  projectId?: string
}) {
  const repo = createTempRepo(options.initialFiles)
  const bus = new EventBus(new MemoryEventRepository())
  const projectId = options.projectId ?? LEGACY_PROJECT_ID
  if (projectId === LEGACY_PROJECT_ID) {
    await bootstrapProject(bus, { squad: 'example' })
  } else {
    await bootstrapProject(bus, { squad: 'example' })
    await createProject(bus, { name: 'Projeto Fictício B', workspacePath: repo }, { squad: 'example' })
  }
  const { taskId } = await createTask(bus, {
    projectId,
    title: options.taskTitle ?? 'Entrega fictícia em worktree',
    objective: 'Validar aprovação separada de integração',
    acceptanceCriteria: ['Diff revisado']
  })
  const executionId = `exec-${taskId}`
  const prepared = await prepareWriterWorkspace(repo, executionId)
  tempDirs.push(prepared.path)
  for (const [name, content] of Object.entries(options.worktreeChanges)) {
    writeFileSync(join(prepared.path, name), content, 'utf8')
  }
  const commitSha = (await commitWriterWorkspace(prepared, options.taskTitle ?? 'Entrega fictícia'))!
  const occurredAt = '2026-12-15T12:00:00.000Z'
  const execution: Execution = {
    id: executionId,
    projectId,
    taskId,
    kind: 'implementation',
    agentId: 'dev',
    provider: 'codex-cli',
    status: 'succeeded',
    attempt: 1,
    workspacePath: prepared.path,
    baseWorkspacePath: prepared.basePath,
    isolation: 'git_worktree',
    isolationBaseSha: prepared.initialHead,
    commitSha,
    startedAt: occurredAt,
    finishedAt: occurredAt,
    result: { summary: 'Implementação fictícia concluída.', evidenceIds: [`evidence:${executionId}:git-diff`] }
  }
  const diffEvidence: Evidence = {
    id: `evidence:${executionId}:git-diff`,
    projectId,
    taskId,
    executionId,
    kind: 'file',
    label: 'Diff Git · 1 arquivo(s)',
    content: '+conteudo ficticio',
    createdAt: occurredAt
  }
  const approval: Approval = {
    id: `approval-${taskId}`,
    projectId,
    taskId,
    executionId,
    status: 'pending',
    requestedBy: 'maestro',
    requestedAt: occurredAt
  }
  const publish = (type: DomainEvent['type'], payload: Record<string, unknown>) =>
    bus.publish({ id: `${type}-${Math.random().toString(36).slice(2)}`, type, projectId, actorId: 'system', correlationId: executionId, occurredAt, payload })
  await publish('execution.created', { execution })
  await publish('task.started', { taskId })
  await publish('review.requested', { taskId, reviewerId: 'reviewer' })
  await publish('evidence.recorded', { evidence: diffEvidence })
  await publish('approval.requested', { approval, summary: 'Pronto para decisão.' })

  return { bus, repo, projectId, taskId, executionId, approvalId: approval.id, worktreePath: prepared.path, commitSha }
}

describe('G4a + G4b · Aprovar e integrar como duas ações separadas (repositórios Git reais)', () => {
  it('aprovar registra a decisão e não altera HEAD, arquivos nem remove o worktree; política integration não bloqueia aprovação', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await configurePolicy(ctx.bus, { integration: 'deny' }, undefined, ctx.projectId)
    const headBefore = git(ctx.repo, ['rev-parse', 'HEAD'])

    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })

    const state = projectEvents(await ctx.bus.list(ctx.projectId))
    expect(state.approvals[ctx.approvalId].status).toBe('granted')
    expect(state.tasks[ctx.taskId].status).toBe('completed')
    expect(state.executions[ctx.executionId].integratedAt).toBeUndefined()
    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(headBefore)
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
    expect((await ctx.bus.list(ctx.projectId)).some((e) => e.type === 'execution.integrated')).toBe(false)
  })

  it('devolução (rejeição) não integra nem remove o worktree', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    const headBefore = git(ctx.repo, ['rev-parse', 'HEAD'])

    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: false, reason: 'Precisa ajustar.' })

    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(headBefore)
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: 'main',
      sourceCommitSha: ctx.commitSha,
      targetHeadSha: headBefore,
      humanConfirmed: true
    })).rejects.toThrow(/aprovada/i)
  })

  it('integração em curso segura a exclusão do histórico, e nada volta depois', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' }, taskTitle: 'Título que não pode voltar' })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const integrating = integrateExecution(ctx.bus, {
      projectId: ctx.projectId, executionId: ctx.executionId, targetBranch: 'main', sourceCommitSha: ctx.commitSha,
      targetHeadSha: git(ctx.repo, ['rev-parse', 'HEAD']), humanConfirmed: true
    })
    expect(await deleteProjectHistory(ctx.bus, ctx.projectId, () => false)).toEqual({ ok: false, reason: 'busy' })
    await integrating
    expect(await deleteProjectHistory(ctx.bus, ctx.projectId, () => false)).toMatchObject({ ok: true })
    expect(JSON.stringify(await ctx.bus.list(ctx.projectId))).not.toMatch(/Título que não pode voltar|Entrega integrada/)
  })

  it('conferir antes de aprovar é só leitura e não libera a integração', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    const events = await ctx.bus.list(ctx.projectId)
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    expect(preview).toMatchObject({ canIntegrate: true, targetBranch: 'main', sourceCommitSha: ctx.commitSha })
    expect(await ctx.bus.list(ctx.projectId)).toEqual(events)
    const input = { projectId: ctx.projectId, executionId: ctx.executionId, targetBranch: preview.targetBranch, sourceCommitSha: preview.sourceCommitSha, targetHeadSha: preview.targetHeadSha, humanConfirmed: true as const }
    await expect(integrateExecution(ctx.bus, input)).rejects.toThrow(/aprovada/i)
    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(preview.targetHeadSha)
    // Pedir ajustes encerra a decisão: nem conferir vale mais.
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: false, reason: 'Ajuste fictício' })
    await expect(previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })).rejects.toThrow(/decisão/)
  })

  it('projeto que muda depois da conferência mantém a aprovação e recusa integrar', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    writeFileSync(join(ctx.repo, 'outro.txt'), 'fictício\n', 'utf8')
    git(ctx.repo, ['add', '.']); git(ctx.repo, ['commit', '-m', 'mudança fictícia'])
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    await expect(integrateExecution(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId, targetBranch: preview.targetBranch, sourceCommitSha: preview.sourceCommitSha, targetHeadSha: preview.targetHeadSha, humanConfirmed: true })).rejects.toThrow()
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    const again = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    expect(again.canIntegrate).toBe(true)
  })

  it('integrar sem confirmação explícita retorna exatamente "human confirmation required" sem mudar nada', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    const beforeEvents = await ctx.bus.list(ctx.projectId)

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: false
    })).rejects.toThrow(/^human confirmation required$/)

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha
    })).rejects.toThrow(/^human confirmation required$/)

    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(preview.targetHeadSha)
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
    expect(await ctx.bus.list(ctx.projectId)).toEqual(beforeEvents)
  })

  it('integrar com origem, destino e SHAs confirmados aplica na branch local, avalia política integration e registra resultado', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'conteudo integrado\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    expect(preview).toMatchObject({
      executionId: ctx.executionId,
      taskId: ctx.taskId,
      sourceCommitSha: ctx.commitSha,
      targetBranch: 'main',
      targetDirty: false,
      canIntegrate: true
    })

    const workspaceCleanup = createWorkspaceCleanup(ctx.bus)
    const cleanupFinished = new Promise<void>((resolve, reject) => {
      const unsubscribe = ctx.bus.subscribe((event) => {
        if (event.type !== 'execution.integrated') return
        unsubscribe()
        void workspaceCleanup.sweep(event.projectId).then(() => resolve(), reject)
      })
    })

    const result = await integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })
    await cleanupFinished

    expect(result.targetBranch).toBe('main')
    expect(result.targetHeadBefore).toBe(preview.targetHeadSha)
    expect(result.targetHeadAfter).toBe(git(ctx.repo, ['rev-parse', 'HEAD']))
    expect(result.targetHeadAfter).not.toBe(preview.targetHeadSha)
    expect(readFileSync(join(ctx.repo, 'entrega.txt'), 'utf8')).toBe('conteudo integrado\n')
    expect(existsSync(ctx.worktreePath)).toBe(false)

    const state = projectEvents(await ctx.bus.list(ctx.projectId))
    expect(state.executions[ctx.executionId].integratedAt).toBe(result.integratedAt)
    expect(state.executions[ctx.executionId].integratedBranch).toBe('main')
    expect(state.executions[ctx.executionId].integratedHeadSha).toBe(result.targetHeadAfter)
    expect(Object.values(state.policyDecisions)).toContainEqual(expect.objectContaining({ action: 'integration', allowed: true }))
  })

  it('política integration=deny bloqueia a integração sem tocar no Git', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    await configurePolicy(ctx.bus, { integration: 'deny' }, undefined, ctx.projectId)
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })).rejects.toThrow(/Negado/i)

    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(preview.targetHeadSha)
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
  })

  it('destino sujo aborta sem mudar nada, preserva trabalho do destino e worktree de origem e registra erro ligado à execução', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    writeFileSync(join(ctx.repo, 'local-wip.txt'), 'trabalho local\n', 'utf8')

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })).rejects.toThrow(/alterações não commitadas/i)

    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(preview.targetHeadSha)
    expect(readFileSync(join(ctx.repo, 'local-wip.txt'), 'utf8')).toBe('trabalho local\n')
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
    const state = projectEvents(await ctx.bus.list(ctx.projectId))
    expect(state.executions[ctx.executionId].integratedAt).toBeUndefined()
    expect(state.executions[ctx.executionId].lastIntegrationError?.reason).toMatch(/alterações não commitadas/i)
  })

  it('branch errada aborta sem alterar nada e preserva worktree de origem', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    git(ctx.repo, ['checkout', '-b', 'outra-branch'])

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })).rejects.toThrow(/branch/i)

    expect(git(ctx.repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('outra-branch')
    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(preview.targetHeadSha)
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
  })

  it('SHA mudado no destino ou na origem aborta sem alterar nada e preserva worktree', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })

    // Muda o HEAD do destino após o preview
    writeFileSync(join(ctx.repo, 'outro.txt'), 'novo commit\n', 'utf8')
    git(ctx.repo, ['add', '-A'])
    git(ctx.repo, ['commit', '-m', 'chore: avança destino'])
    const newHead = git(ctx.repo, ['rev-parse', 'HEAD'])

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })).rejects.toThrow(/HEAD/i)

    // SHA de origem errado
    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: '0'.repeat(40),
      targetHeadSha: newHead,
      humanConfirmed: true
    })).rejects.toThrow(/SHA de origem/i)

    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(newHead)
    expect(existsSync(join(ctx.repo, 'entrega.txt'))).toBe(false)
    expect(existsSync(ctx.worktreePath)).toBe(true)
  })

  it('conflito restaura o estado anterior exato do destino, mantém o worktree de origem e registra erro', async () => {
    const ctx = await setupPendingGitDelivery({
      initialFiles: { 'shared.txt': 'linha original\n' },
      worktreeChanges: { 'shared.txt': 'versão da entrega\n' }
    })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    // Altera a mesma linha na branch de destino antes do preview
    writeFileSync(join(ctx.repo, 'shared.txt'), 'versão do destino\n', 'utf8')
    git(ctx.repo, ['add', '-A'])
    git(ctx.repo, ['commit', '-m', 'chore: alteração conflitante no destino'])

    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    const headBefore = preview.targetHeadSha

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: headBefore,
      humanConfirmed: true
    })).rejects.toThrow(/conflito/i)

    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(headBefore)
    expect(git(ctx.repo, ['status', '--porcelain'])).toBe('')
    expect(readFileSync(join(ctx.repo, 'shared.txt'), 'utf8')).toBe('versão do destino\n')
    expect(existsSync(ctx.worktreePath)).toBe(true)
    expect(readFileSync(join(ctx.worktreePath, 'shared.txt'), 'utf8')).toBe('versão da entrega\n')
    const state = projectEvents(await ctx.bus.list(ctx.projectId))
    expect(state.executions[ctx.executionId].integratedAt).toBeUndefined()
    expect(state.executions[ctx.executionId].lastIntegrationError?.reason).toMatch(/conflito/i)
  })

  it('repetir integração não integra duas vezes nem emite segundo execution.integrated', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'uma vez\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })

    const first = await integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })
    const commitCountAfterFirst = Number(git(ctx.repo, ['rev-list', '--count', 'HEAD']))

    await expect(integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: first.targetHeadAfter,
      humanConfirmed: true
    })).rejects.toThrow(/já foi integrada/i)

    expect(Number(git(ctx.repo, ['rev-list', '--count', 'HEAD']))).toBe(commitCountAfterFirst)
    expect((await ctx.bus.list(ctx.projectId)).filter((e) => e.type === 'execution.integrated')).toHaveLength(1)
  })

  it('projeto diferente não enxerga nem integra entrega de outro projeto', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'entrega.txt': 'ok\n' } })
    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    const otherRepo = createTempRepo()
    const otherProject = await createProject(ctx.bus, { name: 'Outro Projeto Fictício', workspacePath: otherRepo })
    const headBefore = git(ctx.repo, ['rev-parse', 'HEAD'])

    await expect(previewIntegration(ctx.bus, { projectId: otherProject.projectId, executionId: ctx.executionId })).rejects.toThrow(/não encontrada/i)
    await expect(integrateExecution(ctx.bus, {
      projectId: otherProject.projectId,
      executionId: ctx.executionId,
      targetBranch: 'main',
      sourceCommitSha: ctx.commitSha,
      targetHeadSha: headBefore,
      humanConfirmed: true
    })).rejects.toThrow(/não encontrada/i)
    expect(git(ctx.repo, ['rev-parse', 'HEAD'])).toBe(headBefore)
  })

  it('tarefas dependentes: em projeto com Git libera só após integrar; em projeto sem Git libera após aprovar', async () => {
    const ctx = await setupPendingGitDelivery({ worktreeChanges: { 'base.txt': 'api\n' } })
    const dep = await createTask(ctx.bus, {
      projectId: ctx.projectId,
      title: 'Consumir base',
      objective: 'Usar base.txt',
      acceptanceCriteria: ['Funciona'],
      dependencyIds: [ctx.taskId]
    })
    expect(projectEvents(await ctx.bus.list(ctx.projectId)).tasks[dep.taskId].status).toBe('draft')

    await decideHumanApproval(ctx.bus, { projectId: ctx.projectId, approvalId: ctx.approvalId, approved: true })
    // Ainda não integrada: dependente segue em draft!
    expect(projectEvents(await ctx.bus.list(ctx.projectId)).tasks[dep.taskId].status).toBe('draft')

    const preview = await previewIntegration(ctx.bus, { projectId: ctx.projectId, executionId: ctx.executionId })
    await integrateExecution(ctx.bus, {
      projectId: ctx.projectId,
      executionId: ctx.executionId,
      targetBranch: preview.targetBranch,
      sourceCommitSha: preview.sourceCommitSha,
      targetHeadSha: preview.targetHeadSha,
      humanConfirmed: true
    })
    // Agora integrada: dependente foi liberada!
    expect(projectEvents(await ctx.bus.list(ctx.projectId)).tasks[dep.taskId].status).toBe('queued')
  })

  it('compatibilidade: log antigo onde aprovar já integrou continua projetando igual e não pede integração', () => {
    const at = '2026-10-01T10:00:00.000Z'
    const events: DomainEvent[] = [
      { id: '1', type: 'project.created', projectId: LEGACY_PROJECT_ID, actorId: 'human', correlationId: 'c', occurredAt: at, payload: { project: { id: LEGACY_PROJECT_ID, name: 'Legado', goal: 'g', status: 'active', createdAt: at } } },
      { id: '2', type: 'agent.created', projectId: LEGACY_PROJECT_ID, actorId: 'maestro', correlationId: 'c', occurredAt: at, payload: { agent: { id: 'dev', projectId: LEGACY_PROJECT_ID, name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'idle' } } },
      { id: '3', type: 'task.created', projectId: LEGACY_PROJECT_ID, actorId: 'maestro', correlationId: 'c', occurredAt: at, payload: { task: { id: 't1', projectId: LEGACY_PROJECT_ID, title: 'Antiga', objective: 'o', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev', status: 'in_review', artifactIds: [], executionIds: [], createdAt: at, updatedAt: at } } },
      { id: '4', type: 'execution.created', projectId: LEGACY_PROJECT_ID, actorId: 'dev', correlationId: 'c', occurredAt: at, payload: { execution: { id: 'e1', projectId: LEGACY_PROJECT_ID, taskId: 't1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, isolation: 'git_worktree', commitSha: 'a'.repeat(40) } } },
      { id: '5', type: 'approval.requested', projectId: LEGACY_PROJECT_ID, actorId: 'maestro', correlationId: 'c', occurredAt: at, payload: { approval: { id: 'ap1', projectId: LEGACY_PROJECT_ID, taskId: 't1', executionId: 'e1', status: 'pending', requestedBy: 'maestro', requestedAt: at } } },
      { id: '6', type: 'approval.granted', projectId: LEGACY_PROJECT_ID, actorId: 'human', correlationId: 'c', occurredAt: at, payload: { approvalId: 'ap1', taskId: 't1', executionId: 'e1' } },
      { id: '7', type: 'execution.integrated', projectId: LEGACY_PROJECT_ID, actorId: 'system', correlationId: 'c', occurredAt: at, payload: { executionId: 'e1', taskId: 't1', commitSha: 'a'.repeat(40), integratedAt: at } }
    ]
    const state = projectEvents(events)
    expect(state.tasks['t1'].status).toBe('completed')
    expect(state.executions['e1'].integratedAt).toBe(at)

    const operational = projectOperational(state, { now: Date.parse(at), projectId: LEGACY_PROJECT_ID })
    expect(operational.requests).toEqual([])
  })
})
