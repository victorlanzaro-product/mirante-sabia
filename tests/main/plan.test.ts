import { describe, expect, it } from 'vitest'
import { parsePlanProposal, topologicalTasks } from '../../src/main/plan'

const input = { id: 'plan-a', projectId: 'project-calculator', goal: 'Criar portal', createdAt: '2026-08-23T00:00:00.000Z' }

describe('Maestro plan contract', () => {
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

  it('rejects cycles and unstable reviewer routing', () => {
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
    expect(() => parsePlanProposal(JSON.stringify({ ...base, tasks: [
      { key: 'a', title: 'A', objective: 'A', acceptanceCriteria: ['A'], developerKey: 'dev', reviewerKey: 'review_a', dependencyKeys: [] },
      { key: 'b', title: 'B', objective: 'B', acceptanceCriteria: ['B'], developerKey: 'dev', reviewerKey: 'review_b', dependencyKeys: [] }
    ] }), input)).toThrow('mais de uma rota')
  })
})
