import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { UnknownChannelError, type IpcHub, type IpcSenderLike } from './ipc-hub'

/**
 * Servidor local HTTP + SSE que expõe o mesmo contrato do `IpcHub` para o navegador.
 *
 * Invariantes de segurança:
 * - Escuta apenas em loopback (`127.0.0.1`) por padrão.
 * - Exige token aleatório de sessão em todas as rotas de API (`/api/invoke`, `/api/events`).
 * - Bloqueia origens externas (CORS/Origin estrito) para evitar CSRF ou DNS rebinding.
 * - Nunca publica eventos arbitrários: apenas despacha canais já registrados no `IpcHub`.
 */

const MAX_BODY_BYTES = 2 * 1024 * 1024
const HEARTBEAT_MS = 25_000

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
}

export interface LocalServerOptions {
  hub: IpcHub
  host?: string
  port?: number
  token?: string
  allowedOrigins?: readonly string[]
  /** Diretório opcional com o build estático do renderer para servir a UI no navegador. */
  staticDir?: string
}

export interface LocalServerAddress {
  host: string
  port: number
  url: string
  token: string
}

export interface LocalServer {
  start(): Promise<LocalServerAddress>
  close(): Promise<void>
  broadcast(channel: string, ...args: unknown[]): void
  clientCount(): number
  readonly token: string
}

interface ConnectedClient {
  id: number
  response: ServerResponse
  sender: IpcSenderLike
  destroyListeners: Set<() => void>
  closed: boolean
}

function constantTimeEquals(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(actual, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return isLoopbackHostname(parsed.hostname)
  } catch {
    return false
  }
}

function parseHostHeader(raw: string | undefined): URL | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  try {
    const parsed = new URL(`http://${raw.trim()}`)
    if (!parsed.hostname || parsed.username || parsed.password) return undefined
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) return undefined
    return parsed
  } catch {
    return undefined
  }
}

function isAllowedListenHost(hostname: string, listenHost: string): boolean {
  return isLoopbackHostname(hostname) || hostname.toLowerCase() === listenHost.toLowerCase()
}

function isAbsoluteRequestUrl(rawUrl: string): boolean {
  return /^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('//')
}

function extractToken(req: IncomingMessage, url: URL): string | undefined {
  const auth = req.headers.authorization
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const value = auth.slice('Bearer '.length).trim()
    if (value) return value
  }
  const headerToken = req.headers['x-mirante-token']
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim()
  const queryToken = url.searchParams.get('token')
  if (queryToken && queryToken.trim()) return queryToken.trim()
  return undefined
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let finished = false
    const fail = (error: Error) => {
      if (finished) return
      finished = true
      reject(error)
    }
    req.on('data', (chunk: Buffer) => {
      if (finished) return
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) {
        req.destroy()
        return fail(new Error('Corpo da requisição excede o limite permitido.'))
      }
      chunks.push(chunk)
    })
    req.on('error', (error) => fail(error))
    req.on('end', () => {
      if (finished) return
      finished = true
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('JSON inválido na requisição.'))
      }
    })
  })
}

function sendJson(res: ServerResponse, status: number, payload: unknown, origin?: string) {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  }
  if (origin) {
    headers['access-control-allow-origin'] = origin
    headers['vary'] = 'Origin'
  }
  res.writeHead(status, headers)
  res.end(JSON.stringify(payload))
}

const NOOP_SENDER: IpcSenderLike = {
  id: 0,
  send: () => undefined
}

export function createLocalServer(options: LocalServerOptions): LocalServer {
  const host = options.host ?? '127.0.0.1'
  const requestedPort = options.port ?? 0
  const token = options.token ?? randomBytes(32).toString('hex')
  const allowedOrigins = new Set(options.allowedOrigins ?? [])
  const staticRoot = options.staticDir ? resolve(options.staticDir) : undefined
  const clients = new Map<number, ConnectedClient>()
  let nextClientId = 1000
  let server: Server | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined

  const isAllowedOrigin = (origin: string | undefined): boolean => {
    if (!origin) return true
    return isLoopbackOrigin(origin) || allowedOrigins.has(origin)
  }

  const writeSse = (client: ConnectedClient, event: string, payload: unknown) => {
    if (client.closed || client.response.writableEnded || client.response.destroyed) return
    try {
      client.response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
    } catch {
      teardownClient(client)
    }
  }

  const teardownClient = (client: ConnectedClient) => {
    if (client.closed) return
    client.closed = true
    clients.delete(client.id)
    for (const listener of client.destroyListeners) {
      try { listener() } catch { /* limpeza defensiva */ }
    }
    client.destroyListeners.clear()
    if (!client.response.writableEnded && !client.response.destroyed) {
      try { client.response.end() } catch { /* conexão já encerrada */ }
    }
  }

  const handleSse = (req: IncomingMessage, res: ServerResponse, origin?: string) => {
    const id = nextClientId++
    const headers: Record<string, string> = {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no'
    }
    if (origin) {
      headers['access-control-allow-origin'] = origin
      headers['vary'] = 'Origin'
    }
    res.writeHead(200, headers)
    const destroyListeners = new Set<() => void>()
    const client: ConnectedClient = {
      id,
      response: res,
      destroyListeners,
      closed: false,
      sender: {
        id,
        send: (channel, ...args) => writeSse(client, 'message', { channel, args }),
        once: (event, listener) => {
          if (event === 'destroyed') destroyListeners.add(listener)
        }
      }
    }
    clients.set(id, client)
    req.on('close', () => teardownClient(client))
    res.on('close', () => teardownClient(client))
    writeSse(client, 'ready', { clientId: id })
  }

  const handleInvoke = async (req: IncomingMessage, res: ServerResponse, origin?: string) => {
    let body: unknown
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : 'Requisição inválida.' }, origin)
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { ok: false, error: 'Corpo da requisição inválido.' }, origin)
    }
    const { channel, args, clientId } = body as { channel?: unknown; args?: unknown; clientId?: unknown }
    if (typeof channel !== 'string' || !channel.trim()) {
      return sendJson(res, 400, { ok: false, error: 'Canal inválido.' }, origin)
    }
    const argList = args === undefined ? [] : Array.isArray(args) ? args : undefined
    if (!argList) {
      return sendJson(res, 400, { ok: false, error: 'Argumentos inválidos.' }, origin)
    }
    const client = typeof clientId === 'number' ? clients.get(clientId) : undefined
    const sender = client?.sender ?? NOOP_SENDER
    try {
      const result = await options.hub.invoke(channel, sender, ...argList)
      return sendJson(res, 200, { ok: true, result }, origin)
    } catch (error) {
      if (error instanceof UnknownChannelError) {
        return sendJson(res, 404, { ok: false, error: error.message }, origin)
      }
      return sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) }, origin)
    }
  }

  const serveStatic = async (pathname: string, res: ServerResponse) => {
    if (!staticRoot) return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' })
    let decoded: string
    try {
      decoded = decodeURIComponent(pathname)
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Caminho inválido.' })
    }
    if (decoded.includes('\0') || decoded.split('/').includes('..')) {
      return sendJson(res, 403, { ok: false, error: 'Caminho não permitido.' })
    }
    const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
    const candidate = resolve(staticRoot, relative)
    if (candidate !== staticRoot && !candidate.startsWith(staticRoot + sep)) {
      return sendJson(res, 403, { ok: false, error: 'Caminho não permitido.' })
    }
    let target = candidate
    try {
      const info = await stat(target)
      if (info.isDirectory()) target = resolve(staticRoot, 'index.html')
    } catch {
      // Fallback SPA para index.html quando não for um arquivo com extensão conhecida.
      if (extname(relative)) return sendJson(res, 404, { ok: false, error: 'Arquivo não encontrado.' })
      target = resolve(staticRoot, 'index.html')
    }
    try {
      const data = await readFile(target)
      const contentType = MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream'
      const headers: Record<string, string> = {
        'content-type': contentType,
        'cache-control': target.endsWith('index.html') ? 'no-store' : 'public, max-age=3600',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY'
      }
      if (target.endsWith('index.html')) {
        headers['content-security-policy'] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
      }
      res.writeHead(200, headers)
      res.end(data)
    } catch {
      return sendJson(res, 404, { ok: false, error: 'Arquivo não encontrado.' })
    }
  }

  const handleRequest = (req: IncomingMessage, res: ServerResponse) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    if (!isAllowedOrigin(origin)) {
      return sendJson(res, 403, { ok: false, error: 'Origem não permitida.' })
    }
    const parsedHost = parseHostHeader(typeof req.headers.host === 'string' ? req.headers.host : undefined)
    if (!parsedHost) {
      return sendJson(res, 400, { ok: false, error: 'Requisição inválida.' }, origin)
    }
    if (!isAllowedListenHost(parsedHost.hostname, host)) {
      return sendJson(res, 403, { ok: false, error: 'Host não permitido.' }, origin)
    }
    if (req.method === 'OPTIONS') {
      const headers: Record<string, string> = {
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type, x-mirante-token',
        'access-control-max-age': '600'
      }
      if (origin) {
        headers['access-control-allow-origin'] = origin
        headers['vary'] = 'Origin'
      }
      res.writeHead(204, headers)
      res.end()
      return
    }

    const rawUrl = req.url ?? '/'
    const rawPathname = rawUrl.split('?')[0] ?? '/'
    let url: URL
    try {
      // A base não usa `req.headers.host`: Host malformado não pode derrubar o parse da URL.
      url = new URL(rawUrl, `http://${host}:${requestedPort}`)
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Requisição inválida.' }, origin)
    }
    if (isAbsoluteRequestUrl(rawUrl) && !isAllowedListenHost(url.hostname, host)) {
      return sendJson(res, 403, { ok: false, error: 'Host não permitido.' }, origin)
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      void serveStatic(rawPathname, res)
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true }, origin)
    }

    const provided = extractToken(req, url)
    if (!provided || !constantTimeEquals(token, provided)) {
      return sendJson(res, 401, { ok: false, error: 'Token de sessão inválido ou ausente.' }, origin)
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      return handleSse(req, res, origin)
    }
    if (req.method === 'POST' && url.pathname === '/api/invoke') {
      void handleInvoke(req, res, origin)
      return
    }
    return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' }, origin)
  }

  return {
    token,
    clientCount() {
      return clients.size
    },
    broadcast(channel, ...args) {
      for (const client of clients.values()) {
        writeSse(client, 'message', { channel, args })
      }
    },
    start() {
      return new Promise((resolve, reject) => {
        if (server) {
          const addr = server.address()
          if (addr && typeof addr === 'object') {
            return resolve({ host, port: addr.port, url: `http://${host}:${addr.port}`, token })
          }
        }
        const instance = createServer(handleRequest)
        instance.once('error', reject)
        instance.listen(requestedPort, host, () => {
          server = instance
          const addr = instance.address()
          const port = addr && typeof addr === 'object' ? addr.port : requestedPort
          heartbeat = setInterval(() => {
            for (const client of clients.values()) {
              if (!client.closed && !client.response.writableEnded && !client.response.destroyed) {
                try { client.response.write(': ping\n\n') } catch { teardownClient(client) }
              }
            }
          }, HEARTBEAT_MS)
          heartbeat.unref?.()
          resolve({ host, port, url: `http://${host}:${port}`, token })
        })
      })
    },
    close() {
      return new Promise((resolve) => {
        if (heartbeat) {
          clearInterval(heartbeat)
          heartbeat = undefined
        }
        for (const client of [...clients.values()]) teardownClient(client)
        if (!server) return resolve()
        const current = server
        server = undefined
        current.close(() => resolve())
      })
    }
  }
}
