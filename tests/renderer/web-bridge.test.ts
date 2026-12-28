import { afterEach, describe, expect, it, vi } from 'vitest'
import { createIpcHub } from '../../src/main/ipc-hub'
import { createLocalServer, type LocalServer } from '../../src/main/local-server'
import { createWebMiranteBridge, resolveWebServerConfig, type EventSourceLike } from '../../src/renderer/src/web-bridge'
import type { DomainEvent } from '../../src/shared/domain'

function createFetchEventSource(url: string): EventSourceLike {
  const controller = new AbortController()
  const listeners = new Map<string, Set<(event: { data: string }) => void>>()

  const emit = (type: string, data: string) => {
    for (const listener of listeners.get(type) ?? []) listener({ data })
  }

  void (async () => {
    try {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok || !response.body) return
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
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
          if (dataRaw) emit(event, dataRaw)
        }
      }
    } catch {
      /* abort esperado no close() */
    }
  })()

  return {
    addEventListener(type, listener) {
      let set = listeners.get(type)
      if (!set) {
        set = new Set()
        listeners.set(type, set)
      }
      set.add(listener)
    },
    close() {
      controller.abort()
    }
  }
}

describe('WebMiranteBridge (PR 1.2)', () => {
  const servers: LocalServer[] = []

  afterEach(async () => {
    while (servers.length) {
      await servers.pop()!.close()
    }
  })

  it('resolveWebServerConfig respeita modo demo, limpa token da URL e bloqueia servidor externo', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) }
    }
    const replaceUrl = vi.fn()

    expect(resolveWebServerConfig({ search: '?demo=ipe&token=abc', pathname: '/', hash: '' }, storage, replaceUrl)).toBeNull()
    expect(resolveWebServerConfig({ search: '?token=abc&server=https://evil.example', pathname: '/', hash: '' }, storage, replaceUrl)).toBeNull()

    const config = resolveWebServerConfig(
      { search: '?token=segredo-123&server=http://127.0.0.1:4321/&foo=bar', pathname: '/app', hash: '#/trabalho' },
      storage,
      replaceUrl
    )
    expect(config).toEqual({ baseUrl: 'http://127.0.0.1:4321', token: 'segredo-123' })
    expect(replaceUrl).toHaveBeenCalledWith('/app?foo=bar#/trabalho')

    const restored = resolveWebServerConfig({ search: '', pathname: '/app', hash: '' }, storage, replaceUrl)
    expect(restored).toEqual({ baseUrl: 'http://127.0.0.1:4321', token: 'segredo-123' })
  })

  it('integra WebMiranteBridge com LocalServer real para comandos, eventos e terminal SSE', async () => {
    const hub = createIpcHub()
    const destroyed = vi.fn()
    let pushTerminal: ((data: string) => void) | undefined

    const sampleEvent: DomainEvent = {
      id: 'ev-web-1',
      type: 'task.created',
      projectId: 'proj-web',
      actorId: 'operator',
      payload: { title: 'Testar web' },
      occurredAt: '2026-12-28T15:00:00.000Z'
    }

    hub.handle('mirante:events:list', () => [sampleEvent])
    hub.handle('mirante:commands:create-task', (_event, input: { title: string }) => {
      if (!input.title.trim()) throw new Error('Título obrigatório')
      return { taskId: `t:${input.title}` }
    })
    hub.handle('mirante:terminal:subscribe', (event, sessionId: string) => {
      pushTerminal = (data: string) => event.sender.send('mirante:terminal:data', sessionId, data)
      event.sender.once?.('destroyed', destroyed)
      return true
    })

    const server = createLocalServer({ hub })
    servers.push(server)
    const addr = await server.start()

    const handle = createWebMiranteBridge({
      baseUrl: addr.url,
      token: addr.token,
      createEventSource: createFetchEventSource
    })

    try {
      const listed = await handle.bridge.events.list()
      expect(listed).toEqual([sampleEvent])

      const created = await handle.bridge.commands.createTask({
        title: 'Missão Web',
        objective: 'Validar ponte',
        acceptanceCriteria: ['Funciona no navegador']
      })
      expect(created).toEqual({ taskId: 't:Missão Web' })

      await expect(
        handle.bridge.commands.createTask({ title: '  ', objective: 'Erro', acceptanceCriteria: [] })
      ).rejects.toThrow('Título obrigatório')

      const receivedEvents: DomainEvent[] = []
      const offEvent = handle.bridge.events.subscribe((ev) => receivedEvents.push(ev))
      await vi.waitFor(() => expect(server.clientCount()).toBe(1))
      server.broadcast('mirante:event', sampleEvent)
      await vi.waitFor(() => expect(receivedEvents).toEqual([sampleEvent]))
      offEvent()

      const terminalChunks: string[] = []
      const offTerm = handle.bridge.terminal.subscribe('sess-99', (data) => terminalChunks.push(data))
      await vi.waitFor(() => expect(pushTerminal).toBeDefined())
      pushTerminal?.('ok-no-navegador\r\n')
      await vi.waitFor(() => expect(terminalChunks).toEqual(['ok-no-navegador\r\n']))
      offTerm()
    } finally {
      handle.dispose()
    }

    await vi.waitFor(() => {
      expect(destroyed).toHaveBeenCalledTimes(1)
      expect(server.clientCount()).toBe(0)
    })
  })
})
