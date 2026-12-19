import type { EventBus } from '../core/event-bus'
import type { OpenPullRequestInput, OpenPullRequestResult, PullRequestInput, PullRequestPreview } from '../shared/bridge'
import { decideHumanApproval, unlockReadyDependentTasks } from './command-service'
import type { createGitHub } from './github'
import { evaluatePolicy } from './policy-service'
import { projectScope } from './project-context'
import { redact, redactBounded } from './redaction'
import { verificationEvidencePrefix } from './verify-delivery'

export function branchName(title: string, id: string) {
  const slug = redact(title).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40).replace(/-$/, '')
  return 'mirante/' + (slug || 'tarefa') + '-' + id.slice(0, 8)
}

const reason = (error: unknown) => redactBounded(error instanceof Error ? error.message : String(error), 500)
const inert = (text: string) => text.replace(/[@#]/g, '$&\u200b')

export function createPullRequestService(bus: EventBus, github: ReturnType<typeof createGitHub>) {
  const queues = new Map<string, Promise<unknown>>()
  function queue<T>(id: string, action: () => Promise<T>) {
    const next = (queues.get(id) ?? Promise.resolve()).catch(() => {}).then(action)
    queues.set(id, next)
    return next.finally(() => { if (queues.get(id) === next) queues.delete(id) })
  }

  async function delivery(input: PullRequestInput) {
    const { projection, projectId, emit } = projectScope(bus, input.projectId)
    const state = await projection(bus)
    const run = state.executions[input.executionId]
    const task = state.tasks[run?.taskId]
    const cwd = run?.baseWorkspacePath
    const sha = run?.commitSha
    const initial = run?.isolationBaseSha
    const project = state.projects[projectId]
    const approval = Object.values(state.approvals).find(a => a.executionId === run?.id && a.taskId === task?.id &&
      ((a.status === 'pending' && task.status === 'awaiting_human') || (a.status === 'granted' && task.status === 'completed')))
    if (!task || !approval || !cwd || !sha || !initial || run.kind !== 'implementation' || run.status !== 'succeeded' ||
        run.isolation !== 'git_worktree' || run.integratedAt || (project.workspacePath && project.workspacePath !== cwd)) {
      throw Error('Entrega indisponível para abrir PR.')
    }
    return { state, projectId, emit, run, task, approval, cwd, sha, initial }
  }

  async function inspect(d: Awaited<ReturnType<typeof delivery>>) {
    const { state, projectId, run, task, cwd, sha, initial } = d
    const preview: PullRequestPreview = { executionId: run.id, available: false, hasGitHub: true, commitSha: sha, possibleSecret: false }
    let files = ''
    try {
      const repo = await github.repository(cwd)
      if (!repo) return { preview: { ...preview, hasGitHub: false }, files }
      preview.repository = repo
      preview.title = inert(redactBounded(task.title.replace(/[\r\n]/g, ' '), 200))
      preview.branch = branchName(task.title, run.id)
      if (state.policies['policy:' + projectId]?.rules.integration === 'deny') throw Error('Negado pela política do projeto.')
      await github.auth(cwd)
      preview.baseBranch = await github.base(cwd, initial, sha)
      await github.checkBranch(cwd, sha, preview.branch)
      const diff = await github.diff(cwd, initial, sha)
      preview.possibleSecret = redact(diff.patch) !== diff.patch
      files = diff.files
      preview.available = true
    } catch (error) { preview.blockReason = reason(error) }
    return { preview, files }
  }
  async function previewPullRequest(input: PullRequestInput): Promise<PullRequestPreview> {
    return (await inspect(await delivery(input))).preview
  }

  async function open(input: OpenPullRequestInput): Promise<OpenPullRequestResult> {
    if (input.humanConfirmed !== true) throw Error('Confirme a publicação.')
    const d = await delivery(input)
    const { run, task, state, approval, cwd, projectId, sha, emit } = d
    const executionId = run.id
    const taskId = task.id
    const previous = run.pullRequest
    if (previous && previous.state !== 'closed') return { url: previous.url, number: previous.number, branch: previous.branch }
    const { preview, files } = await inspect(d)
    const { repository, branch, baseBranch, title } = preview
    if (!preview.available || !repository || !branch || !baseBranch || !title) throw Error(preview.blockReason ?? 'GitHub indisponível.')
    if (sha !== input.commitSha || baseBranch !== input.baseBranch || (input.repository && input.repository !== repository)) throw Error('O destino ou a entrega mudou. Confira de novo.')
    if (preview.possibleSecret && input.secretConfirmed !== true) throw Error('O diff parece conter uma senha ou chave.')
    if ((approval.status === 'pending' || input.approvalId) && input.approvalId !== approval.id) throw Error('A aprovação mudou.')
    const tests = Object.values(state.evidence).filter(e => e.executionId === executionId && e.id.startsWith(verificationEvidencePrefix(executionId)))
      .map(e => [e.command, e.status === 'ok' ? 'Passou' : 'Falhou', e.content].join(' ')).join('\n')
    const body = inert([
      '## Objetivo', redactBounded(task.objective, 4000),
      '## Resumo do Dev', redactBounded(run.result?.summary ?? '', 6000),
      '## Teste do projeto', redactBounded(tests || 'Sem teste automático.', 4000),
      '## Arquivos alterados', redactBounded(files, 5000)
    ].join('\n\n')).slice(0, 20000)
    await evaluatePolicy(bus, { action: 'integration', actorId: 'human', resourceId: executionId, humanConfirmed: true }, projectId)
    if (approval.status === 'pending') await decideHumanApproval(bus, { projectId, approvalId: approval.id, approved: true })
    try {
      await github.push(cwd, sha, branch, repository)
      const pr = await github.find(cwd, repository, baseBranch, branch, sha) ?? await github.create(cwd, repository, baseBranch, branch, title, body)
      if (!Number.isSafeInteger(pr.number) || pr.url !== 'https://github.com/' + repository + '/pull/' + pr.number) throw Error('Endereço do PR inválido.')
      const result = { ...pr, branch }
      await emit(bus, 'execution.pull_request.opened', 'human', {
        taskId, executionId, pullRequest: { ...result, baseBranch, state: 'open', openedAt: new Date().toISOString() }
      }, executionId)
      return result
    } catch (error) {
      const message = reason(error)
      await emit(bus, 'execution.pull_request.failed', 'system', { taskId, executionId, reason: message, occurredAt: new Date().toISOString() }, executionId)
      throw Error(message)
    }
  }

  async function refresh(input: PullRequestInput) {
    const { projectId, cwd, run, sha, emit } = await delivery(input)
    const { id: executionId, taskId, pullRequest: pr } = run
    const repo = await github.repository(cwd)
    if (!pr || !repo || pr.url.toLowerCase() !== ('https://github.com/' + repo + '/pull/' + pr.number).toLowerCase()) throw Error('PR indisponível neste projeto.')
    return refreshFromStatus({ projectId, cwd, run, emit }, await github.view(cwd, repo, pr.number))
  }

  async function refreshFromStatus(d: { projectId: string; cwd: string; run: Awaited<ReturnType<typeof delivery>>['run']; emit: Awaited<ReturnType<typeof delivery>>['emit'] }, status: { state: string; mergeSha?: string; headSha?: string }) {
    const { projectId, cwd, run, emit } = d
    const { id: executionId, taskId, pullRequest: pr } = run
    const { state, mergeSha, headSha } = status
    const sha = run.commitSha
    if (!pr || !sha) throw Error('PR indisponível neste projeto.')
    if (state === 'open') return 'O PR continua aberto.'
    if (state === 'merged' && headSha && headSha !== sha) throw Error('O conteúdo do PR mudou. Confira no GitHub.')
    if (state !== pr.state) await emit(bus, 'execution.pull_request.updated', 'system', { taskId, executionId, pullRequest: { ...pr, state } }, executionId)
    if (state === 'closed') return 'PR fechado sem merge.'
    if (!mergeSha || !await github.contains(cwd, mergeSha)) return 'PR mergeado. Atualize a pasta do projeto com git pull para liberar as próximas tarefas.'
    await emit(bus, 'execution.integrated', 'system', { executionId, taskId, commitSha: sha, integratedAt: new Date().toISOString() }, executionId)
    await unlockReadyDependentTasks(bus, projectId, taskId)
    return 'PR mergeado e entrega integrada.'
  }

  async function listOpenPullRequests(projectId: string) {
    const { projection } = projectScope(bus, projectId)
    const state = await projection(bus)
    return Object.values(state.executions)
      .filter((run) => run.projectId === projectId && run.pullRequest?.state === 'open' && !run.integratedAt && run.baseWorkspacePath)
      .map((run) => ({ projectId, executionId: run.id }))
  }

  async function checkPullRequest(input: PullRequestInput): Promise<'pending' | 'settled' | 'done'> {
    const { projection, projectId, emit } = projectScope(bus, input.projectId)
    const state = await projection(bus)
    const run = state.executions[input.executionId]
    const pr = run?.pullRequest
    const cwd = run?.baseWorkspacePath
    if (!run || run.projectId !== projectId || !pr || pr.state !== 'open' || !cwd || !run.commitSha) return 'done'
    const repo = await github.repository(cwd)
    if (!repo || pr.url.toLowerCase() !== ('https://github.com/' + repo + '/pull/' + pr.number).toLowerCase()) throw Error('PR indisponível neste projeto.')
    const status = await github.status(cwd, repo, pr.number)
    if (status.state !== 'open') {
      await refreshFromStatus({ projectId, cwd, run, emit }, status)
      return 'done'
    }
    const checks = { ...status.checks, checkedAt: new Date().toISOString() }
    const previous = pr.checks
    const sameFailures = JSON.stringify(previous?.failed ?? []) === JSON.stringify(checks.failed)
    if (previous?.sha !== checks.sha || previous.state !== checks.state || !sameFailures) {
      await emit(bus, 'execution.pull_request.checked', 'system', { taskId: run.taskId, executionId: run.id, checks }, run.id)
    }
    return checks.state === 'pending' ? 'pending' : 'settled'
  }

  return {
    previewPullRequest,
    openPullRequest: (input: OpenPullRequestInput) => queue(input.executionId, () => open(input)),
    refreshPullRequest: (input: PullRequestInput) => queue(input.executionId, () => refresh(input)),
    listOpenPullRequests,
    checkPullRequest: (input: PullRequestInput) => queue(input.executionId, () => checkPullRequest(input))
  }
}
