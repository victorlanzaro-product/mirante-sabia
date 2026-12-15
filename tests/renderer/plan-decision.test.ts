import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PlanProposal } from '../../src/shared/domain'
import { PlanProposalPanel, selectPendingPlan } from '../../src/renderer/src/PlanProposalPanel'

const makePlan = (id: string, summary: string, status: PlanProposal['status'] = 'proposed'): PlanProposal => ({
  id,
  projectId: 'p-1',
  goal: `Objetivo ${id}`,
  summary,
  status,
  createdAt: `2026-01-0${id.endsWith('1') ? '1' : '2'}T10:00:00.000Z`,
  specialists: [{ key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar.' }],
  tasks: [{ key: 't1', title: 'Tarefa 1', objective: 'Entregar', acceptanceCriteria: ['OK'], developerKey: 'dev', reviewerKey: 'rev', dependencyKeys: [] }]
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
    expect(html).toContain('Aplicar squad e DAG')
    const appSource = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(appSource).not.toContain('O plano precisa ser reformulado.')
    expect(appSource).toContain('selectPendingPlan')
    expect(appSource).toContain('request.targetId')
  })
})
