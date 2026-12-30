import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * Cofre local de credenciais para providers via API Key direta.
 *
 * Invariantes:
 * - Nunca grava no Event Log SQLite nem em `RunSpec`.
 * - Usa `safeStorage` do Electron quando disponível para cifrar a chave em disco.
 * - Nunca grava a API Key em texto puro. Sem cifra disponível, a chave fica só na memória da sessão.
 * - A superfície pública devolve apenas a chave mascarada (`maskedKey`), nunca o segredo cru.
 */

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini'

export interface ApiKeyConfig {
  baseUrl: string
  model: string
  apiKey: string
}

export interface ApiKeyPublicStatus {
  configured: boolean
  baseUrl: string
  model: string
  maskedKey?: string
  /** `true` quando o cofre do sistema pode cifrar a chave em disco. */
  encryptionAvailable: boolean
  /** `true` quando a chave atual está gravada cifrada em disco. */
  persisted: boolean
}

export interface EncryptionBackend {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

interface StoredSecretFile {
  version: 1
  baseUrl: string
  model: string
  encrypted: boolean
  apiKey: string
}

let storeFilePath: string | undefined
let encryptionBackend: EncryptionBackend | undefined
let cachedConfig: ApiKeyConfig | undefined
let persisted = false

export function validateApiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return DEFAULT_OPENAI_BASE_URL
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Endereço da API inválido. Use uma URL https:// ou http://localhost.')
  }
  const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('Use HTTPS para APIs externas (HTTP é permitido apenas em localhost).')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Não inclua credenciais na URL da API.')
  }
  return trimmed
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim()
  if (trimmed.length <= 8) return '••••'
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

export function isSecretEncryptionAvailable(): boolean {
  try {
    return Boolean(encryptionBackend?.isEncryptionAvailable())
  } catch {
    return false
  }
}

export function getApiKeyConfig(): ApiKeyConfig | undefined {
  return cachedConfig ? { ...cachedConfig } : undefined
}

export function getApiKeyPublicStatus(): ApiKeyPublicStatus {
  const encryptionAvailable = isSecretEncryptionAvailable()
  if (!cachedConfig) {
    return {
      configured: false,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      encryptionAvailable,
      persisted: false
    }
  }
  return {
    configured: true,
    baseUrl: cachedConfig.baseUrl,
    model: cachedConfig.model,
    maskedKey: maskApiKey(cachedConfig.apiKey),
    encryptionAvailable,
    persisted
  }
}

async function persistEncryptedConfig(config: ApiKeyConfig): Promise<boolean> {
  if (!storeFilePath || !encryptionBackend || !isSecretEncryptionAvailable()) return false
  try {
    await mkdir(dirname(storeFilePath), { recursive: true })
    const payload: StoredSecretFile = {
      version: 1,
      baseUrl: config.baseUrl,
      model: config.model,
      encrypted: true,
      apiKey: encryptionBackend.encryptString(config.apiKey).toString('base64')
    }
    await writeFile(storeFilePath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 })
    await chmod(storeFilePath, 0o600).catch(() => undefined)
    return true
  } catch {
    return false
  }
}

async function removePlaintextSecretFile(): Promise<void> {
  if (!storeFilePath) return
  try {
    const raw = await readFile(storeFilePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoredSecretFile>
    if (parsed.encrypted === true) return
    await rm(storeFilePath, { force: true })
  } catch {
    // Arquivo ausente ou ilegível: nada de texto puro para apagar.
  }
}

function readStoredFields(parsed: Partial<StoredSecretFile>): { baseUrl: string; model: string } {
  const baseUrl = validateApiBaseUrl(typeof parsed.baseUrl === 'string' ? parsed.baseUrl : DEFAULT_OPENAI_BASE_URL)
  const model = typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_OPENAI_MODEL
  return { baseUrl, model }
}

export async function loadSecretStore(filePath: string, encryption?: EncryptionBackend): Promise<ApiKeyConfig | undefined> {
  storeFilePath = filePath
  encryptionBackend = encryption
  cachedConfig = undefined
  persisted = false
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoredSecretFile>
    if (typeof parsed.apiKey !== 'string' || !parsed.apiKey) return undefined
    const { baseUrl, model } = readStoredFields(parsed)

    if (parsed.encrypted === true) {
      if (!encryptionBackend || !isSecretEncryptionAvailable()) return undefined
      const apiKey = encryptionBackend.decryptString(Buffer.from(parsed.apiKey, 'base64'))
      if (!apiKey) return undefined
      cachedConfig = { baseUrl, model, apiKey }
      persisted = true
      return getApiKeyConfig()
    }

    // Arquivo legado em texto puro: carrega na sessão, migra se houver cifra e apaga a cópia em claro.
    const apiKey = parsed.apiKey
    cachedConfig = { baseUrl, model, apiKey }
    if (await persistEncryptedConfig(cachedConfig)) {
      persisted = true
      return getApiKeyConfig()
    }
    await rm(filePath, { force: true }).catch(() => undefined)
    persisted = false
    return getApiKeyConfig()
  } catch {
    cachedConfig = undefined
    persisted = false
    return undefined
  }
}

export async function saveApiKeyConfig(input: { baseUrl?: string; model?: string; apiKey: string }): Promise<ApiKeyPublicStatus> {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  if (!apiKey) throw new Error('Informe uma API Key válida.')
  const baseUrl = validateApiBaseUrl(input.baseUrl ?? DEFAULT_OPENAI_BASE_URL)
  const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : DEFAULT_OPENAI_MODEL
  cachedConfig = { baseUrl, model, apiKey }

  persisted = await persistEncryptedConfig(cachedConfig)
  if (!persisted) {
    await removePlaintextSecretFile()
  }
  return getApiKeyPublicStatus()
}

export async function clearApiKeyConfig(): Promise<ApiKeyPublicStatus> {
  cachedConfig = undefined
  persisted = false
  if (storeFilePath) {
    await rm(storeFilePath, { force: true }).catch(() => undefined)
  }
  return getApiKeyPublicStatus()
}

export function resetSecretStoreForTests() {
  storeFilePath = undefined
  encryptionBackend = undefined
  cachedConfig = undefined
  persisted = false
}
