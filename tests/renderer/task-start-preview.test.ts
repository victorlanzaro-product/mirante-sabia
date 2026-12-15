import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { applyRolePresetInputs, buildRolePresetPreview, buildTaskStartPreview } from '../../src/renderer/src/task-preview-model'
import { RolePresetActions, TaskStartPreview } from '../../src/renderer/src/TaskStartPreview'
import type { Agent } from '../../src/shared/domain'
import type { ToolDetection } from '../../src/shared/tool-detection'

const mkAgent = (id: string, name: string, role: Agent['role'], runtime: Agent['runtime'], model?: string): Agent => ({
  id, projectId: 'p1', name, role, runtime, status: 'idle', ...(model ? { model } : {})
})

const agents: Agent[] = [
  mkAgent('maestro', 'Maestro', 'maestro', 'codex-cli'),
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
  it('monta prévia curta com Maestro, Dev, Reviewer, ferramenta, modelo, permissões e oferece troca quando ferramenta não está pronta', () => {
    const preview = buildTaskStartPreview({
      agents,
      taskAssigneeId: 'dev-1',
      detections: codexSignedOutClaudeReady,
      verificationCommand: undefined
    })

    expect(preview.roles).toHaveLength(3)
    expect(preview.roles.map((r) => r.roleLabel)).toEqual(['Maestro', 'Dev', 'Reviewer'])
    expect(preview.roles[0]).toMatchObject({ provider: 'codex-cli', modelLabel: 'Padrão da ferramenta', toolReady: false })
    expect(preview.roles[0].swapTo).toEqual({ provider: 'claude-code', label: 'Trocar para Claude Code' })
    expect(preview.roles[0].permissions).toContain('não edita')

    expect(preview.roles[1]).toMatchObject({ provider: 'claude-code', modelLabel: 'claude-sonnet-4-5', toolReady: true })
    expect(preview.roles[1].permissions).toContain('edita arquivos no worktree')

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

  it('calcula prévia de "Usar Claude nos três papéis" e "Usar Codex nos três papéis" sem alterar escolhas até confirmar', () => {
    const claudePreset = buildRolePresetPreview({ agents, targetProvider: 'claude-code', detections: codexSignedOutClaudeReady })
    expect(claudePreset.actionLabel).toBe('Usar Claude nos três papéis')
    expect(claudePreset.targetReady).toBe(true)
    expect(claudePreset.changedCount).toBe(2)
    expect(applyRolePresetInputs(claudePreset)).toEqual([
      { agentId: 'maestro', provider: 'claude-code', model: undefined },
      { agentId: 'rev-1', provider: 'claude-code', model: undefined }
    ])

    const codexPreset = buildRolePresetPreview({ agents, targetProvider: 'codex-cli', detections: bothReady })
    expect(codexPreset.actionLabel).toBe('Usar Codex nos três papéis')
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
    expect(html).toContain('Maestro')
    expect(html).toContain('Dev')
    expect(html).toContain('Reviewer')
    expect(html).toContain('claude-sonnet-4-5')
    expect(html).toContain('Padrão da ferramenta')
    expect(html).toContain('Trocar para Claude Code')
    expect(html).toContain('Dev no Claude não consegue rodar os testes')
    expect(html).toContain('Usar Claude nos três papéis')
    expect(html).toContain('Usar Codex nos três papéis')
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
})
