import type { Agent, DomainEvent, Execution, PlanProposal, Project, Task } from '../../shared/domain'
import { DEMO_WORKSPACE_PATH } from './demo-office'

/** Demo fictícia `?demo=ipe`: o squad de 12 das telas aprovadas (Cerrado ao Entardecer v2). Nunca chega ao SQLite. */
const projectId = 'project-demo-ipe'
const at = (second: number) => new Date(Date.UTC(2026, 11, 14, 13, 16, 0) + second * 1000).toISOString()
export const IPE_NOW = at(80)

const squad = ['Capivara', 'Arara-azul', 'Onça-pintada', 'Tucano', 'Tamanduá', 'Tatu-bola', 'Coruja', 'Mico-leão-dourado', 'Lontra', 'Papagaio', 'Jabuti']
const reviewers = new Set(['Tatu-bola', 'Coruja'])
const doing: Record<string, string> = {
  'Arara-azul': 'Galeria de entregas', 'Onça-pintada': 'Filtro por período', Tucano: 'Mapa de dependências', 'Tamanduá': 'Limpeza de textos',
  'Mico-leão-dourado': 'Validação do formulário', Lontra: 'Gráfico de ritmo', Papagaio: 'Lista de critérios', Jabuti: 'Histórico de versões'
}

const file = (path: string, removed: string[], added: string[]) => [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, '@@ -1 +1 @@', ...removed.map((line) => `-${line}`), ...added.map((line) => `+${line}`)].join('\n')
const resumo = file('src/components/Resumo.tsx',
  ['export function Resumo({ entregas }: Props) {', '  const total = entregas.length', '  return <p>{total} entregas</p>', '}'],
  ['import type { Entrega } from "../services/entregas"', '', 'interface Props { entregas: Entrega[] }', '', '/** Taxa de conclusão em porcentagem inteira. */', 'export function taxaDeConclusao(entregas: Entrega[]) {', '  if (!entregas.length) return 0', '  const prontas = entregas.filter((item) => item.concluida)', '  return Math.round((prontas.length / entregas.length) * 100)', '}', '', 'export function Resumo({ entregas }: Props) {', '  const taxa = taxaDeConclusao(entregas)', '  return <section>', '    <p>{entregas.length} entregas</p>', '    <p>{taxa}% concluídas</p>', '  </section>', '}'])
/** O que cada agente alterou; a capivara entregou, os outros seguem em curso ou já entregaram antes. */
const earlier = [
  file('src/components/CardEntrega.tsx', ['  return <div>{titulo}</div>'], ['  return <article>', '    <h3>{titulo}</h3>', '  </article>']),
  file('src/components/ListaEntregas.tsx', ['  return null'], ['  return <ul>{itens}</ul>']),
  file('src/styles.css', [], ['.resumo { display: grid; gap: 8px; }']),
  file('src/index.ts', [], ["export { Resumo } from './components/Resumo'"]),
  file('src/agents/rotulos.ts', [], ["export const rotulo = 'Entrega'"]),
  file('src/services/entregas.ts', [], ['export interface Entrega { titulo: string; concluida: boolean }']),
  file('src/utils/datas.ts', [], ['export const hoje = () => new Date()'])
].join('\n')

export function createIpeEvents(): DomainEvent[] {
  const events: DomainEvent[] = []
  const add = (second: number, type: DomainEvent['type'], actorId: string, payload: unknown) => {
    events.push({ id: `ipe-${events.length}`, type, projectId, actorId, correlationId: `ipe-${events.length}`, occurredAt: at(second), payload: payload as Record<string, unknown> })
  }
  const project: Project = { id: projectId, name: 'Projeto Ipê', goal: 'Painel de entregas (dados fictícios)', workspacePath: DEMO_WORKSPACE_PATH, status: 'active', createdAt: at(-600), runtimeProfiles: { 'claude-code': 'claude-personal', 'codex-cli': 'codex-personal' } }
  add(-600, 'project.created', 'human', { project })
  const agent = (id: string, name: string, role: Agent['role'], status: Agent['status'], index: number): Agent => ({ id, projectId, name, role, runtime: index % 2 ? 'codex-cli' : 'claude-code', status, mission: 'Papel fictício da demonstração' })
  add(-599, 'agent.created', 'human', { agent: agent('maestro', 'Mirante', 'maestro', 'waiting', 0) })
  const idOf = (name: string) => `ipe-agent-${squad.indexOf(name) + 1}`
  squad.forEach((name, index) => add(-598, 'agent.created', 'maestro', { agent: agent(idOf(name), name, reviewers.has(name) ? 'reviewer' : 'developer', name === 'Capivara' ? 'waiting' : reviewers.has(name) ? 'reviewing' : 'working', index + 1) }))

  const task = (id: string, title: string, status: Task['status'], assigneeId: string, run?: string) => add(-500, 'task.created', 'maestro', { task: {
    id, projectId, title, objective: 'Tarefa fictícia da demonstração', acceptanceCriteria: ['Compilação passa'], dependencyIds: [], assigneeId, status, artifactIds: [],
    executionIds: run ? [run] : [], ...(run ? { currentExecutionId: run } : {}), createdAt: at(-500), updatedAt: at(-500) } satisfies Task })
  const run = (second: number, execution: Pick<Execution, 'id' | 'taskId' | 'agentId' | 'status'> & Partial<Execution>) => add(second, 'execution.created', 'maestro', { execution: { projectId, kind: 'implementation', provider: 'codex-cli', attempt: 1, isolation: 'git_worktree', startedAt: at(second), ...execution } })

  ;['Exportar em CSV', 'Atalhos de teclado', 'Modo compacto'].forEach((title, index) => task(`ipe-idea-${index}`, title, 'queued', idOf('Jabuti')))
  ;['Estrutura do painel', 'Tipos de entrega', 'Cartão de entrega', 'Lista de entregas', 'Datas em português'].forEach((title, index) => task(`ipe-done-${index}`, title, 'completed', idOf('Arara-azul'), index ? undefined : 'ipe-run-done'))
  run(-400, { id: 'ipe-run-done', taskId: 'ipe-done-0', agentId: idOf('Arara-azul'), status: 'succeeded', finishedAt: at(-340) })
  add(-340, 'evidence.recorded', 'system', { evidence: { id: 'evidence:ipe-run-done:git-diff', projectId, taskId: 'ipe-done-0', executionId: 'ipe-run-done', kind: 'file', label: 'Diff fictício', content: earlier, createdAt: at(-340) } })

  Object.entries(doing).forEach(([name, title], index) => {
    const id = `ipe-doing-${index}`
    task(id, title, 'in_progress', idOf(name), `ipe-run-${index}`)
    run(30, { id: `ipe-run-${index}`, taskId: id, agentId: idOf(name), status: 'running' })
    add(60, 'execution.activity', idOf(name), { executionId: `ipe-run-${index}`, agentId: idOf(name), taskId: id, kind: 'tool_started', tool: 'shell', target: index % 2 ? 'npm test' : 'npm run typecheck', actionCount: 1 })
  })
  ;[...reviewers].forEach((name, index) => {
    const id = `ipe-review-${index}`
    task(id, index ? 'Rótulos acessíveis' : 'Resumo por pessoa', 'in_review', idOf(name), `ipe-run-review-${index}`)
    run(30, { id: `ipe-run-review-${index}`, taskId: id, agentId: idOf(name), status: 'running', kind: 'review' })
    add(60, 'execution.activity', idOf(name), { executionId: `ipe-run-review-${index}`, agentId: idOf(name), taskId: id, kind: 'tool_started', tool: 'read', target: 'src/components/ListaEntregas.tsx', actionCount: 1 })
  })

  const capivara = idOf('Capivara')
  const delivery = 'ipe-delivery'
  const message = (second: number, from: string, to: string, body: string, taskId = delivery) => add(second, 'message.sent', from, { from, to, body, taskId, threadId: `task:${taskId}`, act: 'inform' })
  task(delivery, 'Taxa de conclusão no resumo', 'in_review', capivara, 'ipe-run-delivery')
  message(8, 'human', capivara, 'Inclua a taxa de conclusão no resumo.')
  run(10, { id: 'ipe-run-delivery', taskId: delivery, agentId: capivara, status: 'succeeded', finishedAt: at(28), commitSha: 'c0ffee1c0ffee1c0ffee1c0ffee1c0ffee1c0ffe', isolationBaseSha: 'ba5eba1ba5eba1ba5eba1ba5eba1ba5eba1ba5eb' })
  add(26, 'execution.activity', capivara, { executionId: 'ipe-run-delivery', agentId: capivara, taskId: delivery, kind: 'tool_finished', tool: 'shell', target: 'npm run build', actionCount: 1, status: 'ok' })
  message(27, capivara, 'human', 'Atualizei o resumo e conferi a compilação.')
  add(28, 'evidence.recorded', 'system', { evidence: { id: 'evidence:ipe-run-delivery:git-diff', projectId, taskId: delivery, executionId: 'ipe-run-delivery', kind: 'file', label: 'Diff fictício', content: resumo, createdAt: at(28) } })
  add(40, 'approval.requested', 'maestro', { approval: { id: 'ipe-approval', projectId, taskId: delivery, executionId: 'ipe-run-delivery', status: 'pending', requestedBy: 'maestro', requestedAt: at(40) }, summary: 'Entrega fictícia pronta' })

  add(62, 'plan.proposed', 'maestro', { plan: { id: 'ipe-plan', projectId, goal: 'Exportar o painel em CSV', summary: 'Exportação em CSV com botão no topo do painel', specialists: [], status: 'proposed', createdAt: at(62),
    tasks: [{ key: 'csv', title: 'Exportar em CSV', objective: 'Baixar as entregas visíveis', acceptanceCriteria: ['Arquivo abre na planilha'], developerKey: 'dev', reviewerKey: 'rev', dependencyKeys: [] }] } })
  message(64, 'maestro', 'human', 'O plano está pronto. Aguardo sua aprovação.', '')
  // Demonstração no modo autônomo: sem isto, cada tarefa na fila viraria pedido "Executar Dev".
  add(65, 'policy.configured', 'human', { policy: { id: `policy:${projectId}`, projectId, rules: { planning: 'allow', consultation: 'allow', implementation: 'allow', batch_dispatch: 'allow', integration: 'allow', plan_apply: 'allow' }, limits: {}, updatedAt: at(65) } })
  return events
}

/** Recorte fictício para conferir a revisão e o aviso de conflito sem conectar ao Electron ou ao Git real. */
export function createIntegrationDemoEvents(): DomainEvent[] {
  const executionId = 'ipe-run-done'
  const taskId = 'ipe-done-0'
  const approvalId = 'ipe-integration-demo-approval'
  const events = createIpeEvents().map((event): DomainEvent => {
    if (event.type !== 'execution.created') return event
    const payload = event.payload as { execution: Execution }
    if (payload.execution.id !== executionId) return event
    return {
      ...event,
      payload: {
        ...payload,
        execution: {
          ...payload.execution,
          commitSha: 'c0ffee1c0ffee1c0ffee1c0ffee1c0ffee1c0ffe',
          isolationBaseSha: 'ba5eba1ba5eba1ba5eba1ba5eba1ba5eba1ba5eb',
          workspacePath: '/projetos/ipe-ficticio/entregas/ipe-run-done',
          baseWorkspacePath: '/projetos/ipe-ficticio'
        }
      }
    }
  })
  events.push({
    id: 'ipe-integration-demo-approval-requested', type: 'approval.requested', projectId, actorId: 'maestro', correlationId: 'ipe-integration-demo', occurredAt: at(70),
    payload: { approval: { id: approvalId, projectId, taskId, executionId, status: 'pending', requestedBy: 'maestro', requestedAt: at(70) } }
  })
  events.push({
    id: 'ipe-integration-demo-approval-granted', type: 'approval.granted', projectId, actorId: 'human', correlationId: 'ipe-integration-demo', occurredAt: at(71),
    payload: { approvalId, taskId, executionId }
  })
  return events
}

/** Recorte fictício da pausa por limite, opt-in em `?demo=ipe&pause=limit`. */
export function createUsageLimitDemoEvents(): DomainEvent[] {
  const events = createIpeEvents()
  const taskId = 'ipe-usage-limit-task'
  const executionId = 'ipe-usage-limit-run'
  const pausedAt = IPE_NOW
  const resetsAt = at(80 + 60 * 60)
  const add = (second: number, type: DomainEvent['type'], actorId: string, payload: unknown) => {
    events.push({ id: `ipe-usage-${events.length}`, type, projectId, actorId, correlationId: `ipe-usage-${events.length}`, occurredAt: at(second), payload: payload as Record<string, unknown> })
  }
  const agentId = 'ipe-agent-3'
  add(70, 'task.created', 'maestro', { task: {
    id: taskId, projectId, title: 'Ajustar filtros do painel', objective: 'Corrigir o filtro por período', acceptanceCriteria: ['Filtro aceita datas válidas'],
    dependencyIds: [], assigneeId: agentId, status: 'in_progress', artifactIds: [], executionIds: [executionId], currentExecutionId: executionId,
    createdAt: at(70), updatedAt: at(70)
  } satisfies Task })
  add(71, 'execution.created', 'maestro', { execution: {
    id: executionId, projectId, taskId, agentId, kind: 'implementation', provider: 'codex-cli', status: 'running', attempt: 1,
    isolation: 'git_worktree', startedAt: at(71)
  } satisfies Execution })
  add(80, 'provider.usage_limit.paused', agentId, {
    provider: 'codex-cli', pausedAt, resetsAt, message: 'O Codex atingiu um limite de uso.', executionId, taskId
  })
  add(80, 'execution.cancelled', agentId, {
    executionId, taskId, reason: 'Pausada: limite de uso', usageLimit: { provider: 'codex-cli', resetsAt }
  })
  add(80, 'task.queued', agentId, { taskId, reason: 'usage_limit' })
  return events
}

/** Demo fictícia `?demo=ocioso`: projeto recém-aberto com squad ocioso, sem tarefas nem conversas. Nunca chega ao SQLite. */
export function createIdleDemoEvents(): DomainEvent[] {
  const idleProjectId = 'project-demo-ocioso'
  const events: DomainEvent[] = []
  const add = (second: number, type: DomainEvent['type'], actorId: string, payload: unknown) => {
    events.push({ id: `idle-${events.length}`, type, projectId: idleProjectId, actorId, correlationId: `idle-${events.length}`, occurredAt: at(second), payload: payload as Record<string, unknown> })
  }
  const project: Project = { id: idleProjectId, name: 'Projeto Cerrado (demo)', goal: 'Projeto fictício recém-aberto para validar o início da conversa com o Mirante', workspacePath: DEMO_WORKSPACE_PATH, status: 'active', createdAt: at(-60), runtimeProfiles: { 'claude-code': 'claude-personal', 'codex-cli': 'codex-personal' } }
  add(-60, 'project.created', 'human', { project })
  const agent = (id: string, name: string, role: Agent['role'], runtime: Agent['runtime']): Agent => ({ id, projectId: idleProjectId, name, role, runtime, status: 'idle', mission: 'Papel fictício da demonstração ociosa' })
  add(-59, 'agent.created', 'human', { agent: agent('maestro', 'Mirante', 'maestro', 'claude-code') })
  add(-58, 'agent.created', 'maestro', { agent: agent('idle-dev-1', 'Capivara', 'developer', 'codex-cli') })
  add(-57, 'agent.created', 'maestro', { agent: agent('idle-rev-1', 'Tatu-bola', 'reviewer', 'claude-code') })
  return events
}

/** Prévia fictícia da proposta de time livre; nunca chega ao SQLite. */
export function createT9ProposalDemoEvents(): DomainEvent[] {
  const id = 'project-demo-time-livre'
  const events: DomainEvent[] = []
  const add = (type: DomainEvent['type'], actorId: string, payload: unknown) => events.push({ id: `t9-${events.length}`, type, projectId: id, actorId, correlationId: `t9-${events.length}`, occurredAt: at(100 + events.length), payload: payload as Record<string, unknown> })
  const project: Project = { id, name: 'Projeto Ipê', goal: 'Ajudar equipes pequenas a acompanhar entregas', workspacePath: DEMO_WORKSPACE_PATH, status: 'active', createdAt: at(0), reviewPreference: 'as-needed' }
  add('project.created', 'human', { project })
  const maestro: Agent = { id: 'maestro', projectId: id, name: 'Mirante', role: 'maestro', runtime: 'claude-code', status: 'waiting', mission: 'Ajudar a montar um time de especialistas.' }
  add('agent.created', 'human', { agent: maestro })
  const plan: PlanProposal = {
    id: 't9-plan', projectId: id, goal: 'Criar uma área clara para acompanhar entregas e riscos', summary: 'Um painel leve que mostra progresso e próximos passos', status: 'proposed', createdAt: at(101),
    specialists: [
      { key: 'entregas', name: 'Nina · entregas', role: 'specialist', mission: 'Organizar o painel e resumir o andamento sem esconder riscos.', provider: 'claude-code' },
      { key: 'dados', name: 'Caio · dados', role: 'specialist', mission: 'Definir as informações de entrega e validar os estados vazios.', provider: 'codex-cli' }
    ],
    tasks: [
      { key: 't1', title: 'Definir o resumo das entregas', objective: 'Mostrar andamento, bloqueios e próximos passos em linguagem simples.', acceptanceCriteria: ['O resumo mostra progresso e bloqueios'], assigneeKey: 'entregas', developerKey: 'entregas', reviewerKey: 'dados', dependencyKeys: [] },
      { key: 't2', title: 'Montar a lista de entregas', objective: 'Exibir itens e deixar claro quando ainda não há dados.', acceptanceCriteria: ['A lista tem estado vazio claro'], assigneeKey: 'dados', developerKey: 'dados', dependencyKeys: ['t1'] }
    ]
  }
  add('plan.proposed', 'maestro', { plan })
  return events
}
