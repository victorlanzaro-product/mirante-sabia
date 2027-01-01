import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Onboarding, type OnboardingProps } from '../../src/renderer/src/cerrado/Onboarding'
import { AgentCreateForm } from '../../src/renderer/src/cerrado/AgentCreateForm'
import { PrepareProjectCard } from '../../src/renderer/src/cerrado/PrepareProjectCard'
import { PlanEditor } from '../../src/renderer/src/PlanEditor'
import { buildWelcome } from '../../src/renderer/src/welcome-model'
import { initialPrepareDraft, needsPreparation, readyToolsForPrepare, toolAvailability } from '../../src/renderer/src/prepare-project-model'
import { buildTaskStartPreview } from '../../src/renderer/src/task-preview-model'
import { onboardingStep } from '../../src/renderer/src/onboarding-model'
import { hasReadyImplementableTool } from '../../src/shared/tool-detection'
import type { ToolDetection } from '../../src/shared/tool-detection'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'
import { renderSettings, settingsSession } from './support/settings-session'
import { OperatorSessionProvider } from '../../src/renderer/src/operator-session'
import { SettingsPage } from '../../src/renderer/src/SettingsPage'
import type { PlanProposal } from '../../src/shared/domain'

const nothing = () => undefined
const missing = (provider: ToolDetection['provider']): ToolDetection =>
  ({ provider, state: 'missing', checkedAt: '2026-12-30T10:00:00.000Z', nextAction: 'Instale a ferramenta fictícia.' })
const noCli: ToolDetection[] = [missing('claude-code'), missing('codex-cli'), missing('cursor-agent')]

const onboardingProps = (): OnboardingProps => ({
  kind: 'first', step: 'tool', onContinue: nothing, onSkip: nothing,
  tools: { model: buildWelcome({ detections: noCli, checking: false, hasProject: false, desktop: true }), checking: false, onRecheck: nothing },
  project: { ready: false, busy: false, onChoose: nothing },
  prepare: { draft: { model: '', verificationCommand: 'npm test', autonomy: 'approval' }, readyTools: [], hasTestSuggestion: true, busy: false, onChange: nothing, onSubmit: nothing, done: false, reviewPreference: 'as-needed', onReviewPreference: nothing },
  request: { text: '', busy: false, onChange: nothing, onSend: nothing }
})

const plan: PlanProposal = {
  id: 'plan-ficticio', projectId: 'p-ficticio', goal: 'Objetivo fictício', summary: 'Resumo fictício', status: 'proposed',
  specialists: [{ key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar com teste.' }],
  tasks: [{ key: 't1', title: 'Tarefa fictícia', objective: 'Fazer algo pequeno', acceptanceCriteria: ['Tem teste'], dependencyKeys: [], assigneeKey: 'dev', developerKey: 'dev' }],
  createdAt: '2026-12-30T10:00:00.000Z'
}

describe('usuário só com chave de API, da apresentação ao projeto executável', () => {
  it('sem CLI, a chave salva libera a etapa Ferramenta e o preparo escolhe OpenAI compatível', () => {
    expect(hasReadyImplementableTool(noCli, false)).toBe(false)
    expect(hasReadyImplementableTool(noCli, true)).toBe(true)
    expect(onboardingStep({ toolReady: hasReadyImplementableTool(noCli, true), hasProject: false, prepared: false, confirmed: [] })).toBe('tool')
    expect(onboardingStep({ toolReady: true, hasProject: false, prepared: false, confirmed: ['tool'] })).toBe('project')
    expect(toolAvailability({ detections: noCli, toolsFailed: false, apiKeyConfigured: true })).toBe('ready')
    expect(readyToolsForPrepare(noCli, true)).toEqual(['openai-compatible'])
    expect(initialPrepareDraft({ detections: noCli, autonomy: 'approval', apiKeyConfigured: true }).provider).toBe('openai-compatible')
    expect(needsPreparation({
      hasFolder: true, hasDeveloper: true, hasReviewer: true,
      miranteProvider: 'openai-compatible', profiles: { 'openai-compatible': 'openai-api-key' }
    })).toBe(false)
  })

  it('o cartão de preparo oferece OpenAI compatível quando só a chave está pronta', () => {
    const html = renderToStaticMarkup(createElement(PrepareProjectCard, {
      draft: { provider: 'openai-compatible', model: '', verificationCommand: 'npm test', autonomy: 'approval' },
      readyTools: ['openai-compatible'], hasTestSuggestion: true, busy: false, onChange: nothing, onSubmit: nothing
    }))
    expect(html).toContain('value="openai-compatible"')
    expect(html).toContain('OpenAI compatível')
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Começar/)
  })

  it('Configurações mantém a ferramenta OpenAI compatível do agente, sem cair para Codex', () => {
    const html = renderSettings(settingsSession({}, {
      agents: [
        { id: 'maestro', projectId: 'proj-ficticio', name: 'Mirante', role: 'maestro', runtime: 'openai-compatible', status: 'idle' },
        { id: 'dev', projectId: 'proj-ficticio', name: 'Dev', role: 'developer', runtime: 'openai-compatible', status: 'idle' }
      ],
      runtimeProviders: [
        { provider: 'codex-cli', available: false, error: 'não encontrado' },
        { provider: 'claude-code', available: false, error: 'não encontrado' },
        { provider: 'openai-compatible', available: true, version: 'gpt-4o-mini' }
      ]
    }), 'squad')
    expect(html).toContain('value="openai-compatible"')
    expect(html).toMatch(/<select[^>]*id="agent-provider-dev"[^>]*>[\s\S]*?<option[^>]*value="openai-compatible"[^>]*selected=""/)
    expect(html).not.toMatch(/id="agent-provider-dev"[\s\S]*?<option[^>]*value="codex-cli"[^>]*selected=""/)
    expect(html).toContain('OpenAI compatível')
  })

  it('o editor de plano aceita OpenAI compatível quando a chave está salva', () => {
    const html = renderToStaticMarkup(createElement(PlanEditor, {
      plan, busy: false, detections: noCli, apiKeyConfigured: true, onCancel: nothing, onSave: nothing
    }))
    expect(html).toContain('value="openai-compatible"')
    expect(html).not.toContain('Nenhuma ferramenta pronta para editar.')
    expect(html).toContain('Salvar ajustes e revisar impactos')
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Salvar ajustes e revisar impactos/)
  })

  it('criar agente e a prévia da tarefa tratam a chave como ferramenta pronta', () => {
    const create = renderToStaticMarkup(createElement(AgentCreateForm, {
      usedAnimals: [], detections: noCli, apiKeyConfigured: true, busy: false, initialSuggestionId: 'desenvolvedor', onSubmit: nothing, onCancel: nothing
    }))
    expect(create).toContain('<option value="openai-compatible" selected="">OpenAI compatível</option>')
    expect(create).not.toMatch(/<button[^>]*disabled=""[^>]*>Criar agente/)

    const preview = buildTaskStartPreview({
      agents: [
        { id: 'maestro', projectId: 'p', name: 'Mirante', role: 'maestro', runtime: 'openai-compatible', status: 'idle' },
        { id: 'dev', projectId: 'p', name: 'Dev', role: 'developer', runtime: 'openai-compatible', status: 'idle' },
        { id: 'rev', projectId: 'p', name: 'Revisor', role: 'reviewer', runtime: 'openai-compatible', status: 'idle' }
      ],
      detections: noCli,
      apiKeyConfigured: true
    })
    expect(preview.hasUnreadyRole).toBe(false)
    expect(preview.roles.every((role) => role.toolReady)).toBe(true)
  })
})

describe('Configurações: salvar agente de API Key', () => {
  let doc: MiniDocument
  let container: MiniElement
  let root: Root
  const onSaveAgent = vi.fn()

  beforeEach(async () => {
    doc = new MiniDocument()
    const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
    doc.defaultView = view
    vi.stubGlobal('window', view)
    vi.stubGlobal('document', doc)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { createRoot } = await import('react-dom/client')
    container = doc.createElement('div')
    doc.body.appendChild(container)
    root = createRoot(container as unknown as Element)
    onSaveAgent.mockClear()
  })
  afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals() })

  it('salvar o agente de API Key não troca a ferramenta para Codex', async () => {
    const session = settingsSession({}, {
      agents: [
        { id: 'dev', projectId: 'proj-ficticio', name: 'Dev', role: 'developer', runtime: 'openai-compatible', model: 'gpt-4o-mini', status: 'idle', mission: 'Implementar.' }
      ],
      runtimeProviders: [{ provider: 'openai-compatible', available: true, version: 'gpt-4o-mini' }],
      onSaveAgent
    })
    act(() => root.render(createElement(OperatorSessionProvider, { value: session }, createElement(SettingsPage, { initialSection: 'squad' }))))
    const byId = (id: string) => container.querySelectorAll('select').concat(container.querySelectorAll('input')).find((item) => item.getAttribute('id') === id)
    const select = byId('agent-provider-dev')
    expect(select).toBeDefined()
    expect(select!.querySelectorAll('option').some((item) => item.getAttribute('value') === 'openai-compatible')).toBe(true)
    const mission = container.querySelector('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(mission), 'value')!.set!.call(mission, 'Implementar com teste.')
      mission.dispatchEvent(new MiniEvent('input'))
    })
    const save = container.querySelectorAll('button').find((item) => item.textContent === 'Salvar agente')
    expect(save).toBeDefined()
    expect(save!.disabled).toBe(false)
    await act(async () => { save!.dispatchEvent(new MiniEvent('click', { button: 0 })) })
    expect(onSaveAgent).toHaveBeenCalled()
    const payload = onSaveAgent.mock.calls[0][0] as { agentId: string; provider?: string }
    expect(payload.agentId).toBe('dev')
    expect(payload.provider ?? 'openai-compatible').toBe('openai-compatible')
    expect(payload).not.toEqual(expect.objectContaining({ provider: 'codex-cli' }))
  })
})

describe('apresentação: link da chave de API', () => {
  let doc: MiniDocument
  let container: MiniElement
  let root: Root

  beforeEach(async () => {
    doc = new MiniDocument()
    const view = {
      document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {},
      mirante: { commands: { getApiKeyStatus: async () => ({ configured: false, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' }) } }
    }
    doc.defaultView = view
    vi.stubGlobal('window', view)
    vi.stubGlobal('document', doc)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { createRoot } = await import('react-dom/client')
    container = doc.createElement('div')
    doc.body.appendChild(container)
    root = createRoot(container as unknown as Element)
  })
  afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals() })

  it('o link revela os campos da ApiKeySettingsCard', async () => {
    act(() => root.render(createElement(Onboarding, onboardingProps())))
    expect(container.textContent).toContain('Não quer usar o terminal? Conectar com uma chave de API')
    expect(container.textContent).not.toContain('Achei uma chave de API neste computador.')
    expect(container.textContent).not.toContain('Salvar API Key')
    const link = container.querySelectorAll('button').find((item) => item.textContent.includes('Conectar com uma chave de API'))
    expect(link).toBeDefined()
    await act(async () => { link!.dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve() })
    expect(container.textContent).toContain('Salvar API Key')
    expect(container.textContent).toContain('Endereço da API (Base URL)')
    expect(container.textContent).toContain('Modelo padrão')
    expect(container.querySelectorAll('input').length).toBeGreaterThanOrEqual(3)
  })

  it('salvar a chave no onboarding atualiza a prontidão por um único caminho', async () => {
    const onApiKeyChanged = vi.fn()
    const onRecheck = vi.fn()
    const view = window as unknown as { mirante: { commands: Record<string, unknown> } }
    view.mirante.commands.configureApiKey = async () => ({ configured: true, maskedKey: 'sk-…teste', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', tested: false })
    const props = onboardingProps()
    props.tools = { ...props.tools, onRecheck, onApiKeyChanged }
    act(() => root.render(createElement(Onboarding, props)))
    const link = container.querySelectorAll('button').find((item) => item.textContent.includes('Conectar com uma chave de API'))
    await act(async () => { link!.dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve() })
    const keyInput = container.querySelectorAll('input').find((item) => (item.getAttribute('placeholder') ?? '').startsWith('sk-'))
    expect(keyInput).toBeDefined()
    act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(keyInput), 'value')!.set!.call(keyInput, 'sk-ficticia-chave-somente-teste')
      keyInput!.dispatchEvent(new MiniEvent('input'))
    })
    const save = container.querySelectorAll('button').find((item) => item.textContent === 'Salvar API Key')
    expect(save).toBeDefined()
    await act(async () => { save!.dispatchEvent(new MiniEvent('click', { button: 0 })); await Promise.resolve() })
    expect(onApiKeyChanged).toHaveBeenCalledTimes(1)
    expect(onRecheck).not.toHaveBeenCalled()
  })
})
