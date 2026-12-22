import type { ProviderId, RuntimeProfileId } from '../../shared/domain'
import { providerCanImplement } from '../../shared/provider-capabilities'

export interface RuntimeProviderAvailability { provider: ProviderId; available: boolean; version?: string; error?: string }
export const providerLabel = (provider: ProviderId): string => provider === 'codex-cli' ? 'Codex' : provider === 'claude-code' ? 'Claude Code' : provider === 'cursor-agent' ? 'Cursor CLI' : 'OpenAI compatível'
export function runtimeProviderRows(items: RuntimeProviderAvailability[], profiles: Partial<Record<ProviderId, RuntimeProfileId>> = {}) {
  return items.map((item) => ({
    ...item,
    label: providerLabel(item.provider),
    status: item.available ? 'Disponível' : /login|auth|account/i.test(item.error ?? '') ? 'Sem login' : 'Não encontrado',
    profile: profiles[item.provider],
    canDeclare: item.available && item.provider !== 'openai-compatible'
  }))
}
export function runtimeSelectorOptions(items: RuntimeProviderAvailability[]) {
  return items.map((item) => {
    const canImplement = providerCanImplement(item.provider)
    return {
      provider: item.provider,
      label: providerLabel(item.provider),
      disabled: !item.available || !canImplement,
      reason: !item.available ? item.error ?? 'Ferramenta indisponível.' : !canImplement ? 'Só conversa e leitura por enquanto.' : undefined
    }
  })
}
