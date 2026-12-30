import { describe, expect, it } from 'vitest'
import { API_KEY_UNREACHABLE_NOTICE, classifyApiKeyCheck, resolveApiKeySession } from '../../src/shared/api-key-check'
import { hasReadyImplementableTool } from '../../src/shared/tool-detection'

const missingCli = [{ provider: 'claude-code' as const, state: 'missing' as const }, { provider: 'codex-cli' as const, state: 'missing' as const }]

describe('prontidão da chave de API no app', () => {
  it('chave salva e ainda não testada não conta como pronta', () => {
    expect(resolveApiKeySession({ configured: true, persistedTested: false })).toEqual({ ready: false, tested: false, invalidate: false })
    expect(hasReadyImplementableTool(missingCli, false)).toBe(false)
  })

  it('teste que falha por chave inválida tira a prontidão', () => {
    expect(classifyApiKeyCheck({ available: false, error: 'API Key recusada pelo provedor (não autorizada).' })).toBe('invalid')
    expect(resolveApiKeySession({
      configured: true, persistedTested: true,
      check: { available: false, error: 'API Key recusada pelo provedor (não autorizada).' }
    })).toEqual({ ready: false, tested: false, invalidate: true })
  })

  it('chave, endereço ou modelo alterados invalidam o teste anterior', () => {
    expect(resolveApiKeySession({ configured: true, persistedTested: false })).toMatchObject({ ready: false, tested: false })
  })

  it('chave removida não fica pronta', () => {
    expect(resolveApiKeySession({ configured: false, persistedTested: true })).toEqual({ ready: false, tested: false, invalidate: true })
  })

  it('reinício sem rede mantém pronta a chave já testada e avisa sem bloquear', () => {
    expect(classifyApiKeyCheck({ available: false, error: 'Tempo esgotado ao verificar a conexão com a API.' })).toBe('unreachable')
    expect(resolveApiKeySession({
      configured: true, persistedTested: true,
      check: { available: false, error: 'Não foi possível alcançar o endereço da API.' }
    })).toEqual({ ready: true, tested: true, notice: API_KEY_UNREACHABLE_NOTICE, invalidate: false })
  })

  it('CLI pronta e chave testada juntas deixam o time pronto', () => {
    const cliReady = [{ provider: 'claude-code' as const, state: 'ready' as const }]
    expect(hasReadyImplementableTool(cliReady, false)).toBe(true)
    expect(hasReadyImplementableTool(cliReady, true)).toBe(true)
    expect(hasReadyImplementableTool(missingCli, true)).toBe(true)
  })
})
