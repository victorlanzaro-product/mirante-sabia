import { useAppStore } from './store'
import type { ProviderId } from '../../shared/domain'
import { runtimeSelectorOptions } from './runtime-provider-view'

export function runtimeChangeForAgent(agent: { id: string }, provider: ProviderId) {
  return { agentId: agent.id, provider, model: undefined }
}

export function modelFieldProps(agent: { id: string; model?: string }) {
  return { key: agent.id, defaultValue: agent.model ?? '' }
}

export function modelChangeForAgent(agent: { id: string; runtime: ProviderId | 'unsupported'; model?: string }, value: string) {
  const model = value.trim() || undefined
  return model !== agent.model ? { agentId: agent.id, provider: agent.runtime as ProviderId, model } : undefined
}

const contextLabels = {
  operator_instruction: 'Orientação do operador',
  consultation_summary: 'Análise do squad',
  implementation_summary: 'Entrega do Dev',
  review_feedback: 'Feedback do Reviewer',
  decision: 'Decisão',
  memory_summary: 'Memória condensada'
} as const

const when = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function Inspector({ agentId, taskId, providers = [], onSetRuntime }: { agentId?: string; taskId?: string; providers?: Array<{ provider: ProviderId; available: boolean; version?: string; error?: string }>; onSetRuntime?: (input: { agentId: string; provider: ProviderId; model?: string }) => void }) {
  const { project, agents, tasks, executions, evidence, contexts, messages } = useAppStore()
  const agent = agents.find((item) => item.id === agentId)
  const task = tasks.find((item) => item.id === taskId)
  if (!agent) return <aside className="inspector inspector-empty"><strong>Selecione um agente</strong><span>Abra um nó do squad para ver o que ele sabe e o que produziu.</span></aside>

  const agentExecutions = executions.filter((execution) => execution.taskId === task?.id && execution.agentId === agent.id)
  const runtimeBusy = executions.some((run) => run.agentId === agent.id && ['queued', 'starting', 'running'].includes(run.status))
  const dependencies = task?.dependencyIds.map((id) => tasks.find((item) => item.id === id)).filter((item): item is NonNullable<typeof item> => Boolean(item)) ?? []
  const executionIds = new Set(agentExecutions.map((execution) => execution.id))
  const agentEvidence = evidence.filter((item) => executionIds.has(item.executionId))
  const receivedContexts = contexts
    .filter((context) => context.taskId === task?.id && context.audienceIds.includes(agent.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const agentMessages = messages
    .filter((message) => message.taskId === task?.id && (message.to === agent.id || message.from === agent.id))
    .filter((message) => message.act !== 'inform' || message.executionId === undefined)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 12)

  return <aside className="inspector" aria-label={`Inspetor de ${agent.name}`}>
    <div className="inspector-agent">
      <div><span className="inspector-role">{agent.role}</span><h3>{agent.name}</h3></div>
      <span className={`inspector-status ${agent.status}`}>{agent.status}</span>
    </div>
    {agent.runtime !== 'human' && <div className="agent-runtime"><label>Runtime <select value={agent.runtime} disabled={runtimeBusy} onChange={(event) => { const provider = event.target.value as ProviderId; onSetRuntime?.(runtimeChangeForAgent(agent, provider)) }}>
      {runtimeSelectorOptions(providers).map((item) => <option key={item.provider} value={item.provider} disabled={item.disabled}>{item.label}{item.reason ? ` — ${item.reason}` : ''}</option>)}
    </select></label><label>Modelo (opcional) <input {...modelFieldProps(agent)} aria-label="Modelo (opcional)" disabled={runtimeBusy} placeholder="Padrão do provider" onBlur={(event) => { const change = modelChangeForAgent({ ...agent, runtime: agent.runtime as ProviderId | 'unsupported' }, event.currentTarget.value); if (change) onSetRuntime?.(change) }} /></label><p>Perfil: <strong>{project?.runtimeProfiles?.[agent.runtime as ProviderId] ?? (agent.runtime === 'codex-cli' ? project?.runtimeProfile : undefined) ?? 'pendente'}</strong>{agent.specialistVersion ? <> · especialista <strong>v{agent.specialistVersion}</strong></> : null}</p></div>}
    {agent.mission && <p className="agent-mission">{agent.mission}</p>}

    {!task && <p className="inspector-hint">Este agente não tem uma tarefa atual. Selecione uma tarefa para ver execuções, contexto e evidências.</p>}
    {task && <>
    <section className="inspector-section task-brief">
      <div className="inspector-heading"><span>Tarefa atual</span><b>{task.status.replace('_', ' ')}</b></div>
      <strong>{task.title}</strong>
      <p>{task.objective}</p>
      <ul>{task.acceptanceCriteria.map((criterion) => <li key={criterion}>{criterion}</li>)}</ul>
      {dependencies.length > 0 && <div className="dependency-summary"><span>Pré-requisitos</span>{dependencies.map((dependency) => <div key={dependency.id}><strong>{dependency.title}</strong><small>{dependency.status.replace('_', ' ')}</small></div>)}</div>}
    </section>

    <section className="inspector-section">
      <div className="inspector-heading"><span>Contexto recebido</span><b>{receivedContexts.length}</b></div>
      <div className="context-stack">{receivedContexts.length ? receivedContexts.map((context) => <article className={`context-card ${context.kind}`} key={context.id}>
        <header><span>{contextLabels[context.kind]}</span><time>{when(context.createdAt)}</time></header>
        <p>{context.content}</p>
        <footer>de {context.sourceAgentId}{context.evidenceIds.length ? ` · ${context.evidenceIds.length} evidência(s)` : ''}</footer>
      </article>) : <p className="inspector-hint">Nenhum contexto foi direcionado a este agente.</p>}</div>
    </section>

    <section className="inspector-section">
      <div className="inspector-heading"><span>Inbox / handoffs</span><b>{agentMessages.length}</b></div>
      <div className="message-list">{agentMessages.length ? agentMessages.map((message) => <article key={message.id} className={message.to === agent.id ? 'incoming' : 'outgoing'}>
        <header><span>{message.act}</span><time>{when(message.occurredAt)}</time></header>
        <p>{message.body}</p>
        <footer>{message.from} → {message.to}</footer>
      </article>) : <p className="inspector-hint">Nenhuma mensagem operacional nesta tarefa.</p>}</div>
    </section>

    <section className="inspector-section">
      <div className="inspector-heading"><span>Execuções</span><b>{agentExecutions.length}</b></div>
      <div className="execution-list">{agentExecutions.length ? [...agentExecutions].reverse().map((execution) => <article key={execution.id}>
        <span>{execution.kind}</span><strong>{execution.status}</strong><small>tentativa {execution.attempt}{execution.startedAt ? ` · ${when(execution.startedAt)}` : ''}</small><small>{execution.provider} · {execution.runtimeProfile === 'codex-personal' ? 'pessoal' : 'perfil não registrado'}{execution.model ? ` · ${execution.model}` : ' · modelo padrão'}{execution.usage ? ` · ${(execution.usage.outputBytes / 1024).toFixed(1)} KB · ${execution.usage.outputLines} linhas` : ''}{execution.providerThreadId ? ` · sessão ${execution.providerThreadId.slice(0, 8)}` : ''}</small>{execution.usage && (execution.usage.inputTokens !== undefined || execution.usage.outputTokens !== undefined || execution.usage.estimatedCostUsd !== undefined) && <small>{execution.usage.inputTokens ?? 0} in · {execution.usage.outputTokens ?? 0} out{execution.usage.cachedInputTokens !== undefined ? ` · ${execution.usage.cachedInputTokens} cache` : ''}{execution.usage.estimatedCostUsd !== undefined ? ` · US$ ${execution.usage.estimatedCostUsd.toFixed(4)}` : ' · custo não informado'}</small>}{execution.isolation && <small>{execution.isolation === 'git_worktree' ? 'worktree isolado' : 'workspace compartilhado'}{execution.commitSha ? ` · ${execution.commitSha.slice(0, 8)}` : ''}{execution.integratedAt ? ' · integrado' : ''}</small>}
      </article>) : <p className="inspector-hint">Este agente ainda não executou a tarefa.</p>}</div>
    </section>

    <section className="inspector-section">
      <div className="inspector-heading"><span>Evidências</span><b>{agentEvidence.length}</b></div>
      <div className="evidence-list">{agentEvidence.length ? [...agentEvidence].reverse().map((item) => <article key={item.id}>
        <span>{item.kind}</span><strong>{item.label}</strong>{item.content && <p>{item.content}</p>}
      </article>) : <p className="inspector-hint">Nenhuma evidência registrada por este agente.</p>}</div>
    </section>
    </>}
  </aside>
}
