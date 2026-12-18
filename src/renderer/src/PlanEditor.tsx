import { useEffect, useMemo, useState } from 'react'
import type { PlanProposal, PlanTask } from '../../shared/domain'

export interface PlanEditorProps {
  plan: PlanProposal
  busy: boolean
  onCancel: () => void
  onSave: (plan: PlanProposal) => void
}

const sameList = (left: string[], right: string[]) => left.length === right.length && left.every((item, index) => item === right[index])

function previewImpacts(original: PlanProposal, draft: PlanProposal): string[] {
  const impacts: string[] = []
  const originalTasks = new Map(original.tasks.map((task) => [task.key, task]))
  for (const task of draft.tasks) {
    const previous = originalTasks.get(task.key)
    if (!previous) impacts.push(`Nova tarefa: ${task.title}.`)
    else {
      if (previous.developerKey !== task.developerKey) impacts.push(`Responsável alterado em “${task.title}”.`)
      if (previous.reviewerKey !== task.reviewerKey) impacts.push(`Revisor alterado em “${task.title}”.`)
      if (!sameList(previous.dependencyKeys, task.dependencyKeys)) impacts.push(`Dependências alteradas em “${task.title}”.`)
      if (previous.title !== task.title || previous.objective !== task.objective) impacts.push(`Escopo alterado em “${task.title}”.`)
    }
  }
  for (const task of original.tasks) if (!draft.tasks.some((candidate) => candidate.key === task.key)) impacts.push(`A tarefa “${task.title}” será removida.`)
  if (!sameList(original.tasks.map((task) => task.key), draft.tasks.map((task) => task.key))) impacts.push('A ordem do DAG será recalculada respeitando as dependências.')
  if (original.goal !== draft.goal) impacts.push('O objetivo da missão mudou.')
  return impacts
}

export function PlanEditor({ plan, busy, onCancel, onSave }: PlanEditorProps) {
  const [draft, setDraft] = useState<PlanProposal>(plan)
  useEffect(() => setDraft(plan), [plan.id, plan.editedAt])
  const developers = useMemo(() => draft.specialists.filter((specialist) => specialist.role === 'developer'), [draft.specialists])
  const reviewers = useMemo(() => draft.specialists.filter((specialist) => specialist.role === 'reviewer'), [draft.specialists])
  const impacts = useMemo(() => previewImpacts(plan, draft), [plan, draft])

  const updateTask = (key: string, update: Partial<PlanTask>) => setDraft((current) => ({ ...current, tasks: current.tasks.map((task) => task.key === key ? { ...task, ...update } : task) }))
  const toggleDependency = (task: PlanTask, dependencyKey: string) => updateTask(task.key, { dependencyKeys: task.dependencyKeys.includes(dependencyKey) ? task.dependencyKeys.filter((key) => key !== dependencyKey) : [...task.dependencyKeys, dependencyKey] })
  const moveTask = (index: number, direction: -1 | 1) => setDraft((current) => {
    const target = index + direction
    if (target < 0 || target >= current.tasks.length) return current
    const tasks = [...current.tasks]
    const [moved] = tasks.splice(index, 1)
    tasks.splice(target, 0, moved)
    return { ...current, tasks }
  })

  return <section className="plan-editor" aria-label="Editar proposta do Mirante">
    <div className="plan-editor-heading">
      <div><span className="mirante-command-label">Revisão antes da delegação</span><h3>Editar proposta</h3><p>Você pode ajustar o plano. O Mirante avisará o impacto antes de aplicar.</p></div>
      <button type="button" className="text-action" disabled={busy} onClick={onCancel}>Fechar edição</button>
    </div>
    <div className="plan-editor-basics">
      <label>Objetivo<textarea rows={2} value={draft.goal} onChange={(event) => setDraft((current) => ({ ...current, goal: event.target.value }))} /></label>
      <label>Resumo<textarea rows={2} value={draft.summary} onChange={(event) => setDraft((current) => ({ ...current, summary: event.target.value }))} /></label>
    </div>
    {impacts.length > 0 && <div className="plan-impact-warning" role="status"><strong>Impactos que serão avisados</strong><ul>{impacts.map((impact) => <li key={impact}>{impact}</li>)}</ul></div>}
    <div className="plan-editor-tasks"><div className="plan-editor-section-title"><h4>Tarefas e responsáveis</h4><small>{draft.tasks.length} tarefas · use ↑ ↓ para ajustar a ordem proposta</small></div>
      {draft.tasks.map((task, index) => <article className="plan-editor-task" key={task.key}>
        <div className="plan-editor-task-top"><span className="plan-task-order">{String(index + 1).padStart(2, '0')}</span><div><strong>{task.key}</strong><small>{task.dependencyKeys.length ? `depende de ${task.dependencyKeys.join(', ')}` : 'pode iniciar primeiro'}</small></div><div className="plan-order-actions"><button type="button" className="secondary" aria-label={`Mover ${task.title} para cima`} disabled={busy || index === 0} onClick={() => moveTask(index, -1)}>↑</button><button type="button" className="secondary" aria-label={`Mover ${task.title} para baixo`} disabled={busy || index === draft.tasks.length - 1} onClick={() => moveTask(index, 1)}>↓</button></div></div>
        <label>Título<input value={task.title} onChange={(event) => updateTask(task.key, { title: event.target.value })} /></label>
        <label>Objetivo<textarea rows={2} value={task.objective} onChange={(event) => updateTask(task.key, { objective: event.target.value })} /></label>
        <div className="plan-editor-selects"><label>Responsável<select value={task.developerKey} onChange={(event) => updateTask(task.key, { developerKey: event.target.value })}>{developers.map((specialist) => <option key={specialist.key} value={specialist.key}>{specialist.name}</option>)}</select></label><label>Revisor<select value={task.reviewerKey} onChange={(event) => updateTask(task.key, { reviewerKey: event.target.value })}>{reviewers.map((specialist) => <option key={specialist.key} value={specialist.key}>{specialist.name}</option>)}</select></label></div>
        <fieldset className="plan-dependency-picker"><legend>Pré-requisitos</legend><div>{draft.tasks.filter((candidate) => candidate.key !== task.key).map((candidate) => <label key={candidate.key} className={task.dependencyKeys.includes(candidate.key) ? 'selected' : ''}><input type="checkbox" checked={task.dependencyKeys.includes(candidate.key)} onChange={() => toggleDependency(task, candidate.key)} /><span>{candidate.title}</span></label>)}</div></fieldset>
      </article>)}
    </div>
    <div className="plan-actions plan-editor-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancelar</button><button type="button" disabled={busy || !draft.goal.trim() || !draft.summary.trim()} onClick={() => onSave(draft)}>Salvar ajustes e revisar impactos</button></div>
  </section>
}
