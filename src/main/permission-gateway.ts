import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import type { Id } from '../shared/domain'

export interface PermissionAsk { runId: Id; tool: string; input: Record<string, unknown> }
export type PermissionAnswer = { behavior: 'allow' } | { behavior: 'deny'; message: string }
const denied: PermissionAnswer = { behavior: 'deny', message: 'Pedido de permissão interrompido.' }

export function createPermissionGateway(options: { ask(ask: PermissionAsk, signal: AbortSignal): Promise<PermissionAnswer> }) {
  const sessions = new Map<string, { token: string; active: Set<AbortController> }>()
  const server = createServer(async (req, res) => {
    const fail = (status: number) => { res.writeHead(status, { Connection: 'close' }).end() }
    if (req.method !== 'POST') return fail(405)
    const runId = req.url?.slice(1) ?? ''
    const session = sessions.get(runId)
    const auth = Buffer.from(req.headers.authorization ?? '')
    const expected = Buffer.from('Bearer ' + session?.token)
    if (!session || auth.length !== expected.length || !timingSafeEqual(auth, expected)) return fail(403)
    const controller = new AbortController()
    const { signal } = controller
    session.active.add(controller)
    res.once('close', () => controller.abort())
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > 256 * 1024) return fail(413)
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString())
      if (!body || typeof body.tool_name !== 'string' || !body.tool_name || !body.tool_input ||
          typeof body.tool_input !== 'object' || Array.isArray(body.tool_input)) return fail(400)
      let decision = denied
      if (!signal.aborted) {
        const abort = new Promise<PermissionAnswer>(resolve => signal.addEventListener('abort', () => resolve(denied), { once: true }))
        try {
          decision = await Promise.race([abort, options.ask({ runId, tool: body.tool_name, input: body.tool_input }, signal)])
        } catch { decision = denied }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: signal.aborted ? denied : decision } }))
    } catch { fail(400) } finally { session.active.delete(controller) }
  })
  const ready = new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  function close(runId: string) {
    const session = sessions.get(runId)
    sessions.delete(runId)
    session?.active.forEach(controller => controller.abort())
  }
  return {
    ready, close,
    open(runId: string) {
      const address = server.address()
      if (!address || typeof address === 'string' || !/^[\w-]+$/.test(runId)) throw Error('Execução indisponível.')
      close(runId)
      const token = 'mirante_hook_' + randomBytes(32).toString('hex')
      sessions.set(runId, { token, active: new Set() })
      return { token, url: 'http://127.0.0.1:' + address.port + '/' + runId }
    },
    async shutdown() {
      for (const id of sessions.keys()) close(id)
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() })
    }
  }
}
