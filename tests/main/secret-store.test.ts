import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  clearApiKeyConfig,
  getApiKeyConfig,
  getApiKeyPublicStatus,
  loadSecretStore,
  maskApiKey,
  resetSecretStoreForTests,
  saveApiKeyConfig,
  validateApiBaseUrl,
  type EncryptionBackend
} from '../../src/main/secret-store'

describe('SecretStore (cofre de API Key)', () => {
  const dirs: string[] = []

  afterEach(async () => {
    resetSecretStoreForTests()
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('valida URLs permitindo apenas HTTPS ou HTTP em loopback', () => {
    expect(validateApiBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1')
    expect(validateApiBaseUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1')
    expect(validateApiBaseUrl('http://127.0.0.1:1234/v1/')).toBe('http://127.0.0.1:1234/v1')
    expect(() => validateApiBaseUrl('http://api.externa.com/v1')).toThrow(/HTTPS/i)
    expect(() => validateApiBaseUrl('https://user:pass@api.openai.com/v1')).toThrow(/credenciais/i)
  })

  it('cifra a chave em disco usando encryption backend e expõe apenas maskedKey', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-secret-'))
    dirs.push(dir)
    const file = join(dir, 'api-provider.json')

    const fakeCrypto: EncryptionBackend = {
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
      decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, '')
    }

    await loadSecretStore(file, fakeCrypto)
    expect(getApiKeyPublicStatus().configured).toBe(false)

    const saved = await saveApiKeyConfig({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-test-1234567890abcdef'
    })
    expect(saved).toEqual({
      configured: true,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      maskedKey: maskApiKey('sk-test-1234567890abcdef')
    })

    const rawOnDisk = await readFile(file, 'utf8')
    expect(rawOnDisk).not.toContain('sk-test-1234567890abcdef')

    // Recarrega do disco e verifica decriptação
    resetSecretStoreForTests()
    const reloaded = await loadSecretStore(file, fakeCrypto)
    expect(reloaded).toEqual({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-test-1234567890abcdef'
    })
    expect(getApiKeyConfig()?.apiKey).toBe('sk-test-1234567890abcdef')

    await clearApiKeyConfig()
    expect(getApiKeyPublicStatus().configured).toBe(false)
    expect(getApiKeyConfig()).toBeUndefined()
  })
})
