import { describe, expect, it } from 'vitest'
import { appearanceForAgent, latestPulse, projectOfficeScene } from '../../src/renderer/src/office-scene-model'
import type { Agent, Execution, Message, PolicyConfig, Task } from '../../src/shared/domain'

const agent = (id: string, role: Agent['role'] = 'developer', status: Agent['status'] = 'idle'): Agent => ({
  id, projectId: 'project-calculator', name: id.toUpperCase(), role, runtime: role === 'human' ? 'human' : 'codex-cli', status
})

const task = (id: string, assigneeId: string, status: Task['status'] = 'in_progress'): Task => ({
  id, projectId: 'project-calculator', title: `Tarefa ${id}`, objective: 'Entregar', acceptanceCriteria: ['Passa'], dependencyIds: [],
  assigneeId, status, artifactIds: [], executionIds: [`run-${id}`], currentExecutionId: `run-${id}`,
  createdAt: `2026-08-27T10:00:0${id.length}Z`, updatedAt: '2026-08-27T10:01:00Z'
})

const execution = (id: string, taskId: string, agentId: string, kind: Execution['kind'] = 'implementation', status: Execution['status'] = 'running'): Execution => ({
  id, projectId: 'project-calculator', taskId, agentId, kind, provider: 'codex-cli', status, attempt: 1
})

describe('Pixel Office scene projection', () => {
  it('keeps the orchestrator in the office and omits the human operator', () => {
    const scene = projectOfficeScene({ agents: [agent('human', 'human'), agent('maestro', 'maestro', 'working')], tasks: [], executions: [] })
    expect(scene.agents).toHaveLength(1)
    expect(scene.agents[0]).toMatchObject({ id: 'maestro', zone: 'orchestrator-office', destinationId: 'orchestrator-desk', visualState: 'orchestrating' })
  })

  it('marks an execution unknown only after two minutes of controlled time', () => {
    const startedAt = '2026-12-12T10:00:00.000Z'
    const run = { ...execution('run-old', 'old', 'dev'), startedAt }
    const input = { agents: [agent('dev', 'developer', 'working')], tasks: [task('old', 'dev')], executions: [run] }
    expect(projectOfficeScene({ ...input, now: '2026-12-12T10:01:59.000Z' }).agents[0].readableState).toBe('trabalhando')
    expect(projectOfficeScene({ ...input, now: '2026-12-12T10:02:01.000Z' }).agents[0].readableState).toBe('desconhecido')
  })

  it('creates task-owned hot desks and keeps blocked agents associated with their task', () => {
    const dev = agent('dev', 'developer', 'blocked')
    const blockedTask = task('blocked', dev.id)
    const scene = projectOfficeScene({ agents: [dev], tasks: [blockedTask], executions: [] })
    expect(scene.stations[0]).toMatchObject({ id: 'station-blocked', taskId: 'blocked', occupantAgentId: 'dev', alert: 'blocked' })
    expect(scene.agents[0]).toMatchObject({ visualState: 'blocked', zone: 'hot-desk', destinationId: 'station-blocked', taskId: 'blocked' })
    expect(scene.summary.blocked).toBe(1)
  })

  it('does not count an awaiting-human gate in summary.blocked', () => {
    const dev = agent('gate-owner', 'developer', 'working')
    const gatedTask = task('gate', dev.id, 'awaiting_human')
    const scene = projectOfficeScene({ agents: [dev], tasks: [gatedTask], executions: [] })
    expect(scene.agents[0].visualState).toBe('awaiting_human')
    expect(scene.summary.blocked).toBe(0)
  })

  it('moves agents only for active collaboration, never for a static connection', () => {
    const dev = agent('dev', 'developer', 'waiting')
    const reviewer = agent('reviewer', 'reviewer', 'reviewing')
    const reviewTask = task('review', dev.id, 'in_review')
    const connection = { id: 'route', projectId: 'project-calculator', sourceId: 'dev', targetId: 'reviewer', kind: 'reviews' as const }
    const withoutSession = projectOfficeScene({ agents: [dev, reviewer], tasks: [reviewTask], executions: [], connections: [connection] })
    expect(withoutSession.rooms).toHaveLength(0)
    expect(withoutSession.agents.find((item) => item.id === 'reviewer')?.zone).toBe('circulation')

    const review = execution('run-review', reviewTask.id, reviewer.id, 'review')
    const withSession = projectOfficeScene({ agents: [dev, reviewer], tasks: [reviewTask], executions: [review], connections: [connection] })
    expect(withSession.rooms).toHaveLength(1)
    expect(withSession.agents.find((item) => item.id === 'reviewer')).toMatchObject({ zone: 'collaboration-room', visualState: 'reviewing' })
  })

  it('never clones an agent and represents parallel consultations as a secondary count', () => {
    const dev = agent('dev', 'developer', 'working')
    const implementationTask = task('implementation', dev.id)
    const consultationTask = task('consultation', dev.id)
    const scene = projectOfficeScene({
      agents: [dev], tasks: [implementationTask, consultationTask], executions: [
        execution('run-main', implementationTask.id, dev.id),
        execution('run-consult', consultationTask.id, dev.id, 'consultation')
      ]
    })
    expect(scene.agents).toHaveLength(1)
    expect(scene.agents[0]).toMatchObject({ executionId: 'run-main', visualState: 'working', zone: 'hot-desk', secondaryConsultations: 1 })
  })

  it('projects current runtime activity and execution action count to the office agent', () => {
    const dev = { ...agent('dev', 'developer', 'working'), currentActivity: { kind: 'tool_started' as const, tool: 'shell' as const, target: 'npm test', since: '2026-12-12T10:00:00Z', executionId: 'run-active' }, activityCount: 7 }
    const scene = projectOfficeScene({ agents: [dev], tasks: [task('active', 'dev')], executions: [execution('run-active', 'active', 'dev')] })
    expect(scene.agents[0]).toMatchObject({ currentActivity: { tool: 'shell', target: 'npm test' }, activityCount: 7 })
  })

  it('generates a stable outfit from agent identity', () => {
    const first = agent('frontend-specialist')
    expect(appearanceForAgent(first)).toEqual(appearanceForAgent({ ...first, name: 'Renamed' }))
    expect(appearanceForAgent(first)).toMatchObject({ badge: 'developer' })
  })

  it('projects cancel capability and policy-denied consultations', () => {
    const dev = agent('dev', 'developer', 'working')
    const activeTask = task('active', dev.id)
    const run = execution('run-active', activeTask.id, dev.id)
    const policy: PolicyConfig = {
      id: 'policy', projectId: 'project-calculator', updatedAt: '2026-08-27T10:00:00Z',
      rules: { planning: 'allow', consultation: 'deny', implementation: 'allow', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' },
      limits: { timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 }
    }
    const scene = projectOfficeScene({ agents: [dev], tasks: [activeTask], executions: [run], policy })
    const commands = Object.fromEntries(scene.agents[0].commands.map((command) => [command.kind, command]))
    expect(commands.cancel_execution).toMatchObject({ enabled: true, executionId: 'run-active' })
    expect(commands.consult_agent).toMatchObject({ enabled: false, reason: 'Consultas estao bloqueadas pela policy.' })
  })

  it('keeps completed work out of the hot desk and supports an explicit offline hint', () => {
    const done = agent('done', 'developer', 'waiting')
    const doneTask = task('done', done.id, 'completed')
    const completed = projectOfficeScene({ agents: [done], tasks: [doneTask], executions: [] })
    expect(completed.agents[0]).toMatchObject({ visualState: 'completed', zone: 'circulation', taskId: 'done' })
    expect(completed.stations[0].occupantAgentId).toBeUndefined()

    const offline = projectOfficeScene({ agents: [agent('offline')], tasks: [], executions: [], offlineAgentIds: ['offline'] })
    expect(offline.agents[0]).toMatchObject({ visualState: 'offline', zone: 'rest-area' })
  })

  it('offers direct task assignment only to developers', () => {
    const scene = projectOfficeScene({ agents: [agent('dev'), agent('reviewer', 'reviewer'), agent('maestro', 'maestro')], tasks: [], executions: [] })
    const assignment = (id: string) => scene.agents.find((item) => item.id === id)!.commands.find((command) => command.kind === 'assign_task')
    expect(assignment('dev')?.enabled).toBe(true)
    expect(assignment('reviewer')).toMatchObject({ enabled: false, reason: 'Atribuicao direta exige um agente developer.' })
    expect(assignment('maestro')?.enabled).toBe(false)
  })

  it('projects the latest Mirante instruction as a single office pulse per agent', () => {
    const dev = agent('dev', 'developer', 'working')
    const activeTask = task('pulse', dev.id)
    const messages: Message[] = [
      { id: 'old', projectId: 'project-calculator', taskId: activeTask.id, threadId: `task:${activeTask.id}`, from: 'maestro', to: dev.id, act: 'request', body: 'Primeiro comando', occurredAt: '2026-08-27T10:00:00Z' },
      { id: 'new', projectId: 'project-calculator', taskId: activeTask.id, threadId: `task:${activeTask.id}`, from: 'maestro', to: dev.id, act: 'request', body: 'Nova direção', occurredAt: '2026-08-27T10:01:00Z' }
    ]
    const scene = projectOfficeScene({ agents: [dev], tasks: [activeTask], executions: [], messages })
    expect(scene.pulses).toEqual([{ id: 'new', agentId: 'dev', body: 'Nova direção', occurredAt: '2026-08-27T10:01:00Z' }])
  })

  it('is deterministic when input collections arrive in a different order', () => {
    const agents = [agent('reviewer', 'reviewer'), agent('maestro', 'maestro'), agent('dev')]
    const tasks = [task('b', 'reviewer'), task('a', 'dev')]
    const executions = [execution('run-b', 'b', 'reviewer', 'review'), execution('run-a', 'a', 'dev')]
    const first = projectOfficeScene({ agents, tasks, executions })
    const replay = projectOfficeScene({ agents: [...agents].reverse(), tasks: [...tasks].reverse(), executions: [...executions].reverse() })
    expect(replay).toEqual(first)
  })

  it('places queued agents in a three-slot Mirante queue and keeps overflow waiting', () => {
    const workers = [agent('a'), agent('b'), agent('c'), agent('d')]
    const tasks = workers.map((worker) => task(worker.id, worker.id, 'queued'))
    const executions = workers.map((worker) => execution(`run-${worker.id}`, worker.id, worker.id, 'implementation', 'queued'))
    const scene = projectOfficeScene({ agents: [agent('maestro', 'maestro', 'working'), ...workers], tasks, executions })
    const destinations = workers.map((worker) => scene.agents.find((item) => item.id === worker.id))
    expect(destinations.map((item) => item?.visualState)).toEqual(['delegating', 'delegating', 'delegating', 'starting'])
    expect(destinations.slice(0, 3).map((item) => item?.destinationId)).toEqual(['mirante-visitor-0', 'mirante-visitor-1', 'mirante-visitor-2'])
    expect(destinations[3]).toMatchObject({ visualState: 'starting', zone: 'hot-desk' })
  })
})

describe('latestPulse', () => {
  it('escolhe a instrução mais recente do Mirante (desempate estável pelo id) para o voo até a mesa', () => {
    const pulse = (id: string, agentId: string, occurredAt: string) => ({ id, agentId, body: 'instrução fictícia', occurredAt })
    expect(latestPulse([])).toBeUndefined()
    expect(latestPulse([pulse('a', 'dev', '2026-12-18T10:00:00.000Z'), pulse('b', 'rev', '2026-12-18T10:05:00.000Z'), pulse('c', 'dev', '2026-12-18T10:01:00.000Z')])?.id).toBe('b')
    expect(latestPulse([pulse('b', 'dev', '2026-12-18T10:00:00.000Z'), pulse('a', 'rev', '2026-12-18T10:00:00.000Z')])?.id).toBe('b')
  })
})
