import type { Agent, DomainEvent, Execution, Project, Task } from '../../shared/domain'
import { OFFICE_ANIMAL_LABELS, OFFICE_ANIMALS } from '../../shared/animals'

const projectId = 'project-demo-office'
/** Pasta fictícia de todos os projetos da demonstração (o Mirante da demo já diz "pasta escolhida"). */
export const DEMO_WORKSPACE_PATH = '/demo/mirante'
const timestamp = (index: number) => `2026-08-28T10:${String(Math.floor(index / 60)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}.000Z`
export const DEMO_NOW = timestamp(70)

function demoEvent(index: number, type: DomainEvent['type'], actorId: string, payload: unknown): DomainEvent {
  return { id: `demo-event-${index}`, type, projectId, actorId, correlationId: `demo-correlation-${index}`, occurredAt: timestamp(index), payload: payload as Record<string, unknown> }
}

function demoAgent(index: number): Agent {
  const roles: Agent['role'][] = ['developer', 'reviewer', 'developer', 'reviewer', 'developer', 'developer', 'reviewer', 'developer', 'reviewer', 'developer', 'reviewer']
  const role = roles[index - 1] ?? 'developer'
  const status: Agent['status'] = index === 1 ? 'working' : index === 2 ? 'reviewing' : index === 3 ? 'blocked' : index === 4 ? 'working' : index === 5 ? 'waiting' : index === 8 || index === 9 || index === 11 ? 'working' : 'idle'
  return { id: `demo-agent-${index}`, projectId, name: OFFICE_ANIMAL_LABELS[OFFICE_ANIMALS[index - 1] ?? 'capivara'], role, runtime: index === 1 ? 'claude-code' : 'codex-cli', status, model: index % 2 ? 'modelo-de-exemplo' : undefined, mission: `Responsável pelo eixo ${index}` }
}

function demoMirante(): Agent {
  return {
    id: 'maestro',
    projectId,
    name: 'Mirante',
    role: 'maestro',
    runtime: 'codex-cli',
    status: 'working',
    model: 'modelo-alternativo',
    mission: 'Orquestrar objetivos, delegações e aprovações humanas'
  }
}

function demoTask(index: number, assigneeId: string): Task {
  const statuses: Task['status'][] = ['in_progress', 'in_review', 'in_progress', 'in_review', 'failed', 'completed', 'in_progress', 'queued', 'in_progress', 'queued', 'in_progress']
  const status = statuses[index - 1] ?? 'queued'
  return {
    id: `demo-task-${index}`, projectId, title: ['API de autenticação', 'Revisar layout do Floor', 'Pipeline de dados', 'Aprovação de release', 'Auditar permissões', 'Documentar API', 'Testes de integração', 'Consolidar evidências', 'Refinar acessibilidade', 'Mapear riscos', 'Preparar entrega'][index - 1] ?? `Missão ${index}`,
    objective: 'Entregar resultado verificável para o projeto', acceptanceCriteria: ['Critério operacional passa'], dependencyIds: [], assigneeId,
    status, artifactIds: [], executionIds: status === 'queued' ? [] : [`demo-run-${index}`], currentExecutionId: status === 'queued' ? undefined : `demo-run-${index}`,
    createdAt: timestamp(20 + index), updatedAt: timestamp(30 + index)
  }
}

function demoExecution(index: number, taskId: string, agentId: string, kind: Execution['kind'] = 'implementation'): Execution {
  // Keep the first implementation in "starting" so visual QA can assert the
  // delegation pulse while the agent is being routed from the Mirante room.
  const status: Execution['status'] = index === 1 ? 'starting' : 'running'
  return { id: `demo-run-${index}`, projectId, taskId, kind, agentId, provider: index === 1 ? 'claude-code' : 'codex-cli', model: index % 2 ? 'modelo-de-exemplo' : undefined, status, attempt: 1, startedAt: timestamp(35 + index) }
}

/** In-memory only fixture used for visual QA. It never reaches the SQLite event repository. */
export function createDemoOfficeEvents(requestedCount: 6 | 12 = 6): DomainEvent[] {
  const count = requestedCount === 12 ? 11 : 5
  const project: Project = { id: projectId, name: requestedCount === 12 ? 'Demonstração fictícia · Time de 12' : 'Demonstração fictícia · Time de 6', goal: 'Demonstração visual dos estados operacionais', workspacePath: DEMO_WORKSPACE_PATH, status: 'active', createdAt: timestamp(0), runtimeProfiles: { 'claude-code': 'claude-personal' }, reviewPreference: 'as-needed' }
  const events: DomainEvent[] = [demoEvent(0, 'project.created', 'human', { project }), demoEvent(1, 'agent.created', 'human', { agent: demoMirante() })]
  for (let index = 1; index <= count; index += 1) events.push(demoEvent(index + 1, 'agent.created', 'maestro', { agent: demoAgent(index) }))
  const tasks = Array.from({ length: count }, (_, index) => demoTask(index + 1, `demo-agent-${index + 1}`))
  tasks.forEach((task, index) => events.push(demoEvent(20 + index, 'task.created', 'maestro', { task })))
  // The first specialist works, the second reviews in a room, the third is blocked,
  // and the fourth carries a secondary consultation without being cloned.
  events.push(demoEvent(50, 'execution.created', 'demo-agent-1', { execution: demoExecution(1, tasks[0].id, 'demo-agent-1') }))
  events.push(demoEvent(51, 'execution.created', 'demo-agent-2', { execution: demoExecution(2, tasks[1].id, 'demo-agent-2', 'review') }))
  events.push(demoEvent(52, 'agent.status.changed', 'human', { agentId: 'demo-agent-3', status: 'blocked' }))
  if (count >= 5) events.push(demoEvent(53, 'execution.created', 'demo-agent-4', { execution: requestedCount === 12 ? demoExecution(4, tasks[3].id, 'demo-agent-4') : { ...demoExecution(4, tasks[3].id, 'demo-agent-4'), status: 'succeeded', finishedAt: timestamp(55) } }))
  if (count >= 5) events.push(demoEvent(54, 'execution.created', 'demo-agent-4', { execution: requestedCount === 12 ? demoExecution(5, tasks[0].id, 'demo-agent-4', 'consultation') : { ...demoExecution(5, tasks[0].id, 'demo-agent-4', 'consultation'), status: 'succeeded', finishedAt: timestamp(54) } }))
  events.push(demoEvent(55, 'message.sent', 'maestro', { from: 'maestro', to: 'demo-agent-1', body: 'Priorize o caminho crítico.', taskId: tasks[0].id, threadId: `task:${tasks[0].id}`, act: 'request' }))
  if (count >= 4) {
    events.push(demoEvent(56, 'approval.requested', 'maestro', {
      approval: {
        id: 'demo-approval-1',
        projectId,
        taskId: tasks[3].id,
        executionId: 'demo-run-4',
        status: 'pending',
        requestedBy: 'maestro',
        requestedAt: timestamp(56)
      },
      summary: 'Release pronta para decisão do chefe'
    }))
  }
  if (requestedCount === 12) {
    const plan = { id: 'demo-plan-pending', projectId, goal: 'Demo fictícia: planejar uma entrega', summary: 'Plano aguardando decisão', specialists: [], tasks: [], status: 'proposed' as const, createdAt: timestamp(61) }
    events.push(demoEvent(61, 'plan.proposed', 'maestro', { plan }))
    events.push(demoEvent(62, 'execution.created', 'demo-agent-6', { execution: { ...demoExecution(6, tasks[5].id, 'demo-agent-6'), status: 'failed', error: 'Falha fictícia de demonstração', finishedAt: timestamp(62) } }))
    events.push(demoEvent(63, 'execution.created', 'demo-agent-7', { execution: { ...demoExecution(7, tasks[6].id, 'demo-agent-7'), status: 'timed_out', error: 'Tempo esgotado fictício de demonstração', finishedAt: timestamp(63) } }))
    events.push(demoEvent(64, 'policy.evaluated', 'human', { decision: { id: 'demo-policy-unavailable', projectId, action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'demo-agent-8', reason: 'Ferramenta indisponível neste computador (fixture fictícia)', occurredAt: timestamp(64) } }))
    events.push(demoEvent(65, 'policy.evaluated', 'human', { decision: { id: 'demo-policy-profile', projectId, action: 'implementation', effect: 'deny', allowed: false, actorId: 'human', resourceId: 'demo-agent-9', reason: 'Sem perfil para a ferramenta (fixture fictícia)', occurredAt: timestamp(65) } }))
    events.push(demoEvent(66, 'agent.status.changed', 'human', { agentId: 'demo-agent-3', status: 'blocked', reason: 'Aguardando dependência fictícia' }))
    events.push(demoEvent(67, 'execution.created', 'demo-agent-11', { execution: { ...demoExecution(11, tasks[10].id, 'demo-agent-11'), status: 'running', startedAt: timestamp(1) } }))
  }
  events.push(demoEvent(57, 'execution.activity', 'demo-agent-1', { executionId: 'demo-run-1', agentId: 'demo-agent-1', taskId: tasks[0].id, kind: 'tool_started', tool: 'shell', target: 'npm test', actionCount: 1 }))
  events.push(demoEvent(58, 'execution.activity', 'demo-agent-2', { executionId: 'demo-run-2', agentId: 'demo-agent-2', taskId: tasks[1].id, kind: 'tool_started', tool: 'read', target: 'src/demo/calculadora.ts', actionCount: 1 }))
  events.push(demoEvent(59, 'execution.activity', 'demo-agent-1', { executionId: 'demo-run-1', agentId: 'demo-agent-1', taskId: tasks[0].id, kind: 'tool_finished', tool: 'shell', target: 'npm test', actionCount: 0, status: 'ok' }))
  events.push(demoEvent(60, 'execution.activity', 'demo-agent-1', { executionId: 'demo-run-1', agentId: 'demo-agent-1', taskId: tasks[0].id, kind: 'tool_started', tool: 'read', target: 'src/demo/calculadora.ts', actionCount: 1 }))
  // A demonstração roda no modo autônomo: sem isto, cada tarefa na fila viraria pedido "Executar Dev".
  events.push(demoEvent(68, 'policy.configured', 'human', { policy: { id: `policy:${projectId}`, projectId, rules: { planning: 'allow', consultation: 'allow', implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow' }, limits: {}, updatedAt: timestamp(68) } }))
  return events
}
