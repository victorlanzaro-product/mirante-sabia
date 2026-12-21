import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PlanProposal } from '../../src/shared/domain'
import { PlanProposalPanel, selectPendingPlan } from '../../src/renderer/src/PlanProposalPanel'
import { PlanEditor } from '../../src/renderer/src/PlanEditor'
import { reviewPreferenceUpdate } from '../../src/renderer/src/review-preference-model'
import { ReviewPreferenceChoice } from '../../src/renderer/src/cerrado/Workspace'
import { createT9ProposalDemoEvents } from '../../src/renderer/src/demo-ipe'
import { isDemoSearch } from '../../src/renderer/src/events'

const makePlan = (id: string, summary: string, status: PlanProposal['status'] = 'proposed'): PlanProposal => ({
  id,
  projectId: 'p-1',
  goal: `Objetivo ${id}`,
  summary,
  status,
  createdAt: `2026-01-0${id.endsWith('1') ? '1' : '2'}T10:00:00.000Z`,
  specialists: [{ key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar.' }],
  tasks: [{ key: 't1', title: 'Tarefa 1', objective: 'Entregar', acceptanceCriteria: ['OK'], assigneeKey: 'dev', developerKey: 'dev', reviewerKey: 'rev', dependencyKeys: [] }]
})

describe('decisão de plano com alvo e motivo explícitos', () => {
  it('com dois planos pendentes, seleciona o plano do pedido clicado (targetId) e mantém o último proposto quando aberto sem pedido', () => {
    const plan1 = makePlan('plan-1', 'Primeiro plano')
    const plan2 = makePlan('plan-2', 'Segundo plano')
    expect(selectPendingPlan([plan1, plan2], 'plan-1')?.id).toBe('plan-1')
    expect(selectPendingPlan([plan1, plan2], 'plan-2')?.id).toBe('plan-2')
    expect(selectPendingPlan([plan1, plan2], null)?.id).toBe('plan-2')
    expect(selectPendingPlan([plan1, plan2])?.id).toBe('plan-2')
    expect(selectPendingPlan([makePlan('plan-1', 'Primeiro', 'rejected'), plan2], 'plan-1')?.id).toBe('plan-2')
  })

  it('painel do plano pede motivo digitado pelo usuário para rejeitar e App.tsx não envia texto fixo', () => {
    const html = renderToStaticMarkup(createElement(PlanProposalPanel, {
      plan: makePlan('plan-1', 'Plano de teste'),
      busy: false,
      onEdit: () => {},
      onDecide: () => {}
    }))
    expect(html).toContain('Plano de teste')
    expect(html).toContain('<textarea')
    expect(html).toContain('Rejeitar plano')
    expect(html).toContain('Montar time e começar')
    const appSource = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(appSource).not.toContain('O plano precisa ser reformulado.')
    expect(appSource).toContain('selectPendingPlan')
    expect(appSource).toContain('request.targetId')
  })

  it('oferece as duas escolhas, persiste cada valor no projeto e mantém o limite da conversa visível', () => {
    const html = renderToStaticMarkup(createElement(ReviewPreferenceChoice, { onChoose: () => {} }))
    expect(html).toContain('Como você quer revisar as entregas?')
    expect(html).toContain('Sempre incluir revisor')
    expect(html).toContain('Quando fizer sentido')
    expect(reviewPreferenceUpdate({ id: 'p-1', name: 'Cerrado', goal: 'Organizar a pesquisa' }, 'always')).toEqual({ name: 'Cerrado', goal: 'Organizar a pesquisa', projectId: 'p-1', reviewPreference: 'always' })
    expect(reviewPreferenceUpdate({ id: 'p-1', name: 'Cerrado', goal: 'Organizar a pesquisa' }, 'as-needed')).toEqual({ name: 'Cerrado', goal: 'Organizar a pesquisa', projectId: 'p-1', reviewPreference: 'as-needed' })
    const appSource = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(appSource).toContain('commands.configureProject(reviewPreferenceUpdate(project, reviewPreference))')
    expect(appSource).toContain('reviewPreferenceRequired={Boolean(project)}')
  })

  it('deixa escolher qualquer especialista para cada tarefa e permite não usar revisor', () => {
    const plan = makePlan('plan-1', 'Time livre')
    plan.specialists = [
      { key: 'pesquisa', name: 'Pesquisa', role: 'specialist', mission: 'Entender o cenário.' },
      { key: 'texto', name: 'Texto', role: 'specialist', mission: 'Redigir a entrega.' }
    ]
    plan.tasks = [{ ...plan.tasks[0], assigneeKey: 'pesquisa', developerKey: 'pesquisa', reviewerKey: undefined }]
    const html = renderToStaticMarkup(createElement(PlanEditor, { plan, busy: false, reviewPreference: 'as-needed', onCancel: () => {}, onSave: () => {} }))
    expect(html).toContain('Seu time (2/3)')
    expect(html).toContain('Responsável')
    expect(html).toContain('Sem revisor · eu aprovo')
    expect(html).toContain('Pesquisa')
    expect(html).toContain('Texto')
    expect(html).toContain('Provedor')
    expect(html).toContain('Modelo (opcional)')
  })

  it('não oferece Cursor para editar um plano e pede Claude/Codex se só Cursor estiver pronto', () => {
    const plan = makePlan('plan-1', 'Plano só com Cursor')
    plan.specialists[0].provider = 'cursor-agent'
    const html = renderToStaticMarkup(createElement(PlanEditor, {
      plan, busy: false, reviewPreference: 'as-needed',
      detections: [{ provider: 'cursor-agent', state: 'ready', checkedAt: '2026-12-21T10:00:00.000Z', nextAction: 'Pronto.' }],
      onCancel: () => {}, onSave: () => {}, onOpenTools: () => {}
    }))
    expect(html).toContain('O Cursor só conversa e lê por enquanto.')
    expect(html).toContain('conecte Claude ou Codex em Ferramentas locais')
    expect(html).toContain('Abrir ferramentas locais')
    expect(html).toContain('Cursor — só conversa e leitura')
    expect(html).toContain('<button type="button" disabled="">Salvar ajustes e revisar impactos</button>')
    expect(html).toContain('O Cursor não pode editar. Escolha Claude ou Codex antes de salvar.')
    expect(html).not.toContain('<option value="cursor-agent">')
  })

  it('impede aplicar uma proposta sem revisão quando o projeto exige revisor', () => {
    const plan = makePlan('plan-1', 'Revisão obrigatória')
    plan.tasks[0].reviewerKey = undefined
    const html = renderToStaticMarkup(createElement(PlanProposalPanel, { plan, busy: false, reviewPreference: 'always', onEdit: () => {}, onDecide: () => {} }))
    expect(html).toContain('Este projeto exige revisor em cada tarefa')
    expect(html).toContain('disabled=""')
  })

  it('a proposta mostra provedor e tarefa sem revisor antes da confirmação', () => {
    const events = createT9ProposalDemoEvents()
    const plan = events.find((event) => event.type === 'plan.proposed')?.payload.plan as PlanProposal | undefined
    expect(isDemoSearch('?demo=t9-proposta')).toBe(true)
    expect(plan?.specialists).toHaveLength(2)
    expect(plan?.specialists[0].provider).toBe('claude-code')
    expect(plan?.tasks[1].reviewerKey).toBeUndefined()
    expect(plan && renderToStaticMarkup(createElement(PlanProposalPanel, { plan, busy: false, reviewPreference: 'as-needed', onEdit: () => {}, onDecide: () => {} }))).toContain('Claude Code')
    expect(plan && renderToStaticMarkup(createElement(PlanProposalPanel, { plan, busy: false, reviewPreference: 'as-needed', onEdit: () => {}, onDecide: () => {} }))).toContain('Sem revisor · você aprova a entrega')
  })
})
