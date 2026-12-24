import { describe, expect, it } from 'vitest'
import type { Agent, PlanProposal, Project } from '../../src/shared/domain'
import { keepPlanOnReadyProviders, planningRules } from '../../src/main/plan-context'

// Projeto, agentes e plano fictícios.
const project: Project = { id: 'p', name: 'Projeto fictício', goal: 'Testar', status: 'active', createdAt: '2026-12-24T00:00:00.000Z' }
const agent = (id: string, role: Agent['role'], runtime: Agent['runtime'], name = id): Agent => ({ id, projectId: 'p', name, role, runtime, status: 'idle', mission: `Missão de ${name}` })
const squad = [agent('maestro', 'maestro', 'claude-code'), agent('a1', 'developer', 'claude-code', 'Desenvolvedor'), agent('a2', 'reviewer', 'claude-code', 'Revisor de código'), agent('human', 'human', 'human', 'Você')]
const rules = (over: Partial<Parameters<typeof planningRules>[0]> = {}) => planningRules({ project, agents: squad, readyProviders: ['claude-code'], ...over }).join('\n')

describe('Contexto do pedido de plano', () => {
  it('só cita as ferramentas preparadas no projeto', () => {
    expect(rules()).toContain('claude-code')
    expect(rules()).not.toMatch(/codex-cli|cursor-agent/)
    expect(rules({ readyProviders: ['codex-cli', 'cursor-agent'] })).toContain('Cursor só conversa e lê: nunca o atribua como responsável por tarefa de edição')
  })

  it('apresenta o time que já existe, sem o Mirante e sem a pessoa', () => {
    expect(rules()).toContain('Desenvolvedor')
    expect(rules()).toContain('"role":"developer"')
    expect(rules()).toContain('"role":"reviewer"')
    expect(rules()).not.toContain('Missão de maestro')
    expect(rules()).not.toContain('"Você"')
    expect(rules({ agents: [squad[0], squad[3]] })).toContain('ainda não tem time')
  })

  it('informa a preferência de revisão salva', () => {
    expect(rules({ project: { ...project, reviewPreference: 'always' } })).toContain('toda tarefa precisa de reviewerKey')
    expect(rules({ project: { ...project, reviewPreference: 'as-needed' } })).toContain('só quando ajudar')
  })
})

describe('Ferramentas do plano recebido', () => {
  const plan = (specialists: PlanProposal['specialists']): PlanProposal => ({ id: 'plano', projectId: 'p', goal: 'g', summary: 's', specialists, tasks: [], status: 'proposed', createdAt: project.createdAt })
  const base = { key: 'dev', name: 'Dev', role: 'specialist' as const, mission: 'm' }

  it('troca ferramenta não preparada pela do Mirante, com o modelo dela', () => {
    const result = keepPlanOnReadyProviders(plan([{ ...base, provider: 'codex-cli', model: 'modelo-do-codex' }]), { readyProviders: ['claude-code'], maestro: { provider: 'claude-code', model: 'claude-haiku-5-5' } })
    expect(result.specialists[0]).toEqual({ ...base, provider: 'claude-code', model: 'claude-haiku-5-5' })
  })

  it('mantém ferramenta preparada e especialista sem ferramenta', () => {
    const original = plan([{ ...base, provider: 'codex-cli', model: 'x' }, { ...base, key: 'b' }])
    expect(keepPlanOnReadyProviders(original, { readyProviders: ['claude-code', 'codex-cli'], maestro: { provider: 'claude-code' } })).toEqual(original)
  })

  it('não troca por uma ferramenta que não edita quando há outra preparada', () => {
    const result = keepPlanOnReadyProviders(plan([{ ...base, provider: 'codex-cli' }]), { readyProviders: ['cursor-agent', 'claude-code'], maestro: { provider: 'cursor-agent', model: 'modelo-do-cursor' } })
    expect(result.specialists[0]).toEqual({ ...base, provider: 'claude-code' })
  })
})
