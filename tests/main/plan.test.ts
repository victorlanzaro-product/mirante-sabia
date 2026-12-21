import { describe, expect, it } from 'vitest'
import { parsePlanProposal, topologicalTasks } from '../../src/main/plan'

const input = { id: 'plan-a', projectId: 'project-calculator', goal: 'Criar portal', createdAt: '2026-08-23T00:00:00.000Z' }

describe('Mirante plan contract', () => {
  it('validates specialists, review routing and topologically ordered tasks', () => {
    const planJson = JSON.stringify({
      summary: 'Portal dividido em fundação e interface.',
      specialists: [
        { key: 'backend', name: 'Backend', role: 'developer', mission: 'Construir API.' },
        { key: 'backend_review', name: 'Backend Reviewer', role: 'reviewer', mission: 'Revisar API.' }
      ],
      tasks: [
        { key: 'ui', title: 'Integrar UI', objective: 'Consumir API', acceptanceCriteria: ['Integração funciona'], developerKey: 'backend', reviewerKey: 'backend_review', dependencyKeys: ['api'] },
        { key: 'api', title: 'Criar API', objective: 'Expor dados', acceptanceCriteria: ['Endpoint funciona'], developerKey: 'backend', reviewerKey: 'backend_review', dependencyKeys: [] }
      ]
    })
    const plan = parsePlanProposal(`Exemplo descartado: {"format":"demo"}\n\n\`\`\`json\n${planJson}\n\`\`\``, input)
    expect(topologicalTasks(plan.tasks).map((task) => task.key)).toEqual(['api', 'ui'])
    expect(plan).toMatchObject({ status: 'proposed', summary: 'Portal dividido em fundação e interface.' })
  })

  it('rejects cycles and accepts distinct reviewers per task', () => {
    const base = {
      summary: 'Inválido',
      specialists: [
        { key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar.' },
        { key: 'review_a', name: 'A', role: 'reviewer', mission: 'Revisar.' },
        { key: 'review_b', name: 'B', role: 'reviewer', mission: 'Revisar.' }
      ]
    }
    expect(() => parsePlanProposal(JSON.stringify({ ...base, tasks: [
      { key: 'a', title: 'A', objective: 'A', acceptanceCriteria: ['A'], developerKey: 'dev', reviewerKey: 'review_a', dependencyKeys: ['b'] },
      { key: 'b', title: 'B', objective: 'B', acceptanceCriteria: ['B'], developerKey: 'dev', reviewerKey: 'review_a', dependencyKeys: ['a'] }
    ] }), input)).toThrow('ciclo')
    const differentReviewers = parsePlanProposal(JSON.stringify({ ...base, tasks: [
      { key: 'a', title: 'A', objective: 'A', acceptanceCriteria: ['A'], developerKey: 'dev', reviewerKey: 'review_a', dependencyKeys: [] },
      { key: 'b', title: 'B', objective: 'B', acceptanceCriteria: ['B'], developerKey: 'dev', reviewerKey: 'review_b', dependencyKeys: [] }
    ] }), input)
    expect(differentReviewers.tasks.map((task) => task.reviewerKey)).toEqual(['review_a', 'review_b'])
  })

  it('accepts one free specialist with no reviewer', () => {
    const plan = parsePlanProposal(JSON.stringify({
      summary: 'Uma especialista entrega direto para a pessoa.',
      specialists: [{ key: 'implementadora', name: 'Arara', mission: 'Implementar com testes.' }],
      tasks: [{ key: 'entrega', title: 'Entrega', objective: 'Concluir a mudança', acceptanceCriteria: ['Entrega pronta'], assigneeKey: 'implementadora', dependencyKeys: [] }]
    }), input)
    expect(plan.specialists).toMatchObject([{ key: 'implementadora', name: 'Arara', role: 'specialist', mission: 'Implementar com testes.' }])
    expect(plan.tasks[0]).toMatchObject({ assigneeKey: 'implementadora', developerKey: 'implementadora' })
    expect(plan.tasks[0].reviewerKey).toBeUndefined()
  })

  it.each([1, 2, 3])('accepts a team of %i specialist(s)', (count) => {
    const specialists = Array.from({ length: count }, (_, index) => ({ key: `agente-${index + 1}`, name: `Especialista ${index + 1}`, mission: `Missão ${index + 1}.` }))
    const plan = parsePlanProposal(JSON.stringify({ summary: 'Time proposto.', specialists, tasks: [{ key: 'entrega', title: 'Entrega', objective: 'Entregar', acceptanceCriteria: ['Pronto'], assigneeKey: specialists[0].key, dependencyKeys: [] }] }), input)
    expect(plan.specialists).toHaveLength(count)
    expect(plan.tasks[0].assigneeKey).toBe(specialists[0].key)
  })
})
