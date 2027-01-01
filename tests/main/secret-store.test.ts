import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

const FAKE_KEY = 'sk-test-1234567890abcdef'

const availableCrypto: EncryptionBackend = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
  decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, '')
}

const unavailableCrypto: EncryptionBackend = {
  isEncryptionAvailable: () => false,
  encryptString: () => {
    throw new Error('não deveria cifrar sem cofre disponível')
  },
  decryptString: () => {
    throw new Error('não deveria decifrar sem cofre disponível')
  }
}

async function readDisk(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function expectNoPlaintextOnDisk(file: string, apiKey: string) {
  const raw = await readDisk(file)
  if (raw === undefined) return
  expect(raw).not.toContain(apiKey)
  const parsed = JSON.parse(raw) as { encrypted?: boolean; apiKey?: string }
  expect(parsed.encrypted).toBe(true)
  expect(parsed.apiKey).not.toBe(apiKey)
}

describe('SecretStore (cofre de API Key)', () => {
  const dirs: string[] = []

  afterEach(async () => {
    resetSecretStoreForTests()
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true })
    }
  })

  async function tempFile() {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-secret-'))
    dirs.push(dir)
    return join(dir, 'api-provider.json')
  }

  it('valida URLs permitindo apenas HTTPS ou HTTP em loopback', () => {
    expect(validateApiBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1')
    expect(validateApiBaseUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1')
    expect(validateApiBaseUrl('http://127.0.0.1:1234/v1/')).toBe('http://127.0.0.1:1234/v1')
    expect(() => validateApiBaseUrl('http://api.externa.com/v1')).toThrow(/HTTPS/i)
    expect(() => validateApiBaseUrl('https://user:pass@api.openai.com/v1')).toThrow(/credenciais/i)
  })

  it('cifra a chave em disco usando encryption backend e expõe apenas maskedKey', async () => {
    const file = await tempFile()

    await loadSecretStore(file, availableCrypto)
    expect(getApiKeyPublicStatus()).toMatchObject({ configured: false, encryptionAvailable: true, persisted: false, plaintextCopyRemains: false })

    const saved = await saveApiKeyConfig({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: FAKE_KEY
    })
    expect(saved).toEqual({
      configured: true,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      maskedKey: maskApiKey(FAKE_KEY),
      encryptionAvailable: true,
      persisted: true,
      plaintextCopyRemains: false
    })

    await expectNoPlaintextOnDisk(file, FAKE_KEY)

    resetSecretStoreForTests()
    const reloaded = await loadSecretStore(file, availableCrypto)
    expect(reloaded).toEqual({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: FAKE_KEY
    })
    expect(getApiKeyConfig()?.apiKey).toBe(FAKE_KEY)
    expect(getApiKeyPublicStatus().persisted).toBe(true)

    await clearApiKeyConfig()
    expect(getApiKeyPublicStatus().configured).toBe(false)
    expect(getApiKeyConfig()).toBeUndefined()
  })

  it('nunca grava a chave em texto puro quando o cofre seguro está indisponível', async () => {
    const file = await tempFile()
    await loadSecretStore(file, unavailableCrypto)

    const saved = await saveApiKeyConfig({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: FAKE_KEY
    })

    expect(saved).toMatchObject({
      configured: true,
      maskedKey: maskApiKey(FAKE_KEY),
      encryptionAvailable: false,
      persisted: false,
      plaintextCopyRemains: false
    })
    expect(getApiKeyConfig()?.apiKey).toBe(FAKE_KEY)
    expect(await readDisk(file)).toBeUndefined()
    await expectNoPlaintextOnDisk(file, FAKE_KEY)
  })

  it('nunca grava a chave em texto puro quando não há backend de cifra', async () => {
    const file = await tempFile()
    await loadSecretStore(file)

    await saveApiKeyConfig({ apiKey: FAKE_KEY })

    expect(getApiKeyConfig()?.apiKey).toBe(FAKE_KEY)
    expect(getApiKeyPublicStatus()).toMatchObject({ encryptionAvailable: false, persisted: false, configured: true, plaintextCopyRemains: false })
    expect(await readDisk(file)).toBeUndefined()
  })

  it('se a cifra falhar, mantém a chave só na memória e não cai para texto puro', async () => {
    const file = await tempFile()
    const brokenCrypto: EncryptionBackend = {
      isEncryptionAvailable: () => true,
      encryptString: () => {
        throw new Error('falha fictícia de cifra')
      },
      decryptString: (buf) => buf.toString('utf8')
    }
    await loadSecretStore(file, brokenCrypto)
    await saveApiKeyConfig({ apiKey: FAKE_KEY })

    expect(getApiKeyConfig()?.apiKey).toBe(FAKE_KEY)
    expect(getApiKeyPublicStatus().persisted).toBe(false)
    expect(await readDisk(file)).toBeUndefined()
  })

  it('migra chave legada em texto puro para o cofre cifrado e apaga o conteúdo em claro', async () => {
    const file = await tempFile()
    await writeFile(file, JSON.stringify({
      version: 1,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      encrypted: false,
      apiKey: FAKE_KEY
    }, null, 2), 'utf8')

    const loaded = await loadSecretStore(file, availableCrypto)
    expect(loaded?.apiKey).toBe(FAKE_KEY)
    expect(getApiKeyPublicStatus()).toMatchObject({ configured: true, persisted: true, encryptionAvailable: true, plaintextCopyRemains: false })

    const raw = await readFile(file, 'utf8')
    expect(raw).not.toContain(FAKE_KEY)
    expect(JSON.parse(raw)).toMatchObject({ encrypted: true })
    await expectNoPlaintextOnDisk(file, FAKE_KEY)

    resetSecretStoreForTests()
    const reloaded = await loadSecretStore(file, availableCrypto)
    expect(reloaded?.apiKey).toBe(FAKE_KEY)
  })

  it('ao achar chave em texto puro sem cofre seguro, usa só na sessão e apaga o arquivo em claro', async () => {
    const file = await tempFile()
    await writeFile(file, JSON.stringify({
      version: 1,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      encrypted: false,
      apiKey: FAKE_KEY
    }, null, 2), 'utf8')

    const loaded = await loadSecretStore(file, unavailableCrypto)
    expect(loaded?.apiKey).toBe(FAKE_KEY)
    expect(getApiKeyPublicStatus()).toMatchObject({
      configured: true,
      persisted: false,
      encryptionAvailable: false,
      plaintextCopyRemains: false
    })
    expect(await readDisk(file)).toBeUndefined()
  })

  it('não reescreve em texto puro um arquivo já cifrado quando o cofre está indisponível', async () => {
    const file = await tempFile()
    await loadSecretStore(file, availableCrypto)
    await saveApiKeyConfig({ apiKey: FAKE_KEY })
    const encryptedOnDisk = await readFile(file, 'utf8')

    resetSecretStoreForTests()
    const loaded = await loadSecretStore(file, unavailableCrypto)
    expect(loaded).toBeUndefined()
    expect(getApiKeyConfig()).toBeUndefined()
    expect(await readFile(file, 'utf8')).toBe(encryptedOnDisk)
    await expectNoPlaintextOnDisk(file, FAKE_KEY)
  })

  it('se a cópia legada em texto puro não puder ser apagada, sinaliza que ela permanece no disco', async () => {
    const file = await tempFile()
    const dir = file.slice(0, file.lastIndexOf('/'))
    await writeFile(file, JSON.stringify({
      version: 1,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      encrypted: false,
      apiKey: FAKE_KEY
    }, null, 2), 'utf8')
    await chmod(file, 0o400)
    await chmod(dir, 0o500)

    try {
      const loaded = await loadSecretStore(file, unavailableCrypto)
      expect(loaded?.apiKey).toBe(FAKE_KEY)
      expect(await readFile(file, 'utf8')).toContain(FAKE_KEY)
      expect(getApiKeyPublicStatus()).toMatchObject({
        configured: true,
        persisted: false,
        plaintextCopyRemains: true
      })
    } finally {
      await chmod(dir, 0o700).catch(() => undefined)
      await chmod(file, 0o600).catch(() => undefined)
    }
  })
})
