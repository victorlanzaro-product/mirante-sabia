import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createIpcHub, UnknownChannelError } from '../../src/main/ipc-hub'
import { createLocalServer, type LocalServer } from '../../src/main/local-server'

interface SseEvent {
  event: string
  data: unknown
}

async function openSse(url: string): Promise<{
  nextEvent: () => Promise<SseEvent>
  close: () => void
}> {
  const controller = new AbortController()
  const response = await fetch(url, { signal: controller.signal })
  if (!response.ok || !response.body) {
    throw new Error(`SSE falhou com status ${response.status}`)
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const queue: SseEvent[] = []
  const waiters: Array<(ev: SseEvent) => void> = []

  const pump = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let idx = buffer.indexOf('\n\n')
        while (idx !== -1) {
          const block = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 2)
          idx = buffer.indexOf('\n\n')
          let event = 'message'
          let dataRaw = ''
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim()
            else if (line.startsWith('data:')) dataRaw += line.slice(5).trim()
          }
          if (!dataRaw) continue
          const parsed: SseEvent = { event, data: JSON.parse(dataRaw) }
          const waiter = waiters.shift()
          if (waiter) waiter(parsed)
          else queue.push(parsed)
        }
      }
    } catch {
      /* abort esperado no close() */
    }
  }
  void pump()

  return {
    nextEvent() {
      const queued = queue.shift()
      if (queued) return Promise.resolve(queued)
      return new Promise((resolve) => waiters.push(resolve))
    },
    close() {
      controller.abort()
    }
  }
}

describe('IpcHub e servidor local HTTP/SSE (PR 1.1)', () => {
  const servers: LocalServer[] = []

  afterEach(async () => {
    while (servers.length) {
      await servers.pop()!.close()
    }
  })

  it('IpcHub espelha handlers no alvo secundário e bloqueia canais não registrados', async () => {
    const mirrored: string[] = []
    const hub = createIpcHub({
      handle: (channel) => { mirrored.push(channel) }
    })
    hub.handle('mirante:events:list', (_event, projectId) => [`ok:${String(projectId)}`])

    expect(mirrored).toEqual(['mirante:events:list'])
    expect(hub.has('mirante:events:list')).toBe(true)
    expect(hub.has('mirante:events:publish')).toBe(false)

    const result = await hub.invoke('mirante:events:list', { id: 1, send: () => undefined }, 'proj-1')
    expect(result).toEqual(['ok:proj-1'])

    await expect(
      hub.invoke('mirante:events:publish', { id: 1, send: () => undefined }, {})
    ).rejects.toBeInstanceOf(UnknownChannelError)
  })

  it('exige token de sessão e bloqueia origens externas', async () => {
    const hub = createIpcHub()
    hub.handle('mirante:workspace:current', () => '/tmp/workspace')
    const server = createLocalServer({ hub })
    servers.push(server)
    const addr = await server.start()

    const health = await fetch(`${addr.url}/api/health`)
    expect(health.status).toBe(200)
    expect(await health.json()).toEqual({ ok: true })

    const noToken = await fetch(`${addr.url}/api/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'mirante:workspace:current' })
    })
    expect(noToken.status).toBe(401)

    const wrongToken = await fetch(`${addr.url}/api/invoke`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer token-errado'
      },
      body: JSON.stringify({ channel: 'mirante:workspace:current' })
    })
    expect(wrongToken.status).toBe(401)

    const evilOrigin = await fetch(`${addr.url}/api/invoke`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        authorization: `Bearer ${addr.token}`
      },
      body: JSON.stringify({ channel: 'mirante:workspace:current' })
    })
    expect(evilOrigin.status).toBe(403)

    const forbiddenChannel = await fetch(`${addr.url}/api/invoke`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
        authorization: `Bearer ${addr.token}`
      },
      body: JSON.stringify({ channel: 'mirante:events:publish', args: [{}] })
    })
    expect(forbiddenChannel.status).toBe(404)
  })

  it('despacha comandos, entrega broadcast SSE e limpa assinaturas ao fechar cliente', async () => {
    const hub = createIpcHub()
    const destroyed = vi.fn()
    let emitToSubscriber: ((data: string) => void) | undefined

    hub.handle('mirante:commands:create-task', (_event, input: { title: string }) => ({ taskId: `task:${input.title}` }))
    hub.handle('mirante:terminal:subscribe', (event, sessionId: string) => {
      emitToSubscriber = (data: string) => event.sender.send('mirante:terminal:data', sessionId, data)
      event.sender.once?.('destroyed', destroyed)
      return true
    })

    const server = createLocalServer({ hub })
    servers.push(server)
    const addr = await server.start()

    const sse = await openSse(`${addr.url}/api/events?token=${encodeURIComponent(addr.token)}`)
    const ready = await sse.nextEvent()
    expect(ready.event).toBe('ready')
    const { clientId } = ready.data as { clientId: number }
    expect(typeof clientId).toBe('number')
    expect(server.clientCount()).toBe(1)

    const createRes = await fetch(`${addr.url}/api/invoke`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
        authorization: `Bearer ${addr.token}`
      },
      body: JSON.stringify({
        channel: 'mirante:commands:create-task',
        args: [{ title: 'demo' }],
        clientId
      })
    })
    expect(createRes.status).toBe(200)
    expect(await createRes.json()).toEqual({ ok: true, result: { taskId: 'task:demo' } })

    server.broadcast('mirante:event', { id: 'ev-1', type: 'task.created' })
    const broadcastEvent = await sse.nextEvent()
    expect(broadcastEvent).toEqual({
      event: 'message',
      data: { channel: 'mirante:event', args: [{ id: 'ev-1', type: 'task.created' }] }
    })

    const subRes = await fetch(`${addr.url}/api/invoke`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${addr.token}`
      },
      body: JSON.stringify({
        channel: 'mirante:terminal:subscribe',
        args: ['sess-42'],
        clientId
      })
    })
    expect(subRes.status).toBe(200)
    emitToSubscriber?.('hello terminal\r\n')
    const termEvent = await sse.nextEvent()
    expect(termEvent).toEqual({
      event: 'message',
      data: { channel: 'mirante:terminal:data', args: ['sess-42', 'hello terminal\r\n'] }
    })

    sse.close()
    await vi.waitFor(() => {
      expect(destroyed).toHaveBeenCalledTimes(1)
      expect(server.clientCount()).toBe(0)
    })
  })

  it('serve UI estática, faz fallback SPA para index.html e bloqueia path traversal', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-static-'))
    try {
      await writeFile(join(dir, 'index.html'), '<!doctype html><html><body>Mirante Web</body></html>')
      await writeFile(join(dir, 'app.js'), 'console.log("ok")')

      const hub = createIpcHub()
      const server = createLocalServer({ hub, staticDir: dir })
      servers.push(server)
      const addr = await server.start()

      const rootRes = await fetch(`${addr.url}/`)
      expect(rootRes.status).toBe(200)
      expect(rootRes.headers.get('content-type')).toContain('text/html')
      expect(rootRes.headers.get('referrer-policy')).toBe('no-referrer')
      expect(rootRes.headers.get('x-content-type-options')).toBe('nosniff')
      expect(rootRes.headers.get('x-frame-options')).toBe('DENY')
      expect(rootRes.headers.get('content-security-policy')).toContain("script-src 'self'")
      expect(rootRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
      expect(await rootRes.text()).toContain('Mirante Web')

      const requestStatus = (opts: { path: string; headers?: Record<string, string> }) => new Promise<number>((resolve, reject) => {
        const req = httpRequest({
          host: addr.host,
          port: addr.port,
          path: opts.path,
          method: 'GET',
          headers: opts.headers
        }, (res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        })
        req.on('error', reject)
        req.end()
      })
      // Host malformado é 400: o parse da URL continua isolado, mas o Host precisa ser um endereço válido de loopback.
      expect(await requestStatus({ path: '/api/health', headers: { host: 'invalid host:notaport' } })).toBe(400)
      expect(await requestStatus({ path: '/api/health', headers: { host: 'evil.example' } })).toBe(403)
      expect(await requestStatus({ path: 'http://[' })).toBe(400)
      expect(await requestStatus({ path: 'http://evil.example/api/health' })).toBe(403)

      const assetRes = await fetch(`${addr.url}/app.js`)
      expect(assetRes.status).toBe(200)
      expect(assetRes.headers.get('content-type')).toContain('text/javascript')
      expect(await assetRes.text()).toContain('console.log("ok")')

      const spaRes = await fetch(`${addr.url}/trabalho/projeto-1`)
      expect(spaRes.status).toBe(200)
      expect(await spaRes.text()).toContain('Mirante Web')

      const missingAsset = await fetch(`${addr.url}/nao-existe.js`)
      expect(missingAsset.status).toBe(404)

      const traversalStatus = await new Promise<number>((resolve, reject) => {
        const req = httpRequest({ host: addr.host, port: addr.port, path: '/../package.json', method: 'GET' }, (res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        })
        req.on('error', reject)
        req.end()
      })
      expect(traversalStatus).toBe(403)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
