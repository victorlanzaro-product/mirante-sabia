import type { ExecutionUsage, RuntimeProfileId } from '../../shared/domain'

/** Rótulo honesto para métrica que o provider não enviou. Zero reportado continua "0". */
export const NOT_REPORTED = 'não informado'

const profileLabels: Record<RuntimeProfileId, string> = {
  'codex-personal': 'perfil pessoal Codex',
  'claude-personal': 'perfil pessoal Claude',
  'cursor-personal': 'perfil pessoal Cursor',
  'openai-api-key': 'API Key (OpenAI compatível)'
}

/**
 * Perfil congelado no `execution.created`. Evento legado sem perfil é "não informado";
 * valor presente mas fora dos perfis conhecidos é "desconhecido" — nunca o mesmo rótulo.
 */
export function formatExecutionProfile(profile: unknown): string {
  if (profile === undefined || profile === null || profile === '') return 'perfil não informado'
  return typeof profile === 'string' && Object.hasOwn(profileLabels, profile) ? profileLabels[profile as RuntimeProfileId] : 'perfil desconhecido'
}

export function formatTokenCount(value: number | undefined): string {
  return value === undefined ? NOT_REPORTED : value.toLocaleString('pt-BR')
}

export function formatCostUsd(value: number | undefined): string {
  return value === undefined ? 'custo não informado' : `US$ ${value.toFixed(4)}`
}

/** Linha de tokens/custo da execução; `undefined` quando o provider não informou nenhuma dessas métricas. */
export function formatExecutionUsage(usage: ExecutionUsage | undefined): string | undefined {
  if (!usage) return undefined
  const { inputTokens, outputTokens, cachedInputTokens, estimatedCostUsd } = usage
  if (inputTokens === undefined && outputTokens === undefined && cachedInputTokens === undefined && estimatedCostUsd === undefined) return undefined
  return `in ${formatTokenCount(inputTokens)} · out ${formatTokenCount(outputTokens)} · cache ${formatTokenCount(cachedInputTokens)} · ${formatCostUsd(estimatedCostUsd)}`
}
