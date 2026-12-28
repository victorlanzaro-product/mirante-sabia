import type { MiranteBridge } from '../../shared/bridge'

export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { data: string }) => void): void
  close(): void
}

export interface WebServerConfig {
  baseUrl: string
  token: string
}

export interface WebMiranteBridgeOptions extends WebServerConfig {
  fetchImpl?: typeof fetch
  createEventSource?: (url: string) => EventSourceLike
}

export interface WebMiranteBridgeHandle {
  bridge: MiranteBridge
  dispose(): void
}

const STORAGE_KEY = 'mirante:web-server'

function normalizeBaseUrl(raw: string): string {
  return raw.replace(/\/+$/, '')
}

function isLoopbackBaseUrl(raw: string): boolean {
  if (!raw) return true
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
  } catch {
    return false
  }
}

export function createWebMiranteBridge(options: WebMiranteBridgeOptions): WebMiranteBridgeHandle {
  const baseUrl = normalizeBaseUrl(options.baseUrl)
  const token = options.token
  const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const makeEventSource = options.createEventSource ?? ((url: string) => new EventSource(url) as unknown as EventSourceLike)

  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  let clientId: number | undefined
  let source: EventSourceLike | undefined
  let disposed = false
  let readyPromise: Promise<number | undefined> | undefined

  const ensureStream = (): Promise<number | undefined> => {
    if (readyPromise) return readyPromise
    if (disposed) return Promise.resolve(undefined)
    readyPromise = new Promise<number | undefined>((resolve) => {
      let settled = false
      const settle = (id: number | undefined) => {
        if (settled) return
        settled = true
        resolve(id)
      }
      const streamUrl = `${baseUrl}/api/events?token=${encodeURIComponent(token)}`
      source = makeEventSource(streamUrl)
      source.addEventListener('ready', (event) => {
        try {
          const parsed = JSON.parse(event.data) as { clientId?: unknown }
          if (typeof parsed.clientId === 'number') {
            clientId = parsed.clientId
            settle(clientId)
            return
          }
        } catch { /* payload inválido */ }
        settle(undefined)
      })
      source.addEventListener('message', (event) => {
        try {
          const parsed = JSON.parse(event.data) as { channel?: unknown; args?: unknown }
          if (typeof parsed.channel !== 'string' || !Array.isArray(parsed.args)) return
          const channelListeners = listeners.get(parsed.channel)
          if (!channelListeners) return
          for (const listener of [...channelListeners]) {
            listener(...parsed.args)
          }
        } catch { /* ignora frame malformado */ }
      })
      // Evita travar indefinidamente se o servidor não responder ao handshake SSE.
      setTimeout(() => settle(clientId), 2_000)
    })
    return readyPromise
  }

  const on = (channel: string, listener: (...args: unknown[]) => void): (() => void) => {
    void ensureStream()
    let set = listeners.get(channel)
    if (!set) {
      set = new Set()
      listeners.set(channel, set)
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
      if (set && set.size === 0) listeners.delete(channel)
    }
  }

  const invoke = async <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => {
    if (channel === 'mirante:terminal:subscribe') {
      await ensureStream()
    }
    const response = await fetchFn(`${baseUrl}/api/invoke`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        channel,
        args,
        ...(clientId !== undefined ? { clientId } : {})
      })
    })
    const payload = await response.json().catch(() => ({ ok: false, error: `Falha HTTP ${response.status}` })) as {
      ok?: boolean
      result?: T
      error?: string
    }
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || `Falha ao invocar ${channel} (${response.status})`)
    }
    return payload.result as T
  }

  const bridge: MiranteBridge = {
    events: {
      list: (projectId) => invoke('mirante:events:list', projectId),
      subscribe: (listener) => on('mirante:event', (domainEvent) => listener(domainEvent as Parameters<typeof listener>[0]))
    },
    commands: {
      bootstrap: () => invoke('mirante:commands:bootstrap'),
      configureProject: (input) => invoke('mirante:commands:configure-project', input),
      selectCodexPersonalProfile: (projectId) => invoke('mirante:commands:select-codex-personal', projectId),
      decidePermission: (input) => invoke('mirante:commands:decide-permission', input),
      removeAllowedCommand: (input) => invoke('mirante:commands:remove-allowed-command', input),
      openPullRequestPage: ({ executionId }) => invoke('mirante:shell:open-pull-request', { executionId }),
      listEditors: () => invoke('mirante:commands:list-editors'),
      openFolder: (input) => invoke('mirante:commands:open-folder', input),
      previewPullRequest: (input) => invoke('mirante:commands:preview-pull-request', input),
      openPullRequest: (input) => invoke('mirante:commands:open-pull-request', input),
      refreshPullRequest: (input) => invoke('mirante:commands:refresh-pull-request', input),
      startCiFix: (input) => invoke('mirante:runtime:start-ci-fix', input),
      setProjectModels: (input) => invoke('mirante:commands:set-project-models', input),
      setVerificationCommand: (command, projectId) => invoke('mirante:commands:set-verification-command', command, projectId),
      selectRuntimePersonalProfile: (provider, projectId) => invoke('mirante:commands:select-runtime-personal', provider, projectId),
      setAgentRuntime: (input) => invoke('mirante:commands:set-agent-runtime', input),
      configureAgent: (input) => invoke('mirante:commands:configure-agent', input),
      createAgent: (input) => invoke('mirante:commands:create-agent', input),
      prepareProject: (input) => invoke('mirante:commands:prepare-project', input),
      createConnection: (input) => invoke('mirante:commands:create-connection', input),
      createTask: (input) => invoke('mirante:commands:create-task', input),
      startQuickTask: (input) => invoke('mirante:runtime:start-quick', input),
      retryAfterLimit: (input) => invoke('mirante:runtime:retry-after-limit', input),
      sendMessage: (input) => invoke('mirante:commands:send-message', input),
      shareContext: (input) => invoke('mirante:commands:share-context', input),
      submitReview: (input) => invoke('mirante:commands:submit-review', input),
      decideApproval: (input) => invoke('mirante:commands:decide-approval', input),
      previewIntegration: (input) => invoke('mirante:commands:preview-integration', input),
      integrateExecution: (input) => invoke('mirante:commands:integrate-execution', input),
      decidePlan: (input) => invoke('mirante:commands:decide-plan', input),
      editPlan: (input) => invoke('mirante:commands:edit-plan', input),
      issueAgentInstruction: (input) => invoke('mirante:commands:issue-agent-instruction', input),
      compactMemory: (taskId, projectId) => invoke('mirante:commands:compact-memory', taskId, projectId),
      configurePolicy: (rules, limits, projectId) => invoke('mirante:commands:configure-policy', rules, limits, projectId),
      exportAudit: (projectId) => invoke('mirante:commands:export-audit', projectId),
      getWorktreeSettings: (projectId) => invoke('mirante:commands:get-worktree-settings', projectId),
      saveWorktreeInclude: (entries, projectId) => invoke('mirante:commands:save-worktree-include', entries, projectId),
      cleanupWorktrees: (projectId) => invoke('mirante:commands:cleanup-worktrees', projectId),
      listWorkFolders: (input) => invoke('mirante:commands:list-work-folders', input),
      removeWorkFolder: (input) => invoke('mirante:commands:remove-work-folder', input),
      getNotificationPreferences: () => invoke('mirante:commands:get-notification-preferences'),
      setNotificationPreferences: (patch) => invoke('mirante:commands:set-notification-preferences', patch),
      getApiKeyStatus: () => invoke('mirante:commands:get-api-key-status'),
      configureApiKey: (input) => invoke('mirante:commands:configure-api-key', input),
      clearApiKey: () => invoke('mirante:commands:clear-api-key'),
      testApiKey: () => invoke('mirante:commands:test-api-key')
    },
    projects: {
      list: () => invoke('mirante:projects:list'),
      choose: () => invoke('mirante:projects:choose'),
      resume: (id) => invoke('mirante:projects:resume', id),
      close: (id) => invoke('mirante:projects:close', id),
      inspect: () => invoke('mirante:projects:inspect'),
      chooseCloneParent: () => invoke('mirante:projects:choose-clone-parent'),
      startClone: (input) => invoke('mirante:projects:start-clone', input),
      cancelClone: (input) => invoke('mirante:projects:cancel-clone', input),
      onCloneProgress: (listener) => on('mirante:projects:clone-progress', (progress) => listener(progress as Parameters<typeof listener>[0])),
      onChanged: (listener) => on('mirante:projects:changed', () => listener())
    },
    workspace: {
      choose: (projectId) => invoke('mirante:workspace:choose', projectId),
      current: () => invoke('mirante:workspace:current')
    },
    terminal: {
      worktrees: () => invoke('mirante:terminal:worktrees'),
      open: (input) => invoke('mirante:terminal:open', input),
      sessions: () => invoke('mirante:terminal:sessions'),
      canContinue: (executionId) => invoke('mirante:terminal:can-continue', executionId),
      input: (input) => invoke('mirante:terminal:input', input),
      resize: (sessionId, cols, rows) => invoke('mirante:terminal:resize', sessionId, cols, rows),
      close: (sessionId) => invoke('mirante:terminal:close', sessionId),
      status: (sessionId) => invoke('mirante:terminal:status', sessionId),
      subscribe: (sessionId, listener) => {
        const off = on('mirante:terminal:data', (id, data) => {
          if (id === sessionId && typeof data === 'string') listener(data)
        })
        void invoke('mirante:terminal:subscribe', sessionId).catch(() => undefined)
        return off
      }
    },
    chat: {
      send: (input) => invoke('mirante:chat:send', input),
      retry: (projectId) => invoke('mirante:chat:retry', projectId),
      stop: (projectId) => invoke('mirante:chat:stop', projectId),
      current: (projectId) => invoke('mirante:chat:current', projectId),
      onEvent: (listener) => on('mirante:chat:event', (chatEvent) => listener(chatEvent as Parameters<typeof listener>[0]))
    },
    tools: {
      detect: () => invoke('mirante:runtime:detect-tools'),
      recheck: () => invoke('mirante:runtime:recheck-tools')
    },
    privacy: {
      deleteHistory: (projectId) => invoke('mirante:privacy:delete-history', projectId),
      oldCopies: () => invoke('mirante:privacy:old-copies'),
      openDataFolder: () => invoke('mirante:privacy:open-data-folder'),
      openRules: (provider) => invoke('mirante:privacy:open-rules', provider)
    },
    feedback: {
      prepare: (input) => invoke('mirante:feedback:prepare', input),
      open: (id) => invoke('mirante:feedback:open', id)
    },
    codex: {
      available: () => invoke('mirante:runtime:available'),
      availability: () => invoke('mirante:runtime:availability'),
      providers: () => invoke('mirante:runtime:providers'),
      start: (taskId, prompt) => invoke('mirante:runtime:start', taskId, prompt),
      resume: (taskId) => invoke('mirante:runtime:resume', taskId),
      consult: (taskId, agentIds) => invoke('mirante:runtime:consult', taskId, agentIds),
      startBatch: (items) => invoke('mirante:runtime:start-batch', items),
      proposePlan: (goal) => invoke('mirante:runtime:propose-plan', goal),
      startPlan: (planId) => invoke('mirante:runtime:start-plan', planId),
      run: (taskId, prompt) => invoke('mirante:runtime:run', taskId, prompt),
      cancel: (runId) => invoke('mirante:runtime:cancel', runId)
    }
  }

  return {
    bridge,
    dispose() {
      disposed = true
      source?.close()
      source = undefined
      listeners.clear()
    }
  }
}

interface GlobalWithServer extends Window {
  __MIRANTE_SERVER__?: Partial<WebServerConfig>
}

export function resolveWebServerConfig(
  locationLike: Pick<Location, 'search' | 'pathname' | 'hash'>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
  replaceUrl?: (nextUrl: string) => void,
  injected?: Partial<WebServerConfig>
): WebServerConfig | null {
  const params = new URLSearchParams(locationLike.search)
  if (params.has('demo')) return null

  if (injected?.token && typeof injected.token === 'string') {
    const baseUrl = typeof injected.baseUrl === 'string' ? normalizeBaseUrl(injected.baseUrl) : ''
    if (isLoopbackBaseUrl(baseUrl)) return { baseUrl, token: injected.token }
  }

  const queryToken = params.get('token')?.trim()
  if (queryToken) {
    const queryServer = params.get('server')?.trim() ?? ''
    const baseUrl = normalizeBaseUrl(queryServer)
    if (!isLoopbackBaseUrl(baseUrl)) return null
    const config: WebServerConfig = { baseUrl, token: queryToken }
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(config)) } catch { /* storage indisponível */ }
    params.delete('token')
    params.delete('server')
    const nextSearch = params.toString()
    replaceUrl?.(`${locationLike.pathname}${nextSearch ? `?${nextSearch}` : ''}${locationLike.hash}`)
    return config
  }

  try {
    const saved = storage?.getItem(STORAGE_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<WebServerConfig>
      if (typeof parsed.token === 'string' && parsed.token.trim()) {
        const baseUrl = typeof parsed.baseUrl === 'string' ? normalizeBaseUrl(parsed.baseUrl) : ''
        if (isLoopbackBaseUrl(baseUrl)) return { baseUrl, token: parsed.token }
      }
    }
  } catch { /* ignora JSON inválido */ }

  return null
}

export function installWebMiranteBridgeIfConfigured(): boolean {
  if (typeof window === 'undefined' || window.mirante) return false
  const win = window as GlobalWithServer
  const config = resolveWebServerConfig(
    window.location,
    window.sessionStorage,
    (nextUrl) => window.history.replaceState(null, '', nextUrl),
    win.__MIRANTE_SERVER__
  )
  if (!config) return false
  const handle = createWebMiranteBridge(config)
  window.mirante = handle.bridge
  window.addEventListener('beforeunload', () => handle.dispose(), { once: true })
  return true
}
