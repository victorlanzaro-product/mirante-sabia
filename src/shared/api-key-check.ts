export const API_KEY_UNREACHABLE_NOTICE = 'Não deu para verificar a chave agora (sem rede)'

export type ApiKeyCheckReason = 'ok' | 'missing' | 'invalid' | 'unreachable'

/** Separa chave recusada (401/403) de falha de rede ou tempo esgotado. */
export function classifyApiKeyCheck(result: { available: boolean; error?: string }): ApiKeyCheckReason {
  if (result.available) return 'ok'
  const error = result.error ?? ''
  if (/Nenhuma API Key/i.test(error)) return 'missing'
  if (/recusada|não autorizada|\b401\b|\b403\b/i.test(error)) return 'invalid'
  return 'unreachable'
}

/**
 * Decide se a chave conta como ferramenta pronta.
 * Teste persistido vale no reinício; falha de rede não apaga um teste anterior.
 * Chave recusada invalida o teste. Sem teste anterior, rede fora não libera o uso.
 */
export function resolveApiKeySession(input: {
  configured: boolean
  persistedTested: boolean
  check?: { available: boolean; error?: string }
}): { ready: boolean; tested: boolean; notice?: string; invalidate: boolean } {
  if (!input.configured) return { ready: false, tested: false, invalidate: true }
  if (!input.check) return { ready: input.persistedTested, tested: input.persistedTested, invalidate: false }
  const reason = classifyApiKeyCheck(input.check)
  if (reason === 'ok') return { ready: true, tested: true, invalidate: false }
  if (reason === 'invalid' || reason === 'missing') return { ready: false, tested: false, invalidate: true }
  return {
    ready: input.persistedTested,
    tested: input.persistedTested,
    notice: API_KEY_UNREACHABLE_NOTICE,
    invalidate: false
  }
}
