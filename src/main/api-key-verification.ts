import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { getApiKeyConfig } from './secret-store'

/**
 * Último teste bem-sucedido da API Key.
 * O arquivo guarda só um HMAC com sal: não dá para recuperar a chave a partir dele.
 */

interface StoredVerification {
  version: 1
  salt: string
  fingerprint: string
  verifiedAt: string
}

let storeFilePath: string | undefined
let cached: StoredVerification | undefined
let mutation: Promise<void> = Promise.resolve()

function enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
  const run = mutation.then(task, task)
  mutation = run.then(() => undefined, () => undefined)
  return run
}

function fingerprintFor(salt: string, config: { apiKey: string; baseUrl: string; model: string }): string {
  return createHmac('sha256', salt).update(`${config.baseUrl}\n${config.model}\n${config.apiKey}`).digest('hex')
}

function sameFingerprint(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex')
  const b = Buffer.from(right, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export function isApiKeyVerified(): boolean {
  const config = getApiKeyConfig()
  if (!config || !cached) return false
  return sameFingerprint(cached.fingerprint, fingerprintFor(cached.salt, config))
}

export async function loadApiKeyVerification(filePath: string): Promise<boolean> {
  storeFilePath = filePath
  cached = undefined
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf8')) as Partial<StoredVerification>
    if (parsed.version !== 1 || typeof parsed.salt !== 'string' || typeof parsed.fingerprint !== 'string') return false
    cached = { version: 1, salt: parsed.salt, fingerprint: parsed.fingerprint, verifiedAt: typeof parsed.verifiedAt === 'string' ? parsed.verifiedAt : new Date().toISOString() }
    if (!isApiKeyVerified()) {
      await clearUnlocked()
      return false
    }
    return true
  } catch {
    return false
  }
}

async function clearUnlocked(): Promise<void> {
  cached = undefined
  if (storeFilePath) await rm(storeFilePath, { force: true }).catch(() => undefined)
}

export async function recordApiKeyVerified(now = new Date()): Promise<void> {
  await enqueueMutation(async () => {
    const config = getApiKeyConfig()
    if (!config) {
      await clearUnlocked()
      return
    }
    const salt = randomBytes(16).toString('hex')
    cached = { version: 1, salt, fingerprint: fingerprintFor(salt, config), verifiedAt: now.toISOString() }
    if (!storeFilePath) return
    await mkdir(dirname(storeFilePath), { recursive: true })
    await writeFile(storeFilePath, JSON.stringify(cached, null, 2), { encoding: 'utf8', mode: 0o600 })
    await chmod(storeFilePath, 0o600).catch(() => undefined)
  })
}

export async function clearApiKeyVerification(): Promise<void> {
  await enqueueMutation(clearUnlocked)
}

/** Depois de salvar: se a chave, o endereço ou o modelo mudaram, o teste anterior deixa de valer. */
export async function syncApiKeyVerification(): Promise<boolean> {
  return enqueueMutation(async () => {
    if (isApiKeyVerified()) return true
    await clearUnlocked()
    return false
  })
}

export function resetApiKeyVerificationForTests() {
  storeFilePath = undefined
  cached = undefined
  mutation = Promise.resolve()
}
