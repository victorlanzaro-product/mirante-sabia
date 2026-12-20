import type { ProviderId } from '../shared/domain'
import { redactBounded } from '../main/redaction'

export interface UsageLimit {
  provider: ProviderId
  resetsAt?: string
  message: string
}

interface ClaudeRateLimitInfo {
  status?: unknown
  resetsAt?: unknown
  overageStatus?: unknown
  isUsingOverage?: unknown
  overageInUse?: unknown
}

/**
 * Só há uma forma provada de pausa neste repo: o evento estruturado recusado do Claude.
 * Textos de erro e da saída não são analisados; exemplos de limite do Codex ainda não
 foram confirmados contra uma CLI e poderiam transformar uma falha comum em pausa.
 */
export function detectUsageLimit(input: {
  provider: ProviderId
  providerError?: string
  stderrTail?: string
  exitCode?: number | null
  now: Date
  timeZone?: string
  claudeRateLimitInfo?: unknown
}): UsageLimit | undefined {
  if (input.exitCode === 0 || input.provider !== 'claude-code') return undefined
  if (!input.claudeRateLimitInfo || typeof input.claudeRateLimitInfo !== 'object' || Array.isArray(input.claudeRateLimitInfo)) return undefined

  const info = input.claudeRateLimitInfo as ClaudeRateLimitInfo
  const overageAllowed = info.overageStatus === 'allowed' || info.overageStatus === 'allowed_warning' || info.isUsingOverage === true || info.overageInUse === true
  if (info.status !== 'rejected' || overageAllowed) return undefined

  let resetsAt: string | undefined
  if (typeof info.resetsAt === 'number' && Number.isFinite(info.resetsAt) && info.resetsAt > 0) {
    const resetMs = info.resetsAt * 1000
    if (Number.isFinite(resetMs) && resetMs > input.now.getTime()) {
      const date = new Date(resetMs)
      if (Number.isFinite(date.getTime())) resetsAt = date.toISOString()
    }
  }
  return {
    provider: input.provider,
    ...(resetsAt ? { resetsAt } : {}),
    message: redactBounded('O Claude Code atingiu um limite de uso.', 200)
  }
}
