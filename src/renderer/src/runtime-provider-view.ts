import type { ProviderId, RuntimeProfileId } from '../../shared/domain'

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
  return items.map((item) => ({ provider: item.provider, label: providerLabel(item.provider), disabled: !item.available, reason: item.available ? undefined : item.error ?? 'Provider indisponível.' }))
}
