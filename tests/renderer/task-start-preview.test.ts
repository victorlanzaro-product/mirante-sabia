import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { agentsWithActiveRun, applyRolePresetInputs, buildRolePresetPreview, buildTaskStartPreview, swapNeedsConfirmation } from '../../src/renderer/src/task-preview-model'
import { RolePresetActions, TaskStartPreview } from '../../src/renderer/src/TaskStartPreview'
import type { Agent, Execution } from '../../src/shared/domain'
import type { ToolDetection } from '../../src/shared/tool-detection'

const mkAgent = (id: string, name: string, role: Agent['role'], runtime: Agent['runtime'], model?: string): Agent => ({
  id, projectId: 'p1', name, role, runtime, status: 'idle', ...(model ? { model } : {})
})

const agents: Agent[] = [
  mkAgent('maestro', 'Mirante', 'maestro', 'codex-cli'),
  mkAgent('dev-1', 'Dev Principal', 'developer', 'claude-code', 'claude-sonnet-4-5'),
  mkAgent('rev-1', 'Reviewer', 'reviewer', 'codex-cli')
]

const codexSignedOutClaudeReady: ToolDetection[] = [
  { provider: 'codex-cli', state: 'signed_out', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Entre pelo Codex.' },
  { provider: 'claude-code', state: 'ready', version: '2.0.0', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Pronto.' }
]

const bothReady: ToolDetection[] = [
  { provider: 'codex-cli', state: 'ready', version: '1.0.0', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Pronto.' },
  { provider: 'claude-code', state: 'ready', version: '2.0.0', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Pronto.' }
]

describe('task-preview-model (Itens 4, 5 e 6)', () => {
  it('monta prévia curta com Mirante, Dev, Reviewer, ferramenta, modelo, permissões e oferece troca quando ferramenta não está pronta', () => {
    const preview = buildTaskStartPreview({
      agents,
      taskAssigneeId: 'dev-1',
      detections: codexSignedOutClaudeReady,
      verificationCommand: undefined
    })

    expect(preview.roles).toHaveLength(3)
    expect(preview.roles.map((r) => r.roleLabel)).toEqual(['Mirante', 'Dev', 'Reviewer'])
    expect(preview.roles[0]).toMatchObject({ provider: 'codex-cli', modelLabel: 'Padrão da ferramenta', toolReady: false })
    expect(preview.roles[0].swapTo).toEqual({ provider: 'claude-code', label: 'Trocar para Claude Code' })
    expect(preview.roles[0].permissions).toContain('não edita')

    expect(preview.roles[1]).toMatchObject({ provider: 'claude-code', modelLabel: 'claude-sonnet-4-5', toolReady: true })
    expect(preview.roles[1].permissions).toContain('edita arquivos na pasta de trabalho')

    expect(preview.roles[2]).toMatchObject({ provider: 'codex-cli', toolReady: false })
    expect(preview.roles[2].permissions).toContain('Somente leitura')

    expect(preview.hasUnreadyRole).toBe(true)
    expect(preview.verificationStatus).toMatchObject({ allowed: false, claudeDevAffected: true })
    expect(preview.verificationStatus.message).toContain('Dev no Claude não consegue rodar os testes')
    expect(preview.verificationStatus.message).toContain('Reviewer tende a devolver')
  })

  it('mostra o comando de verificação liberado quando configurado', () => {
    const preview = buildTaskStartPreview({
      agents,
      taskAssigneeId: 'dev-1',
      detections: bothReady,
      verificationCommand: 'npm test'
    })
    expect(preview.verificationStatus).toMatchObject({ allowed: true, command: 'npm test' })
    expect(preview.verificationStatus.message).toContain('npm test')
  })

  it('marca Cursor como somente leitura quando ele está atribuído ao Dev', () => {
    const cursorAgents = agents.map((agent) => agent.id === 'dev-1' ? { ...agent, runtime: 'cursor-agent' as const } : agent)
    const preview = buildTaskStartPreview({ agents: cursorAgents, taskAssigneeId: 'dev-1', detections: [{ provider: 'cursor-agent', state: 'ready', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Pronto.' }] })
    expect(preview.roles.find((role) => role.role === 'developer')?.permissions).toBe('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
  })

  it('calcula prévia dos presets de Claude Code e Codex CLI sem alterar escolhas até confirmar', () => {
    const claudePreset = buildRolePresetPreview({ agents, targetProvider: 'claude-code', detections: codexSignedOutClaudeReady })
    expect(claudePreset.actionLabel).toBe('Usar Claude Code nos três papéis')
    expect(claudePreset.targetReady).toBe(true)
    expect(claudePreset.changedCount).toBe(2)
    expect(applyRolePresetInputs(claudePreset)).toEqual([
      { agentId: 'maestro', provider: 'claude-code', model: undefined },
      { agentId: 'rev-1', provider: 'claude-code', model: undefined }
    ])

    const codexPreset = buildRolePresetPreview({ agents, targetProvider: 'codex-cli', detections: bothReady })
    expect(codexPreset.actionLabel).toBe('Usar Codex CLI nos três papéis')
    expect(codexPreset.changedCount).toBe(1)
    expect(applyRolePresetInputs(codexPreset)).toEqual([
      { agentId: 'dev-1', provider: 'codex-cli', model: undefined }
    ])
  })
})

describe('TaskStartPreview e RolePresetActions (markup)', () => {
  const noop = () => {}

  it('renderiza os três papéis, permissões, aviso de ferramenta não pronta e aviso de comando de verificação', () => {
    const html = renderToStaticMarkup(createElement(TaskStartPreview, {
      agents,
      taskAssigneeId: 'dev-1',
      detections: codexSignedOutClaudeReady,
      verificationCommand: undefined,
      busy: false,
      onSwapAgentProvider: noop,
      onApplyPreset: noop,
      onOpenSettings: noop
    }))
    expect(html).toContain('Mirante')
    expect(html).toContain('Dev')
    expect(html).toContain('Reviewer')
    expect(html).toContain('claude-sonnet-4-5')
    expect(html).toContain('Padrão da ferramenta')
    expect(html).toContain('Trocar para Claude Code')
    expect(html).toContain('Dev no Claude não consegue rodar os testes')
    expect(html).toContain('Usar Claude Code nos três papéis')
    expect(html).toContain('Usar Codex CLI nos três papéis')
  })

  it('renderiza prévia de confirmação do preset antes de alterar escolhas existentes', () => {
    const html = renderToStaticMarkup(createElement(RolePresetActions, {
      agents,
      detections: codexSignedOutClaudeReady,
      busy: false,
      initialPendingTarget: 'claude-code',
      onApplyPreset: noop
    }))
    expect(html).toContain('Confirmar troca')
    expect(html).toContain('Cancelar')
    expect(html).toContain('Sem mudar escolhas existentes sem confirmação')
  })

  describe('troca de ferramenta que apaga o modelo explícito', () => {
    const codexDevWithModel: Agent[] = [
      mkAgent('maestro', 'Mirante', 'maestro', 'claude-code'),
      mkAgent('dev-1', 'Dev Principal', 'developer', 'codex-cli', 'gpt-ficticio-1'),
      mkAgent('rev-1', 'Reviewer', 'reviewer', 'claude-code')
    ]
    const claudeOnly: ToolDetection[] = [
      { provider: 'codex-cli', state: 'signed_out', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Entre pelo Codex.' },
      { provider: 'claude-code', state: 'ready', version: '2.0.0', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Pronto.' }
    ]
    const props = { agents: codexDevWithModel, taskAssigneeId: 'dev-1', detections: claudeOnly, verificationCommand: 'npm test', busy: false, onSwapAgentProvider: noop, onApplyPreset: noop, onOpenSettings: noop }

    it('só pede confirmação quando há modelo definido', () => {
      const preview = buildTaskStartPreview({ agents: codexDevWithModel, taskAssigneeId: 'dev-1', detections: claudeOnly })
      const dev = preview.roles.find((role) => role.role === 'developer')!
      const reviewer = preview.roles.find((role) => role.role === 'reviewer')!
      expect(swapNeedsConfirmation(dev)).toBe(true)
      expect(dev.explicitModel).toBe('gpt-ficticio-1')
      expect(dev.swapTo).toBeDefined()
      const maestro = buildTaskStartPreview({ agents: [mkAgent('m', 'Mirante', 'maestro', 'codex-cli')], detections: claudeOnly }).roles[0]
      expect(swapNeedsConfirmation(maestro)).toBe(false)
      expect(swapNeedsConfirmation(reviewer)).toBe(false)
    })

    it('mostra antes que o modelo volta ao padrão e oferece confirmar ou cancelar', () => {
      const html = renderToStaticMarkup(createElement(TaskStartPreview, { ...props, initialPendingSwapAgentId: 'dev-1' }))
      expect(html).toContain('gpt-ficticio-1')
      expect(html).toContain('voltará ao modelo padrão')
      expect(html).toContain('Confirmar troca')
      expect(html).toContain('Cancelar')
    })

    it('sem confirmação pendente não mostra o aviso', () => {
      const html = renderToStaticMarkup(createElement(TaskStartPreview, props))
      expect(html).not.toContain('voltará ao modelo padrão')
    })
  })

  describe('preset com execução ativa', () => {
    const run = (agentId: string, status: Execution['status']): Execution => ({ id: `r-${agentId}`, projectId: 'p1', taskId: 't1', kind: 'implementation', agentId, provider: 'claude-code', status, attempt: 1 })
    it('lista todos os agentes com execução ativa entre os que seriam trocados', () => {
      const blocked = agentsWithActiveRun(['maestro', 'dev-1', 'rev-1'], agents, [run('dev-1', 'running'), run('rev-1', 'queued'), run('maestro', 'succeeded')])
      expect(blocked).toEqual(['Dev Principal', 'Reviewer'])
    })
    it('lista vazia quando ninguém está ativo', () => {
      expect(agentsWithActiveRun(['dev-1'], agents, [run('dev-1', 'failed')])).toEqual([])
    })
  })

  describe('aviso de verificação só vale para Dev no Claude', () => {
    it('Dev no Codex sem comando não recebe o aviso do Claude', () => {
      const codexDev = [mkAgent('dev-1', 'Dev', 'developer', 'codex-cli')]
      const preview = buildTaskStartPreview({ agents: codexDev, taskAssigneeId: 'dev-1', detections: bothReady })
      expect(preview.verificationStatus.claudeDevAffected).toBe(false)
      expect(preview.verificationStatus.message).not.toContain('Claude')
      expect(preview.verificationStatus.message).toContain('Sem comando de verificação')
    })
    it('Dev no Claude sem comando continua com o aviso', () => {
      const preview = buildTaskStartPreview({ agents, taskAssigneeId: 'dev-1', detections: bothReady })
      expect(preview.verificationStatus.message).toContain('Dev no Claude não consegue rodar os testes')
    })
  })
})
