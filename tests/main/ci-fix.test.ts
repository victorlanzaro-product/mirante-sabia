import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

type FakeSpec = { runId: string; taskId: string; provider: string; prompt: string; cwd: string; mode: string; timeoutMs: number; model?: string }
type FakeRuntimeOptions = { onExit?: (exit: unknown) => void }
const runtimeInstances: Array<{ starts: FakeSpec[]; options: FakeRuntimeOptions }> = []
vi.mock('../../src/runtimes/codex/runtime', () => ({
  CodexCliAdapter: class FakeCodexAdapter {
    readonly provider = 'codex-cli'
    readonly starts: FakeSpec[] = []
    constructor(readonly options: FakeRuntimeOptions) { runtimeInstances.push(this) }
    isAvailable() { return true }
    async checkAvailability() { return { available: true } }
    async start(spec: FakeSpec) {
      this.starts.push(spec)
      return { id: spec.runId, taskId: spec.taskId, provider: 'codex-cli' as const, status: 'running' as const, startedAt: '2026-01-01T00:00:00.000Z', pid: 123 }
    }
    async cancel() {}
    async shutdown() {}
  }
}))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, createTask, integrateExecution, previewIntegration, selectCodexPersonalProfile, setVerificationCommand } from '../../src/main/command-service'
import { createOrchestrationService, recordWorkspaceSelection } from '../../src/main/orchestration-service'
import { configureWorktreeRoot, LEGACY_WORKTREE_ROOT } from '../../src/main/git-workspace'
import { configurePolicy } from '../../src/main/policy-service'
import type { DomainEvent, EventType } from '../../src/shared/domain'

const projectId = 'project-calculator'
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Fictício', '-c', 'user.email=teste@example.invalid', ...args], { encoding: 'utf8' }).trim()

describe('correções de CI', () => {
  afterEach(() => { configureWorktreeRoot(LEGACY_WORKTREE_ROOT) })

  it('commit adicionado atualiza a entrega original, remove checks antigos e liga a correção ao mesmo PR', async () => {
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const original = await createTask(bus, { title: 'Entrega', objective: 'Entrega fictícia', acceptanceCriteria: ['ok'] })
    const at = '2026-12-19T12:00:00.000Z'
    const emit = (type: EventType, payload: Record<string, unknown>, id: string) => bus.publish({ id, type, projectId, actorId: 'system', correlationId: id, occurredAt: at, payload })
    const originalSha = 'a'.repeat(40)
    const fixSha = 'b'.repeat(40)
    await emit('execution.created', { execution: { id: 'exec-original', taskId: original.taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, baseWorkspacePath: '/ficticio', commitSha: originalSha } }, 'original-created')
    const pullRequest = { url: 'https://github.com/ficticio/app/pull/12', number: 12, branch: 'mirante/entrega-original', baseBranch: 'main', state: 'open', openedAt: at }
    await emit('execution.pull_request.opened', { executionId: 'exec-original', taskId: original.taskId, pullRequest }, 'pr-opened')
    await emit('execution.pull_request.checked', { executionId: 'exec-original', taskId: original.taskId, checks: { sha: originalSha, state: 'failed', failed: [{ name: 'teste' }], checkedAt: at } }, 'pr-checked')
    await bus.publish({ id: 'fix-task-created', type: 'task.created', projectId, actorId: 'system', correlationId: 'fix-task', occurredAt: at, payload: { task: { id: 'fix-task', projectId, title: 'Corrigir CI do PR #12', objective: 'Corrigir checks', acceptanceCriteria: ['ok'], assigneeId: 'dev', mode: 'quick', status: 'queued', artifactIds: [], executionIds: [], createdAt: at, updatedAt: at, ciFix: { executionId: 'exec-original', sha: originalSha } } } })
    await emit('execution.created', { execution: { id: 'exec-fix', taskId: 'fix-task', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, baseWorkspacePath: '/ficticio', isolationBaseSha: originalSha, commitSha: fixSha } }, 'fix-created')
    await bus.publish({ id: 'commit-added', type: 'execution.pull_request.commit_added' as EventType, projectId, actorId: 'system', correlationId: 'exec-fix', occurredAt: at, payload: { executionId: 'exec-original', taskId: original.taskId, fixExecutionId: 'exec-fix', headSha: fixSha } } satisfies DomainEvent)

    const state = projectEvents(await bus.list(projectId))
    expect(state.executions['exec-original'].pullRequest).toMatchObject({ headSha: fixSha })
    expect(state.executions['exec-original'].pullRequest?.checks).toBeUndefined()
    expect(state.executions['exec-fix'].pullRequest).toMatchObject({ url: pullRequest.url, branch: pullRequest.branch, headSha: fixSha })
  })

  it('duplo clique na correção rápida mantém uma única execução e a pasta parte do SHA indicado', async () => {
    runtimeInstances.length = 0
    const dir = mkdtempSync(join(tmpdir(), 'mirante-ci-fix-orchestrator-'))
    const repo = join(dir, 'repo')
    try {
      execFileSync('git', ['init', '-q', '-b', 'main', repo])
      writeFileSync(join(repo, 'README.md'), 'base\n')
      git(repo, 'add', 'README.md'); git(repo, 'commit', '-qm', 'base')
      const baseSha = git(repo, 'rev-parse', 'HEAD')
      configureWorktreeRoot(join(dir, 'areas'))
      const bus = new EventBus(new MemoryEventRepository())
      await bootstrapProject(bus, { squad: 'example' })
      await recordWorkspaceSelection(bus, repo)
      await selectCodexPersonalProfile(bus)
      await configurePolicy(bus, { implementation: 'allow' })
      await setVerificationCommand(bus, 'npm test')
      const { taskId } = await createTask(bus, { title: 'Corrigir CI do PR #12', objective: 'Corrigir checks', acceptanceCriteria: ['Corrigir o CI'], mode: 'quick', ciFix: { executionId: 'exec-original', sha: baseSha } })
      const service = createOrchestrationService(bus, repo, undefined, projectId, {
        prepareCiFix: async () => ({ taskId, created: false }),
        runVerification: async () => [{ command: 'npm test', status: 'ok', exitCode: 0, output: 'passou' }]
      })
      try {
        const [first, second] = await Promise.all([
          service.startCiFix({ executionId: 'exec-original' }),
          service.startCiFix({ executionId: 'exec-original' })
        ])
        expect(first).toMatchObject({ taskId, started: true })
        expect(second).toEqual(first)
        expect(runtimeInstances[0].starts).toHaveLength(1)
        const state = projectEvents(await bus.list(projectId))
        const execution = Object.values(state.executions).find((item) => item.taskId === taskId)
        expect(execution?.isolationBaseSha).toBe(baseSha)
        expect(git(execution!.workspacePath!, 'rev-parse', 'HEAD')).toBe(baseSha)
        writeFileSync(join(runtimeInstances[0].starts[0].cwd, 'corrigido.txt'), 'corrigido\n')
        runtimeInstances[0].options.onExit?.({ runId: runtimeInstances[0].starts[0].runId, taskId, code: 0, status: 'succeeded', finalMessage: 'corrigido' })
        await vi.waitFor(async () => expect((await bus.list(projectId)).some((event) => event.type === 'approval.requested' && (event.payload.approval as { taskId?: string } | undefined)?.taskId === taskId)).toBe(true), { timeout: 5_000 })
        const completed = projectEvents(await bus.list(projectId))
        expect(completed.tasks[taskId].status).toBe('awaiting_human')
        expect(Object.values(completed.executions).filter((item) => item.taskId === taskId && item.kind === 'review')).toHaveLength(0)
      } finally { await service.shutdown() }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('nova tentativa da correção abre outra pasta no mesmo SHA original', async () => {
    runtimeInstances.length = 0
    const dir = mkdtempSync(join(tmpdir(), 'mirante-ci-fix-retry-'))
    const repo = join(dir, 'repo')
    try {
      execFileSync('git', ['init', '-q', '-b', 'main', repo])
      writeFileSync(join(repo, 'README.md'), 'base\n')
      git(repo, 'add', 'README.md'); git(repo, 'commit', '-qm', 'base')
      const baseSha = git(repo, 'rev-parse', 'HEAD')
      configureWorktreeRoot(join(dir, 'areas'))
      const bus = new EventBus(new MemoryEventRepository())
      await bootstrapProject(bus, { squad: 'example' })
      await recordWorkspaceSelection(bus, repo)
      await selectCodexPersonalProfile(bus)
      const first = await createTask(bus, { title: 'Corrigir CI do PR #12', objective: 'Corrigir checks', acceptanceCriteria: ['Corrigir o CI'], mode: 'quick', ciFix: { executionId: 'exec-original', sha: baseSha } })
      let preparations = 0
      const service = createOrchestrationService(bus, repo, undefined, projectId, {
        prepareCiFix: async () => {
          preparations += 1
          if (preparations === 1) return { taskId: first.taskId, created: true }
          return createTask(bus, { title: 'Corrigir CI do PR #12', objective: 'Nova tentativa', acceptanceCriteria: ['Corrigir o CI'], mode: 'quick', ciFix: { executionId: 'exec-original', sha: baseSha } }).then((task) => ({ ...task, created: true }))
        }
      })
      try {
        const firstStart = await service.startCiFix({ executionId: 'exec-original' })
        expect(firstStart.started).toBe(true)
        const firstSpec = runtimeInstances[0].starts[0]
        runtimeInstances[0].options.onExit?.({ runId: firstSpec.runId, taskId: first.taskId, code: 1, status: 'failed', error: 'falha fictícia' })
        await vi.waitFor(async () => expect(projectEvents(await bus.list(projectId)).tasks[first.taskId].status).toBe('failed'), { timeout: 5_000 })
        const retry = await service.startCiFix({ executionId: 'exec-original' })
        expect(retry.started).toBe(true)
        expect(runtimeInstances[0].starts).toHaveLength(2)
        const state = projectEvents(await bus.list(projectId))
        const retryExecution = Object.values(state.executions).find((run) => run.taskId === retry.taskId)
        expect(retry.taskId).not.toBe(first.taskId)
        expect(retryExecution?.isolationBaseSha).toBe(baseSha)
        expect(git(retryExecution!.workspacePath!, 'rev-parse', 'HEAD')).toBe(baseSha)
      } finally { await service.shutdown() }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('recusa integrar uma correção de CI localmente e explica qual PR vai receber o commit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-ci-fix-integration-'))
    const repo = join(dir, 'repo')
    try {
      execFileSync('git', ['init', '-q', '-b', 'main', repo])
      writeFileSync(join(repo, 'README.md'), 'base\n')
      git(repo, 'add', 'README.md'); git(repo, 'commit', '-qm', 'base')
      const baseSha = git(repo, 'rev-parse', 'HEAD')
      git(repo, 'checkout', '-qb', 'mirante/correcao')
      writeFileSync(join(repo, 'README.md'), 'correção\n')
      git(repo, 'commit', '-qam', 'correção')
      const fixSha = git(repo, 'rev-parse', 'HEAD')
      git(repo, 'checkout', '-q', 'main')
      const bus = new EventBus(new MemoryEventRepository())
      await bootstrapProject(bus, { squad: 'example' })
      await recordWorkspaceSelection(bus, repo)
      const original = await createTask(bus, { title: 'Entrega', objective: 'Entrega', acceptanceCriteria: ['ok'] })
      const at = new Date().toISOString()
      const emit = (id: string, type: EventType, payload: Record<string, unknown>) => bus.publish({ id, type, projectId, actorId: 'system', correlationId: id, occurredAt: at, payload })
      await emit('orig-run-created', 'execution.created', { execution: { id: 'orig-run', taskId: original.taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, baseWorkspacePath: repo, isolation: 'git_worktree', commitSha: baseSha } })
      await emit('orig-pr-opened', 'execution.pull_request.opened', { executionId: 'orig-run', taskId: original.taskId, pullRequest: { url: 'https://github.com/ficticio/app/pull/12', number: 12, branch: 'mirante/entrega', baseBranch: 'main', state: 'open', openedAt: at } })
      const fixTask = await createTask(bus, { title: 'Corrigir CI do PR #12', objective: 'Corrigir', acceptanceCriteria: ['ok'], mode: 'quick', ciFix: { executionId: 'orig-run', sha: baseSha } })
      await emit('fix-run-created', 'execution.created', { execution: { id: 'fix-run', taskId: fixTask.taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, baseWorkspacePath: repo, workspacePath: repo, isolation: 'git_worktree', isolationBaseSha: baseSha, commitSha: fixSha } })

      const preview = await previewIntegration(bus, { projectId, executionId: 'fix-run' })
      expect(preview).toMatchObject({ canIntegrate: false, blockReason: 'Esta correção vai para o PR #12.' })
      await expect(integrateExecution(bus, { projectId, executionId: 'fix-run', sourceCommitSha: fixSha, targetBranch: 'main', targetHeadSha: baseSha, humanConfirmed: true }))
        .rejects.toThrow('Esta correção vai para o PR #12.')
      expect(git(repo, 'rev-parse', 'HEAD')).toBe(baseSha)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
