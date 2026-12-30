import { useEffect, useMemo, useState } from 'react'
import { isProviderId, type Agent, type PlanProposal, type PlanSpecialist, type PlanTask, type ProviderId } from '../../shared/domain'
import { providerCanImplement } from '../../shared/provider-capabilities'
import { API_KEY_PROVIDER, API_KEY_TOOL_LABEL, TOOL_CATALOG, type ToolDetection } from '../../shared/tool-detection'
import { providerLabel } from './runtime-provider-view'

export interface PlanEditorProps {
  plan: PlanProposal
  busy: boolean
  reviewPreference?: 'always' | 'as-needed'
  detections?: readonly ToolDetection[] | null
  apiKeyConfigured?: boolean
  checkingTools?: boolean
  projectAgents?: readonly Agent[]
  onCancel: () => void
  onSave: (plan: PlanProposal) => void
  onOpenTools?: () => void
}

const sameList = (left: string[], right: string[]) => left.length === right.length && left.every((item, index) => item === right[index])
const assignee = (task: PlanTask) => task.assigneeKey || task.developerKey

function previewImpacts(original: PlanProposal, draft: PlanProposal): string[] {
  const impacts: string[] = []
  const originalTasks = new Map(original.tasks.map((task) => [task.key, task]))
  for (const task of draft.tasks) {
    const previous = originalTasks.get(task.key)
    if (!previous) impacts.push(`Nova tarefa: ${task.title}.`)
    else {
      if (assignee(previous) !== assignee(task)) impacts.push(`Responsável alterado em “${task.title}”.`)
      if (previous.reviewerKey !== task.reviewerKey) impacts.push(`Revisor alterado em “${task.title}”.`)
      if (!sameList(previous.dependencyKeys, task.dependencyKeys)) impacts.push(`Dependências alteradas em “${task.title}”.`)
      if (previous.title !== task.title || previous.objective !== task.objective) impacts.push(`Escopo alterado em “${task.title}”.`)
    }
  }
  for (const specialist of original.specialists) {
    const next = draft.specialists.find((candidate) => candidate.key === specialist.key)
    if (!next) impacts.push(`O especialista “${specialist.name}” será retirado do time.`)
    else if (next.name !== specialist.name || next.mission !== specialist.mission || next.provider !== specialist.provider || next.model !== specialist.model) impacts.push(`Nome, missão ou provedor de “${specialist.name}” será alterado.`)
  }
  for (const specialist of draft.specialists) if (!original.specialists.some((candidate) => candidate.key === specialist.key)) impacts.push(`“${specialist.name}” será incluído no time.`)
  for (const task of original.tasks) if (!draft.tasks.some((candidate) => candidate.key === task.key)) impacts.push(`A tarefa “${task.title}” será removida.`)
  if (!sameList(original.tasks.map((task) => task.key), draft.tasks.map((task) => task.key))) impacts.push('A ordem das tarefas será recalculada respeitando as dependências.')
  if (original.goal !== draft.goal) impacts.push('O objetivo da missão mudou.')
  return impacts
}

function freeKey(specialists: PlanSpecialist[]): string {
  let number = 1
  while (specialists.some((specialist) => specialist.key === `especialista-${number}`)) number += 1
  return `especialista-${number}`
}

/** Mirrors Main's resolvePlanSpecialistRuntime fallback for "Conforme o projeto". */
export function projectProviderForSpecialist(specialist: PlanSpecialist, agents: readonly Agent[] = [], fallback: ProviderId = 'codex-cli'): ProviderId {
  const preferredId = specialist.role === 'developer' ? 'dev' : specialist.role === 'reviewer' ? 'reviewer' : undefined
  const candidates = [
    ...(preferredId ? [agents.find((agent) => agent.id === preferredId)] : []),
    ...agents.filter((agent) => agent.role === specialist.role),
    agents.find((agent) => agent.id === 'maestro')
  ]
  return candidates.find((candidate) => candidate && isProviderId(candidate.runtime))?.runtime as ProviderId | undefined ?? fallback
}

function providerUnavailableReason(provider: ProviderId, detections: readonly ToolDetection[] | null | undefined, checking: boolean, apiKeyConfigured = false): string {
  if (checking) return 'Verificando…'
  if (!providerCanImplement(provider)) return 'Só conversa e leitura por enquanto.'
  if (provider === API_KEY_PROVIDER) return apiKeyConfigured ? 'Chave de API pronta.' : 'Configure e teste uma chave de API em Ferramentas.'
  const detection = detections?.find((item) => item.provider === provider)
  return detection?.nextAction || detection?.detail || 'Não está pronta neste computador.'
}

export function PlanEditor({ plan, busy, reviewPreference, detections, apiKeyConfigured = false, checkingTools = false, projectAgents = [], onCancel, onSave, onOpenTools }: PlanEditorProps) {
  const [draft, setDraft] = useState<PlanProposal>(plan)
  useEffect(() => setDraft(plan), [plan.id, plan.editedAt])
  const impacts = useMemo(() => previewImpacts(plan, draft), [plan, draft])
  const incompleteSpecialist = draft.specialists.some((specialist) => !specialist.name.trim() || !specialist.mission.trim())
  const missingRequiredReview = reviewPreference === 'always' && draft.tasks.some((task) => !task.reviewerKey)
  const readyEditorProviders = new Set<string>((detections ?? []).filter((item) => item.state === 'ready' && providerCanImplement(item.provider)).map((item) => item.provider))
  if (apiKeyConfigured) readyEditorProviders.add(API_KEY_PROVIDER)
  const hasCursorReady = Boolean(detections?.some((item) => item.provider === 'cursor-agent' && item.state === 'ready'))
  const cursorOnlyReady = hasCursorReady && readyEditorProviders.size === 0
  const projectFallback: ProviderId = apiKeyConfigured && !(detections ?? []).some((item) => item.state === 'ready' && providerCanImplement(item.provider)) ? API_KEY_PROVIDER : 'codex-cli'
  const resolvedProvider = (specialist: PlanSpecialist) => specialist.provider ?? projectProviderForSpecialist(specialist, projectAgents, projectFallback)
  const blockedSpecialists = draft.specialists.filter((specialist) => !providerCanImplement(resolvedProvider(specialist)) || !readyEditorProviders.has(resolvedProvider(specialist) as ToolDetection['provider']))
  const noReadyEditor = !checkingTools && readyEditorProviders.size === 0

  const updateTask = (key: string, update: Partial<PlanTask>) => setDraft((current) => ({ ...current, tasks: current.tasks.map((task) => task.key === key ? { ...task, ...update } : task) }))
  const setAssignee = (task: PlanTask, nextKey: string) => updateTask(task.key, {
    assigneeKey: nextKey,
    developerKey: nextKey,
    reviewerKey: task.reviewerKey === nextKey ? undefined : task.reviewerKey
  })
  const toggleDependency = (task: PlanTask, dependencyKey: string) => updateTask(task.key, { dependencyKeys: task.dependencyKeys.includes(dependencyKey) ? task.dependencyKeys.filter((key) => key !== dependencyKey) : [...task.dependencyKeys, dependencyKey] })
  const moveTask = (index: number, direction: -1 | 1) => setDraft((current) => {
    const target = index + direction
    if (target < 0 || target >= current.tasks.length) return current
    const tasks = [...current.tasks]
    const [moved] = tasks.splice(index, 1)
    tasks.splice(target, 0, moved)
    return { ...current, tasks }
  })
  const removeSpecialist = (specialistKey: string) => setDraft((current) => {
    if (current.specialists.length <= 1) return current
    const specialists = current.specialists.filter((specialist) => specialist.key !== specialistKey)
    const fallback = specialists[0].key
    return {
      ...current,
      specialists,
      tasks: current.tasks.map((task) => ({
        ...task,
        ...(assignee(task) === specialistKey ? { assigneeKey: fallback, developerKey: fallback } : {}),
        ...(task.reviewerKey === specialistKey ? { reviewerKey: undefined } : {})
      }))
    }
  })
  const addSpecialist = () => setDraft((current) => current.specialists.length >= 3 ? current : {
    ...current,
    specialists: [...current.specialists, { key: freeKey(current.specialists), name: `Especialista ${current.specialists.length + 1}`, role: 'specialist', mission: '' }]
  })
  const updateSpecialist = (key: string, update: Partial<PlanSpecialist>) => setDraft((current) => ({ ...current, specialists: current.specialists.map((specialist) => specialist.key === key ? { ...specialist, ...update } : specialist) }))
  const validAssignments = draft.tasks.every((task) => draft.specialists.some((specialist) => specialist.key === assignee(task)))
  const canSave = !busy && !checkingTools && readyEditorProviders.size > 0 && Boolean(draft.goal.trim()) && Boolean(draft.summary.trim()) && draft.specialists.length >= 1 && draft.specialists.length <= 3 && !incompleteSpecialist && validAssignments && !missingRequiredReview && blockedSpecialists.length === 0

  return <section className="plan-editor" aria-label="Editar proposta do Mirante">
    <div className="plan-editor-heading">
      <div><span className="mirante-command-label">Revisão antes de começar</span><h3>Monte o time com o Mirante</h3><p>Ajuste quem entra, o nome e a missão de cada pessoa. Nada é criado antes de você montar o time.</p></div>
      <button type="button" className="text-action is-quiet" disabled={busy} onClick={onCancel}>Fechar edição</button>
    </div>
    <div className="plan-editor-basics">
      <label>Objetivo<textarea rows={2} value={draft.goal} onChange={(event) => setDraft((current) => ({ ...current, goal: event.target.value }))} /></label>
      <label>Resumo<textarea rows={2} value={draft.summary} onChange={(event) => setDraft((current) => ({ ...current, summary: event.target.value }))} /></label>
    </div>
    {checkingTools && <div className="plan-impact-warning" role="status"><strong>Verificando…</strong><span>Vamos conferir quais ferramentas estão prontas para editar antes de salvar.</span></div>}
    {!checkingTools && noReadyEditor && <div className="plan-impact-warning" role="status"><strong>{cursorOnlyReady ? 'O Cursor só conversa e lê por enquanto.' : 'Nenhuma ferramenta pronta para editar.'}</strong><span>Para editar arquivos com este plano, conecte Claude, Codex ou uma chave de API (OpenAI compatível) em Ferramentas locais.</span>{onOpenTools && <button type="button" onClick={onOpenTools}>Abrir ferramentas locais</button>}</div>}
    <section className="plan-editor-team" aria-labelledby="plan-editor-team-title">
      <div className="plan-editor-section-title"><h4 id="plan-editor-team-title">Seu time ({draft.specialists.length}/3)</h4><button type="button" disabled={busy || draft.specialists.length >= 3} onClick={addSpecialist}>Adicionar especialista</button></div>
      {draft.specialists.map((specialist) => <article key={specialist.key}>
        <div className="plan-editor-specialist-fields">
          <label>Nome<input value={specialist.name} onChange={(event) => updateSpecialist(specialist.key, { name: event.target.value })} /></label>
          <label>Missão<textarea rows={2} value={specialist.mission} onChange={(event) => updateSpecialist(specialist.key, { mission: event.target.value })} /></label>
          <div className="plan-editor-selects">
            <label>Provedor<select value={specialist.provider ?? ''} onChange={(event) => updateSpecialist(specialist.key, { provider: event.target.value ? event.target.value as PlanSpecialist['provider'] : undefined })}>
              <option value="" disabled={checkingTools || !readyEditorProviders.has(projectProviderForSpecialist(specialist, projectAgents, projectFallback))}>{checkingTools ? 'Verificando… · conforme o projeto' : `Conforme o projeto · ${providerLabel(projectProviderForSpecialist(specialist, projectAgents, projectFallback))}`}</option>
              {specialist.provider && (!providerCanImplement(specialist.provider) || !readyEditorProviders.has(specialist.provider)) && <option value={specialist.provider} disabled>{providerLabel(specialist.provider)} — {providerUnavailableReason(specialist.provider, detections, checkingTools, apiKeyConfigured)}</option>}
              {TOOL_CATALOG.filter((tool) => providerCanImplement(tool.provider) && readyEditorProviders.has(tool.provider)).map((tool) => <option key={tool.provider} value={tool.provider}>{providerLabel(tool.provider)}</option>)}
              {readyEditorProviders.has(API_KEY_PROVIDER) && <option value={API_KEY_PROVIDER}>{API_KEY_TOOL_LABEL}</option>}
            </select></label>
            {!checkingTools && blockedSpecialists.some((blocked) => blocked.key === specialist.key) && <small role="alert">{providerCanImplement(resolvedProvider(specialist)) ? `${providerLabel(resolvedProvider(specialist))} não está pronta. Escolha uma ferramenta pronta para editar antes de salvar.` : 'O Cursor só conversa e lê por enquanto. Escolha Claude ou Codex prontos antes de salvar.'}</small>}
            <label>Modelo (opcional)<input value={specialist.model ?? ''} placeholder="Usar o padrão do provedor" onChange={(event) => updateSpecialist(specialist.key, { model: event.target.value.trim() || undefined })} /></label>
          </div>
        </div>
        {draft.specialists.length > 1 && <button type="button" className="text-action is-quiet" disabled={busy} onClick={() => removeSpecialist(specialist.key)}>Retirar da proposta</button>}
      </article>)}
    </section>
    {impacts.length > 0 && <div className="plan-impact-warning" role="status"><strong>O que muda ao salvar</strong><ul>{impacts.map((impact) => <li key={impact}>{impact}</li>)}</ul></div>}
    {missingRequiredReview && <div className="plan-impact-warning" role="alert"><strong>Este projeto pede revisão em todas as tarefas.</strong><span>Escolha outro especialista como revisor de cada tarefa para continuar.</span></div>}
    <div className="plan-editor-tasks"><div className="plan-editor-section-title"><h4>Tarefas e responsáveis</h4><small>{draft.tasks.length} tarefas · use ↑ ↓ para ajustar a ordem proposta</small></div>
      {draft.tasks.map((task, index) => <article className="plan-editor-task" key={task.key}>
        <div className="plan-editor-task-top"><span className="plan-task-order">{String(index + 1).padStart(2, '0')}</span><div><strong>{task.key}</strong><small>{task.dependencyKeys.length ? `depende de ${task.dependencyKeys.join(', ')}` : 'pode iniciar primeiro'}</small></div><div className="plan-order-actions"><button type="button" aria-label={`Mover ${task.title} para cima`} disabled={busy || index === 0} onClick={() => moveTask(index, -1)}>↑</button><button type="button" aria-label={`Mover ${task.title} para baixo`} disabled={busy || index === draft.tasks.length - 1} onClick={() => moveTask(index, 1)}>↓</button></div></div>
        <label>Título<input value={task.title} onChange={(event) => updateTask(task.key, { title: event.target.value })} /></label>
        <label>Objetivo<textarea rows={2} value={task.objective} onChange={(event) => updateTask(task.key, { objective: event.target.value })} /></label>
        <div className="plan-editor-selects">
          <label>Responsável<select value={assignee(task)} onChange={(event) => setAssignee(task, event.target.value)}>{draft.specialists.map((specialist) => <option key={specialist.key} value={specialist.key}>{specialist.name || 'Sem nome'}</option>)}</select></label>
          <label>Revisor<select value={task.reviewerKey ?? ''} onChange={(event) => updateTask(task.key, { reviewerKey: event.target.value || undefined })}><option value="">Sem revisor · eu aprovo</option>{draft.specialists.filter((specialist) => specialist.key !== assignee(task)).map((specialist) => <option key={specialist.key} value={specialist.key}>{specialist.name || 'Sem nome'}</option>)}</select></label>
        </div>
        <fieldset className="plan-dependency-picker"><legend>Pré-requisitos</legend><div>{draft.tasks.filter((candidate) => candidate.key !== task.key).map((candidate) => <label key={candidate.key} className={task.dependencyKeys.includes(candidate.key) ? 'selected' : ''}><input type="checkbox" checked={task.dependencyKeys.includes(candidate.key)} onChange={() => toggleDependency(task, candidate.key)} /><span>{candidate.title}</span></label>)}</div></fieldset>
      </article>)}
    </div>
    <div className="plan-actions plan-editor-actions"><button type="button" disabled={busy} onClick={onCancel}>Cancelar</button><button type="button" className="is-primary" disabled={!canSave} onClick={() => onSave(draft)}>Salvar ajustes e revisar impactos</button></div>
  </section>
}
