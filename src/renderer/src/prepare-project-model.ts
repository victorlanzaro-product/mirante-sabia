import type { AutonomyMode } from '../../shared/mirante-intent'
import { preferredReadyTool, type ToolDetection, type ToolProvider } from '../../shared/tool-detection'

export interface PrepareProjectDraft {
  provider?: ToolProvider
  model: string
  verificationCommand: string
  autonomy: AutonomyMode
}

/** O projeto precisa do cartão enquanto faltar Dev, Reviewer ou o perfil da ferramenta que o Mirante usa. */
export function needsPreparation(input: {
  hasFolder: boolean
  hasDeveloper: boolean
  hasReviewer: boolean
  miranteProvider?: string
  profiles: Partial<Record<ToolProvider, string>>
}): boolean {
  if (!input.hasFolder) return false
  if (!input.hasDeveloper || !input.hasReviewer) return true
  const provider = input.miranteProvider as ToolProvider | undefined
  return provider === 'claude-code' || provider === 'codex-cli' ? !input.profiles[provider] : true
}

export function initialPrepareDraft(input: {
  detections: readonly ToolDetection[] | null
  suggestedCommand?: string
  savedCommand?: string
  autonomy: AutonomyMode
}): PrepareProjectDraft {
  const provider = input.detections ? preferredReadyTool(input.detections) : undefined
  return {
    ...(provider ? { provider } : {}),
    model: '',
    verificationCommand: input.savedCommand?.trim() || input.suggestedCommand?.trim() || '',
    autonomy: input.autonomy
  }
}
