import type { Agent, Execution, ProviderId } from '../../shared/domain'
import type { ToolDetection, ToolProvider, ToolState } from '../../shared/tool-detection'
import { TOOL_CATALOG, toolDescriptor } from '../../shared/tool-detection'
import { isVerificationCommand } from '../../shared/verification-command'
import { CURSOR_WRITE_BLOCK_MESSAGE, providerCanImplement } from '../../shared/provider-capabilities'

export type SquadRoleKey = 'maestro' | 'developer' | 'reviewer'

export interface TaskRolePreview {
  role: SquadRoleKey
  roleLabel: string
  agentId: string
  agentName: string
  provider: ProviderId | 'unsupported'
  providerLabel: string
  modelLabel: string
  /** Modelo escolhido explicitamente; trocar de ferramenta o apaga. */
  explicitModel?: string
  permissions: string
  toolState: ToolState | 'unknown'
  toolReady: boolean
  unreadyMessage?: string
  swapTo?: { provider: ToolProvider; label: string }
}

export interface TaskVerificationStatus {
  allowed: boolean
  command?: string
  claudeDevAffected: boolean
  message: string
}

export interface TaskStartPreviewModel {
  roles: TaskRolePreview[]
  hasUnreadyRole: boolean
  verificationStatus: TaskVerificationStatus
}

export interface RolePresetChange {
  agentId: string
  agentName: string
  role: SquadRoleKey
  roleLabel: string
  fromProvider: ProviderId | 'unsupported'
  fromLabel: string
  fromModel?: string
  toProvider: ToolProvider
  toLabel: string
  willChange: boolean
}

export interface RolePresetPreview {
  targetProvider: ToolProvider
  targetLabel: string
  actionLabel: string
  targetReady: boolean
  items: RolePresetChange[]
  changedCount: number
  alreadyApplied: boolean
}

const ROLE_LABEL: Record<SquadRoleKey, string> = {
  maestro: 'Mirante',
  developer: 'Dev',
  reviewer: 'Revisor'
}

const STATE_LABEL: Record<ToolState, string> = {
  ready: 'Pronto',
  signed_out: 'Sem login',
  missing: 'Não encontrado',
  incompatible: 'Incompatível',
  error: 'Falha ao verificar'
}

const providerDisplayName = (provider: ProviderId | 'unsupported'): string =>
  provider === 'codex-cli' || provider === 'claude-code' || provider === 'cursor-agent' ? toolDescriptor(provider).label
    : provider === 'openai-compatible' ? 'OpenAI compatível' : 'Não suportado'

function selectThreeRoles(agents: readonly Agent[], taskAssigneeId?: string): Array<{ role: SquadRoleKey; agent: Agent }> {
  const maestro = agents.find((a) => a.role === 'maestro')
  const developer = (taskAssigneeId ? agents.find((a) => a.id === taskAssigneeId && a.role === 'developer') : undefined)
    ?? agents.find((a) => a.role === 'developer')
  const reviewer = agents.find((a) => a.role === 'reviewer')
  return [
    ...(maestro ? [{ role: 'maestro' as const, agent: maestro }] : []),
    ...(developer ? [{ role: 'developer' as const, agent: developer }] : []),
    ...(reviewer ? [{ role: 'reviewer' as const, agent: reviewer }] : [])
  ]
}

function permissionsFor(role: SquadRoleKey, provider: ProviderId | 'unsupported', verificationCommand?: string): string {
  if (role === 'maestro') return 'Lê o repositório e planeja; não edita arquivos.'
  if (role === 'reviewer') return 'Somente leitura na pasta de trabalho; analisa o diff e evidências sem editar arquivos.'
  if (!providerCanImplement(provider)) return CURSOR_WRITE_BLOCK_MESSAGE
  const cmd = isVerificationCommand(verificationCommand) ? verificationCommand : undefined
  return cmd
    ? `Lê e edita arquivos na pasta de trabalho isolada; pode rodar "${cmd}" sem perguntar.`
    : 'Lê e edita arquivos na pasta de trabalho isolada; sem comando de verificação liberado.'
}

export function buildTaskStartPreview(input: {
  agents: readonly Agent[]
  taskAssigneeId?: string
  detections: readonly ToolDetection[] | null
  verificationCommand?: string
  apiKeyConfigured?: boolean
}): TaskStartPreviewModel {
  const byProvider = new Map<ToolProvider, ToolDetection>((input.detections ?? []).map((d) => [d.provider, d]))
  const validCommand = isVerificationCommand(input.verificationCommand) ? input.verificationCommand : undefined

  const roles: TaskRolePreview[] = selectThreeRoles(input.agents, input.taskAssigneeId).map(({ role, agent }) => {
    const provider = agent.runtime === 'human' ? 'unsupported' : agent.runtime
    const detection = provider === 'codex-cli' || provider === 'claude-code' || provider === 'cursor-agent' ? byProvider.get(provider) : undefined
    const apiKeyReady = provider === 'openai-compatible' && Boolean(input.apiKeyConfigured)
    const toolState: ToolState | 'unknown' = apiKeyReady ? 'ready' : detection?.state ?? 'unknown'
    const toolReady = toolState === 'ready'
    const label = providerDisplayName(provider)
    const fallback = provider === 'codex-cli' || provider === 'claude-code' || provider === 'cursor-agent'
      ? TOOL_CATALOG.find((tool) => tool.provider !== provider && byProvider.get(tool.provider)?.state === 'ready')?.provider
      : undefined

    return {
      role,
      roleLabel: ROLE_LABEL[role],
      agentId: agent.id,
      agentName: agent.name,
      provider,
      providerLabel: label,
      modelLabel: agent.model?.trim() ? agent.model.trim() : 'Padrão da ferramenta',
      ...(agent.model?.trim() ? { explicitModel: agent.model.trim() } : {}),
      permissions: permissionsFor(role, provider, validCommand),
      toolState,
      toolReady,
      ...(!toolReady ? {
        unreadyMessage: toolState === 'unknown'
          ? `${label} ainda não foi verificado.`
          : `${label} não está pronto (${STATE_LABEL[toolState]}).`
      } : {}),
      ...(!toolReady && fallback ? {
        swapTo: { provider: fallback, label: `Trocar para ${toolDescriptor(fallback).label}` }
      } : {})
    }
  })

  const devRole = roles.find((r) => r.role === 'developer')
  const verificationStatus: TaskVerificationStatus = validCommand
    ? {
      allowed: true,
      command: validCommand,
      claudeDevAffected: false,
      message: `Comando de verificação liberado: ${validCommand}`
    }
    : {
      allowed: false,
      claudeDevAffected: devRole?.provider === 'claude-code',
      message: devRole?.provider === 'claude-code'
        ? 'Sem comando de verificação liberado: o Dev no Claude não consegue rodar os testes e o Revisor tende a devolver.'
        : 'Sem comando de verificação liberado: o Revisor tende a devolver a entrega sem testes registrados.'
    }

  return {
    roles,
    hasUnreadyRole: roles.some((r) => !r.toolReady),
    verificationStatus
  }
}

export function buildRolePresetPreview(input: {
  agents: readonly Agent[]
  targetProvider: ToolProvider
  detections: readonly ToolDetection[] | null
}): RolePresetPreview {
  const targetLabel = toolDescriptor(input.targetProvider).label
  const actionLabel = `Usar ${targetLabel} nos três papéis`
  const targetReady = (input.detections ?? []).some((d) => d.provider === input.targetProvider && d.state === 'ready')

  const items: RolePresetChange[] = selectThreeRoles(input.agents).map(({ role, agent }) => {
    const fromProvider = agent.runtime === 'human' ? 'unsupported' : agent.runtime
    const willChange = fromProvider !== input.targetProvider
    return {
      agentId: agent.id,
      agentName: agent.name,
      role,
      roleLabel: ROLE_LABEL[role],
      fromProvider,
      fromLabel: providerDisplayName(fromProvider),
      ...(agent.model?.trim() ? { fromModel: agent.model.trim() } : {}),
      toProvider: input.targetProvider,
      toLabel: targetLabel,
      willChange
    }
  })

  const changedCount = items.filter((item) => item.willChange).length
  return {
    targetProvider: input.targetProvider,
    targetLabel,
    actionLabel,
    targetReady,
    items,
    changedCount,
    alreadyApplied: changedCount === 0
  }
}

export function applyRolePresetInputs(preview: RolePresetPreview): Array<{ agentId: string; provider: ToolProvider; model: undefined }> {
  return preview.items
    .filter((item) => item.willChange)
    .map((item) => ({ agentId: item.agentId, provider: preview.targetProvider, model: undefined }))
}

/** Trocar de ferramenta apaga o modelo explícito: com modelo definido, a troca pede confirmação. */
export const swapNeedsConfirmation = (role: Pick<TaskRolePreview, 'explicitModel'>): boolean => Boolean(role.explicitModel)

/** Nomes dos agentes (entre `agentIds`) com execução ativa: o Main recusa a troca deles, então o lote inteiro deve ser barrado antes. */
export function agentsWithActiveRun(agentIds: readonly string[], agents: readonly Agent[], executions: readonly Execution[]): string[] {
  const active = new Set(executions.filter((execution) => ['queued', 'starting', 'running'].includes(execution.status)).map((execution) => execution.agentId))
  return agentIds.filter((id) => active.has(id)).map((id) => agents.find((agent) => agent.id === id)?.name ?? id)
}
