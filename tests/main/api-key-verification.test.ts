import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearApiKeyConfig, loadSecretStore, resetSecretStoreForTests, saveApiKeyConfig } from '../../src/main/secret-store'
import { clearApiKeyVerification, isApiKeyVerified, loadApiKeyVerification, recordApiKeyVerified, resetApiKeyVerificationForTests, syncApiKeyVerification } from '../../src/main/api-key-verification'

describe('teste persistido da API Key', () => {
  const dirs: string[] = []

  afterEach(async () => {
    resetApiKeyVerificationForTests()
    resetSecretStoreForTests()
    while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true })
  })

  async function withStore() {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-api-verify-'))
    dirs.push(dir)
    await loadSecretStore(join(dir, 'api-provider.json'))
    await loadApiKeyVerification(join(dir, 'api-provider-verification.json'))
    return dir
  }

  it('grava só o HMAC, sem a chave, e o teste vale no reinício', async () => {
    const dir = await withStore()
    await saveApiKeyConfig({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-ficticia-chave-somente-teste' })
    expect(isApiKeyVerified()).toBe(false)
    await recordApiKeyVerified()
    expect(isApiKeyVerified()).toBe(true)
    const stored = await readFile(join(dir, 'api-provider-verification.json'), 'utf8')
    expect(stored).not.toContain('sk-ficticia-chave-somente-teste')
    expect(stored).toMatch(/"fingerprint":/)

    resetApiKeyVerificationForTests()
    await loadSecretStore(join(dir, 'api-provider.json'))
    expect(await loadApiKeyVerification(join(dir, 'api-provider-verification.json'))).toBe(true)
    expect(isApiKeyVerified()).toBe(true)
  })

  it('trocar a chave, o endereço ou o modelo invalida o teste', async () => {
    await withStore()
    await saveApiKeyConfig({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-ficticia-chave-somente-teste' })
    await recordApiKeyVerified()
    await saveApiKeyConfig({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-ficticia-outra-chave-teste' })
    expect(await syncApiKeyVerification()).toBe(false)
    expect(isApiKeyVerified()).toBe(false)

    await recordApiKeyVerified()
    await saveApiKeyConfig({ baseUrl: 'https://api.openai.com/v1', model: 'modelo-ficticio', apiKey: 'sk-ficticia-outra-chave-teste' })
    expect(await syncApiKeyVerification()).toBe(false)
  })

  it('gravações simultâneas deixam o arquivo de verificação legível', async () => {
    const dir = await withStore()
    await saveApiKeyConfig({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-ficticia-chave-somente-teste' })
    await Promise.all([recordApiKeyVerified(), clearApiKeyVerification(), recordApiKeyVerified()])
    const stored = await readFile(join(dir, 'api-provider-verification.json'), 'utf8')
    expect(() => JSON.parse(stored)).not.toThrow()
    expect(stored).not.toContain('sk-ficticia-chave-somente-teste')
    expect(isApiKeyVerified()).toBe(true)
  })

  it('apagar a chave apaga o teste persistido', async () => {
    const dir = await withStore()
    await saveApiKeyConfig({ apiKey: 'sk-ficticia-chave-somente-teste' })
    await recordApiKeyVerified()
    await clearApiKeyConfig()
    await clearApiKeyVerification()
    expect(isApiKeyVerified()).toBe(false)
    await expect(readFile(join(dir, 'api-provider-verification.json'), 'utf8')).rejects.toThrow()
  })
})
