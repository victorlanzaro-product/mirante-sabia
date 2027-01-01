import { describe, expect, it } from 'vitest'
import { modelLabel, onboardingKind, onboardingStep, onboardingSteps, readSkipped, readStarted, writeSkipped, writeStarted } from '../../src/renderer/src/onboarding-model'

const step = { toolReady: true, hasProject: true, prepared: true, confirmed: [] as const }
const kind = { stage: 'open' as const, hasProject: false, prepared: false, asked: false, skipped: false, started: false, review: false }

describe('etapa do onboarding', () => {
  it('segue o estado real, na ordem', () => {
    expect(onboardingStep({ ...step, toolReady: false, hasProject: false, prepared: false })).toBe('tool')
    expect(onboardingStep({ ...step, hasProject: false, prepared: false })).toBe('tool')
    expect(onboardingStep({ ...step, hasProject: false, prepared: false, confirmed: ['tool'] })).toBe('project')
    expect(onboardingStep({ ...step, prepared: false })).toBe('team')
    expect(onboardingStep(step)).toBe('request')
  })

  it('ferramenta que caiu no meio volta à primeira etapa', () => {
    expect(onboardingStep({ ...step, toolReady: false, prepared: false, confirmed: ['tool'] })).toBe('tool')
  })

  it('rever passa por todas as etapas, mesmo com tudo pronto', () => {
    expect(onboardingStep({ ...step, review: true })).toBe('tool')
    expect(onboardingStep({ ...step, review: true, confirmed: ['tool'] })).toBe('project')
    expect(onboardingStep({ ...step, review: true, confirmed: ['tool', 'project'] })).toBe('team')
    expect(onboardingStep({ ...step, review: true, confirmed: ['tool', 'project', 'team'] })).toBe('request')
  })
})

describe('quando o onboarding aparece', () => {
  it('no primeiro uso, até o primeiro pedido', () => {
    expect(onboardingKind(kind)).toBe('first')
    expect(onboardingKind({ ...kind, hasProject: true, prepared: true })).toBe('first')
    expect(onboardingKind({ ...kind, hasProject: true, prepared: true, asked: true })).toBeNull()
    expect(onboardingKind({ ...kind, stage: null })).toBeNull()
  })

  it('quem já usa vê só Time e Primeiro pedido, e só em projeto novo', () => {
    const known = { ...kind, stage: 'none' as const }
    expect(onboardingKind(known)).toBeNull()
    expect(onboardingKind({ ...known, hasProject: true })).toBe('project')
    expect(onboardingKind({ ...known, hasProject: true, prepared: true })).toBeNull()
    expect(onboardingKind({ ...known, hasProject: true, prepared: true, started: true })).toBe('project')
    expect(onboardingSteps('project')).toEqual(['team', 'request'])
    // Sem ferramenta pronta, a etapa exibida sempre está no trilho.
    expect(onboardingSteps('project', 'tool')).toEqual(['tool', 'team', 'request'])
  })

  it('pular esconde; rever reabre', () => {
    expect(onboardingKind({ ...kind, skipped: true })).toBeNull()
    expect(onboardingKind({ ...kind, stage: 'done', skipped: true, review: true })).toBe('first')
  })

  it('lembra o que foi pulado e ignora armazenamento estragado', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
    expect(readSkipped(storage)).toEqual([])
    writeSkipped(['first'], storage)
    expect(readSkipped(storage)).toEqual(['first'])
    expect(readSkipped({ ...storage, getItem: () => '{' })).toEqual([])
  })

  it('fechar o app antes do primeiro pedido não perde a etapa, e pular é outra lista', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
    writeStarted(['projeto-ficticio'], storage)
    const started = readStarted(storage).includes('projeto-ficticio')
    const reopened = { ...kind, stage: 'done' as const, hasProject: true, prepared: true, started }
    expect(onboardingKind(reopened)).toBe('project')
    expect(onboardingKind({ ...reopened, asked: true })).toBeNull()
    expect(readSkipped(storage)).toEqual([])
    writeStarted([], storage)
    expect(readStarted(storage)).toEqual([])
  })
})

it('diz ferramenta e modelo sem adivinhar o padrão', () => {
  expect(modelLabel('claude-code')).toBe('Claude Code · modelo padrão do Claude Code')
  expect(modelLabel('claude-code', ' claude-haiku-5-5 ')).toBe('Claude Code · claude-haiku-5-5')
  expect(modelLabel('openai-compatible', 'gpt-4o-mini')).toBe('OpenAI compatível · gpt-4o-mini')
})
