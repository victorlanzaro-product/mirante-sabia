import { describe, expect, it } from 'vitest'
import { relativeActivityTarget } from '../../src/renderer/src/activity-path'
import { taskReview } from '../../src/renderer/src/task-review-model'
import { projectSquadNow } from '../../src/renderer/src/squad-now'
import { projectOfficeScene } from '../../src/renderer/src/office-scene-model'
import type { Agent, Execution, Task } from '../../src/shared/domain'

describe('relativeActivityTarget', () => {
  const worktree = '/tmp/mirante-sabia-worktrees/demo/exec-1'
  const base = '/Users/ficticio/projetos/demo'

  it('turns an absolute worktree file path into a path relative to the execution folder', () => {
    expect(relativeActivityTarget(`${worktree}/src/main/redaction.ts`, worktree, base)).toBe('src/main/redaction.ts')
  })

  it('handles trailing slashes on the workspace path', () => {
    expect(relativeActivityTarget(`${worktree}/src/app.ts`, `${worktree}/`, base)).toBe('src/app.ts')
  })

  it('shows "." when the target is the execution root itself', () => {
    expect(relativeActivityTarget(worktree, worktree, base)).toBe('.')
  })

  it('does not strip sibling directories that only share a string prefix', () => {
    expect(relativeActivityTarget(`${worktree}-outro/src/app.ts`, worktree, base)).toBe(`${worktree}-outro/src/app.ts`)
  })

  it('falls back to baseWorkspacePath when the path is under the project root', () => {
    expect(relativeActivityTarget(`${base}/package.json`, worktree, base)).toBe('package.json')
  })

  it('keeps legacy or already-relative targets readable when no workspace prefix matches', () => {
    expect(relativeActivityTarget('src/demo/calculadora.ts', worktree, base)).toBe('src/demo/calculadora.ts')
    expect(relativeActivityTarget('npm test', worktree, base)).toBe('npm test')
    expect(relativeActivityTarget('/var/tmp/fora/arquivo.txt', worktree, base)).toBe('/var/tmp/fora/arquivo.txt')
    expect(relativeActivityTarget('/tmp/antigo/src/index.ts', undefined, undefined)).toBe('/tmp/antigo/src/index.ts')
  })

  it('keeps truncated legacy paths readable after stripping the worktree prefix', () => {
    expect(relativeActivityTarget(`${worktree}/src/renderer/muito-longo…`, worktree, base)).toBe('src/renderer/muito-longo…')
  })

  it('surfaces relative activity paths in taskReview, officeScene and squadNow', () => {
    const agent: Agent = {
      id: 'dev', projectId: 'p1', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working', activityCount: 1,
      currentActivity: { kind: 'tool_started', tool: 'edit', target: `${worktree}/src/main/redaction.ts`, since: '2026-12-15T10:00:00.000Z', executionId: 'exec-1' }
    }
    const task: Task = {
      id: 't1', projectId: 'p1', title: 'Ajustar redação', objective: 'obj', acceptanceCriteria: ['ok'],
      assigneeId: 'dev', status: 'in_progress', dependencyIds: [], executionIds: ['exec-1'], createdAt: '2026-12-15T09:59:00.000Z'
    }
    const execution: Execution = {
      id: 'exec-1', projectId: 'p1', taskId: 't1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli',
      status: 'running', attempt: 1, workspacePath: worktree, baseWorkspacePath: base, isolation: 'git_worktree',
      startedAt: '2026-12-15T09:59:30.000Z'
    }

    const review = taskReview({ projectId: 'p1', task, executions: [execution], evidence: [], agents: [agent] })
    expect(review?.activity?.target).toBe('src/main/redaction.ts')

    const scene = projectOfficeScene({ agents: [agent], tasks: [task], executions: [execution], connections: [], approvals: [], messages: [], now: '2026-12-15T10:00:10.000Z' })
    expect(scene.agents[0]?.currentActivity?.target).toBe('src/main/redaction.ts')

    const squad = projectSquadNow(scene, [], [execution], [task])
    expect(squad[0]?.currentActivity?.target).toBe('src/main/redaction.ts')
  })
})
