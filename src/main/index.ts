/// <reference types="electron-vite/node" />
import { createGitHub } from './github'
import { createPullRequestService } from './pull-request-service'
import { createPermissionGateway } from './permission-gateway'
import { createPermissionRequests } from './permission-requests'
import { app, clipboard, shell, BrowserWindow, dialog, ipcMain, nativeImage, Notification, powerSaveBlocker, safeStorage, session } from 'electron'
import iconPath from '../brand/sabia-512.png?asset'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import { registerEventService } from './event-service'
import { createFeedbackService } from './feedback-service'
import { registerPrivacyIpc } from './privacy-ipc'
import { createProjectOrchestrators, registerOrchestrationIpc, type ProjectOrchestrators } from './orchestration-service'
import { bootstrapProject, registerCommandService } from './command-service'
import { registerPrepareProjectIpc } from './prepare-project'
import { closeInterrupted, registerTerminalService, reportClaudeStatus } from './terminal/terminal-service'
import { LEGACY_PROJECT_ID } from '../shared/domain'
import { projectEvents } from '../core/projector'
import type { EventBus } from '../core/event-bus'
import { fallbackToLegacy, getActiveProjectId, ipcScoped, ipcProjectId, knownProjectIds, loadProjectRegistry, onActiveProjectChange } from './active-project'
import { hydrateUserPath, refreshUserPath } from './executables'
import { detectTools, registerToolDetectionIpc, resolveInstalledTool } from './tool-detection'
import { createProjectService, ensureDefaultSquad, registerProjectIpc } from './project-service'
import { createProjectCloneService, registerProjectCloneIpc } from './project-clone'
import { createAttentionNotifier } from './attention-notifier'
import { pendingRequests } from './project-summary'
import { ptyShellFactory } from './terminal/pty-shell'
import { configureWorktreeRoot } from './git-workspace'
import { createWorkspaceCleanup } from './workspace-cleanup'
import { getNotificationPreferences, loadNotificationPreferences, onNotificationPreferencesChange } from './preferences-store'
import type { TerminalSessions } from './terminal/terminal-sessions'
import { mkdir } from 'node:fs/promises'
import { createMiranteChatService, MIRANTE_CHAT_CHANNELS, registerMiranteChatIpc, type MiranteChatService } from './mirante-chat-service'
import { createOpenFolderService, folderForScope } from './open-folder'
import { createPullRequestMonitor, subscribePullRequestMonitorEvents } from './pull-request-monitor'
import { agentsWorking, countProjectWork, createKeepAwake, nextSessionExpiry, registerKeepAwakeShutdown } from './keep-awake'
import { createIpcHub } from './ipc-hub'
import { createLocalServer, type LocalServer } from './local-server'
import { isAllowedAppNavigation, isAllowedSessionPermission, rendererDevOrigin, windowOpenAction } from './electron-security'
import { clearApiKeyConfig, getApiKeyConfig, getApiKeyPublicStatus, loadSecretStore, saveApiKeyConfig } from './secret-store'
import { OpenAiCompatibleAdapter } from '../runtimes/openai/runtime'

let gateway: ReturnType<typeof createPermissionGateway> | undefined
let orchestrators: ProjectOrchestrators | undefined
let shuttingDown = false
let terminalSessions: TerminalSessions | undefined
let miranteChat: MiranteChatService | undefined
let pullRequestMonitor: ReturnType<typeof createPullRequestMonitor> | undefined
let keepAwakeManager: ReturnType<typeof createKeepAwake> | undefined
let lastAgentsWorking = false
let keepAwakeShuttingDown = false
let keepAwakeRefreshTimer: NodeJS.Timeout | undefined
let keepAwakeExpiryTimer: NodeJS.Timeout | undefined
let scheduleKeepAwakeRefresh: () => void = () => {}
let projectClone: ReturnType<typeof createProjectCloneService> | undefined
let localServer: LocalServer | undefined

const refreshProjectStrip = () => {
  BrowserWindow.getAllWindows().forEach((window) => window.webContents.send('mirante:projects:changed'))
  localServer?.broadcast('mirante:projects:changed')
}

/** Avisa a faixa de projetos quando algo muda em qualquer projeto; agrupa rajadas de eventos. */
function notifyProjectChanges(bus: { subscribe(listener: () => void): unknown }) {
  let timer: NodeJS.Timeout | undefined
  bus.subscribe(() => {
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      refreshProjectStrip()
    }, 400)
  })
}

/**
 * Aviso do sistema quando surge pedido novo em qualquer projeto aberto e você não está olhando para ele.
 * Clicar traz a janela e abre o projeto. O ícone do Dock mostra o total de pedidos.
 */
function startAttentionNotifications(bus: EventBus, focusProject: (projectId: string) => Promise<unknown>, onPreferencesChange?: () => void) {
  const openIds = () => [...new Set([LEGACY_PROJECT_ID, ...knownProjectIds()])]
  let lastBadgeCount = 0
  const applyBadge = (count: number) => {
    lastBadgeCount = count
    app.setBadgeCount(getNotificationPreferences().showBadge ? count : 0)
  }
  onNotificationPreferencesChange(() => {
    app.setBadgeCount(getNotificationPreferences().showBadge ? lastBadgeCount : 0)
    onPreferencesChange?.()
  })
  return createAttentionNotifier({
    subscribe: (listener) => bus.subscribe(listener),
    projectIds: openIds,
    projectName: async (id) => projectEvents(await bus.list(id)).projects[id]?.name,
    requests: async (id) => pendingRequests(id, await bus.list(id), Date.now()),
    isWatching: (id) => id === getActiveProjectId() && Boolean(BrowserWindow.getFocusedWindow()),
    setBadge: applyBadge,
    notify: ({ projectId, title, body }) => {
      const prefs = getNotificationPreferences()
      if (!prefs.enabled || prefs.mutedProjectIds.includes(projectId)) return
      if (!Notification.isSupported()) return
      const notice = new Notification({ title, body })
      notice.on('click', () => {
        const window = BrowserWindow.getAllWindows()[0]
        if (!window) return
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
        if (projectId === getActiveProjectId()) return
        void focusProject(projectId).then(() => window.webContents.reload()).catch(() => undefined)
      })
      notice.show()
    }
  })
}

const createWindow = () => {
  const icon = nativeImage.createFromPath(iconPath)
  const validIcon = icon.getSize().width === 512 && icon.getSize().height === 512
  if (validIcon) app.dock?.setIcon(icon)
  const rendererIndexPath = join(__dirname, '../renderer/index.html')
  const rendererIndexPathname = pathToFileURL(rendererIndexPath).pathname
  const allowedDevOrigin = rendererDevOrigin(is.dev, process.env.ELECTRON_RENDERER_URL)
  const window = new BrowserWindow({
    icon: validIcon ? icon : undefined,
    width: 1440, height: 900, minWidth: 980, minHeight: 680,
    backgroundColor: '#10182B',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  window.webContents.setWindowOpenHandler(() => windowOpenAction())
  window.webContents.on('will-attach-webview', (event) => { event.preventDefault() })
  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedAppNavigation(targetUrl, { allowedDevOrigin, rendererIndexPathname })) event.preventDefault()
  })
  window.on('focus', () => pullRequestMonitor?.nudge())
  if (is.dev && process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(rendererIndexPath)
}

app.whenReady().then(async () => {
  const allowedDevOrigin = rendererDevOrigin(is.dev, process.env.ELECTRON_RENDERER_URL)
  const rendererIndexPathname = pathToFileURL(join(__dirname, '../renderer/index.html')).pathname
  const permissionOptions = { allowedDevOrigin, rendererIndexPathname }
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details.requestingUrl || webContents?.getURL()
    callback(isAllowedSessionPermission(permission, requestingUrl, permissionOptions))
  })
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    // `file://` sozinho não identifica o HTML do renderer; prefira a URL completa.
    const requestingUrl = details.requestingUrl || webContents?.getURL() || requestingOrigin
    return isAllowedSessionPermission(permission, requestingUrl, permissionOptions)
  })
  hydrateUserPath()
  await loadProjectRegistry(join(app.getPath('userData'), 'projects.json'))
  await loadNotificationPreferences(join(app.getPath('userData'), 'preferences.json'))
  await loadSecretStore(join(app.getPath('userData'), 'api-provider.json'), safeStorage)
  // Áreas isoladas fora da pasta temporária: o sistema não apaga uma entrega ainda não integrada.
  configureWorktreeRoot(join(app.getPath('userData'), 'tarefas'))
  const ipcHub = createIpcHub(ipcMain)
  const eventBus = await registerEventService(app.getPath('userData'), {
    ipc: ipcHub,
    broadcast: (event) => localServer?.broadcast('mirante:event', event)
  })
  const workspaceCleanup = createWorkspaceCleanup(eventBus, {
    hasRunningTerminalSessionInFolder: (folder) => terminalSessions?.hasRunningSessionInFolder(folder) ?? false,
    trashWorkspace: (workspace) => shell.trashItem(workspace.path)
  })
  eventBus.subscribe((event) => {
    if (event.type === 'execution.integrated') void workspaceCleanup.sweep(event.projectId).catch(() => undefined)
  })
  // Ativo persistido que sumiu do event log volta ao legado (a tarefa inicial nunca se perde).
  if (getActiveProjectId() !== LEGACY_PROJECT_ID && !projectEvents(await eventBus.list(getActiveProjectId())).projects[getActiveProjectId()]) fallbackToLegacy()
  // Projeto que já abre ativo e foi criado antes do squad padrão também ganha Mirante, Dev e Reviewer.
  // Dados vazios: o projeto inicial precisa existir antes de qualquer tela pedir a lista de projetos.
  await bootstrapProject(eventBus)
  await ensureDefaultSquad(eventBus, getActiveProjectId())
  const permissions = createPermissionRequests(eventBus)
  gateway = createPermissionGateway({ ...permissions, onStatus: (sessionId, body) => {
    const projectId = terminalSessions?.projectForSession(sessionId)
    if (terminalSessions && projectId) reportClaudeStatus(terminalSessions, projectId, sessionId, body)
  } })
  await gateway.ready
  registerCommandService(eventBus, permissions, workspaceCleanup, ipcHub)
  const folders = createOpenFolderService({
    resolveFolder: async ({ projectId: rawProjectId, executionId }) => {
      const projectId = ipcProjectId(rawProjectId)
      const state = projectEvents(await eventBus.list(projectId))
      return folderForScope({ projectId, executionId }, projectId, state)
    },
    openPath: (path) => shell.openPath(path)
  })
  ipcHub.handle('mirante:commands:list-editors', () => folders.listEditors())
  ipcHub.handle('mirante:commands:open-folder', (_event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Pedido para abrir pasta inválido.')
    const scoped = ipcScoped(input as { projectId?: unknown })
    return folders.open({ ...(input as Record<string, unknown>), projectId: scoped.projectId })
  })
  ipcHub.handle('mirante:shell:open-pull-request', async (_, { executionId }: { executionId: string }) => {
    const projectId = ipcProjectId(undefined)
    const address = projectEvents(await eventBus.list(projectId)).executions[executionId]?.pullRequest?.url
    if (!address) throw Error('PR não encontrado.')
    const url = new URL(address)
    if (url.protocol !== 'https:' || url.host !== 'github.com' || url.username || url.password ||
        !/^\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url.pathname)) throw Error('Endereço do PR inválido.')
    await shell.openExternal(url.href)
  })
  const prs = createPullRequestService(eventBus, createGitHub())
  pullRequestMonitor = createPullRequestMonitor({
    list: async () => {
      const items = []
      for (const projectId of [...new Set([LEGACY_PROJECT_ID, ...knownProjectIds(), getActiveProjectId()])]) {
        try { items.push(...await prs.listOpenPullRequests(projectId)) } catch { /* projeto removido durante a leitura */ }
      }
      return items
    },
    check: (item) => prs.checkPullRequest(item)
  })
  subscribePullRequestMonitorEvents(eventBus, pullRequestMonitor)
  pullRequestMonitor.start()
  ipcHub.handle('mirante:commands:preview-pull-request', (_, input) => prs.previewPullRequest(ipcScoped(input)))
  ipcHub.handle('mirante:commands:open-pull-request', (_, input) => prs.openPullRequest(ipcScoped(input)))
  ipcHub.handle('mirante:commands:refresh-pull-request', (_, input) => prs.refreshPullRequest(ipcScoped(input)))
  ipcHub.handle('mirante:commands:get-api-key-status', () => getApiKeyPublicStatus())
  ipcHub.handle('mirante:commands:configure-api-key', async (_event, input: { baseUrl?: string; model?: string; apiKey: string }) => saveApiKeyConfig(input))
  ipcHub.handle('mirante:commands:clear-api-key', () => clearApiKeyConfig())
  ipcHub.handle('mirante:commands:test-api-key', () => new OpenAiCompatibleAdapter({ cwd: process.cwd(), getConfig: getApiKeyConfig }).checkAvailability())
  registerPrepareProjectIpc(eventBus, ipcHub)
  registerToolDetectionIpc(ipcHub, { refreshPath: refreshUserPath })
  // Um orquestrador por projeto aberto: execuções seguem rodando quando você troca de projeto.
  const pool = createProjectOrchestrators(eventBus, process.cwd(), undefined, {
    permissions, gateway,
    prepareCiFix: prs.prepareCiFix,
    hasRunningTerminalSessionForExecution: (executionId) => terminalSessions?.hasRunningSessionForExecution(executionId) ?? false
  })
  orchestrators = pool
  const openProjects = [...new Set([LEGACY_PROJECT_ID, ...knownProjectIds(), getActiveProjectId()])]
  for (const id of openProjects) pool.forProject(id)
  onActiveProjectChange((id) => { pool.forProject(id); void workspaceCleanup.sweep(id).catch(() => undefined); scheduleKeepAwakeRefresh() })
  registerOrchestrationIpc(() => pool.focused(), ipcHub)
  // Conversa com o Mirante: somente leitura; sem projeto, numa pasta vazia do próprio app.
  const chat = createMiranteChatService({
    bus: eventBus,
    neutralDir: async () => {
      const dir = join(app.getPath('userData'), 'conversa-do-mirante')
      await mkdir(dir, { recursive: true })
      return dir
    },
    detectTools: () => detectTools({ refreshPath: refreshUserPath }),
    notify: (event) => {
      if (event.projectId !== getActiveProjectId()) return
      BrowserWindow.getAllWindows().forEach((window) => window.webContents.send(MIRANTE_CHAT_CHANNELS.event, event))
      localServer?.broadcast(MIRANTE_CHAT_CHANNELS.event, event)
    }
  })
  miranteChat = chat
  registerMiranteChatIpc(ipcHub, chat, ipcProjectId)
  notifyProjectChanges(eventBus)
  const terminal = registerTerminalService({ bus: eventBus, projectId: getActiveProjectId, workspace: () => pool.focused().currentWorkspace(), spawn: ptyShellFactory, ipc: ipcHub, resolveAgentExecutable: (agent) => resolveInstalledTool(agent), statusGateway: gateway })
  terminalSessions = terminal.sessions
  await terminal.ready
  for (const id of [LEGACY_PROJECT_ID, ...knownProjectIds()]) if (id !== getActiveProjectId()) await closeInterrupted(eventBus, id)
  keepAwakeShuttingDown = false
  keepAwakeManager = createKeepAwake({
    blocker: {
      start: (type) => powerSaveBlocker.start(type),
      stop: (id) => powerSaveBlocker.stop(id),
      isStarted: (id) => powerSaveBlocker.isStarted(id)
    },
    enabled: () => getNotificationPreferences().keepAwake !== false,
    warn: (message) => console.warn(message)
  })
  let refreshingKeepAwake = false
  let refreshAgain = false
  const refreshKeepAwake = async () => {
    if (keepAwakeShuttingDown) return
    if (refreshingKeepAwake) { refreshAgain = true; return }
    refreshingKeepAwake = true
    try {
      const projectIds = [...new Set([LEGACY_PROJECT_ID, ...knownProjectIds(), getActiveProjectId()])]
      const eventLists = await Promise.all(projectIds.map((projectId) => eventBus.list(projectId)))
      if (keepAwakeShuttingDown) return
      const now = Date.now()
      lastAgentsWorking = agentsWorking(countProjectWork(eventLists, now))
      keepAwakeManager?.update(lastAgentsWorking)
      if (keepAwakeExpiryTimer) clearTimeout(keepAwakeExpiryTimer)
      keepAwakeExpiryTimer = undefined
      const expiresAt = nextSessionExpiry(eventLists, now)
      if (expiresAt !== undefined) {
        keepAwakeExpiryTimer = setTimeout(() => {
          keepAwakeExpiryTimer = undefined
          scheduleKeepAwakeRefresh()
        }, Math.max(0, expiresAt - Date.now()))
      }
    } catch {
      console.warn('Não foi possível atualizar o estado de trabalho para manter o app acordado.')
    } finally {
      refreshingKeepAwake = false
      if (refreshAgain && !keepAwakeShuttingDown) { refreshAgain = false; scheduleKeepAwakeRefresh() }
    }
  }
  scheduleKeepAwakeRefresh = () => {
    if (keepAwakeShuttingDown || keepAwakeRefreshTimer) return
    keepAwakeRefreshTimer = setTimeout(() => {
      keepAwakeRefreshTimer = undefined
      void refreshKeepAwake()
    }, 500)
  }
  eventBus.subscribe(scheduleKeepAwakeRefresh)
  registerKeepAwakeShutdown((name, listener) => {
    if (name === 'before-quit') return app.on('before-quit', listener)
    return app.on('will-quit', listener)
  }, {
    stop: () => {
      keepAwakeShuttingDown = true
      if (keepAwakeRefreshTimer) clearTimeout(keepAwakeRefreshTimer)
      if (keepAwakeExpiryTimer) clearTimeout(keepAwakeExpiryTimer)
      keepAwakeRefreshTimer = undefined
      keepAwakeExpiryTimer = undefined
      keepAwakeManager?.stop()
    }
  })
  await refreshKeepAwake()
  const projectService = createProjectService({
    bus: eventBus,
    pickFolder: async () => {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
      return result.canceled ? null : result.filePaths[0] ?? null
    },
    runningIn: (projectId) => pool.forProject(projectId).activeRunCount()
  })
  registerProjectIpc(ipcHub, projectService)
  registerPrivacyIpc(ipcHub, {
    bus: eventBus,
    projectId: ipcProjectId,
    // Apagar não gera evento: os contadores de pedidos (faixa e Dock) precisam reler.
    onDeleted: (projectId) => { refreshProjectStrip(); void attention.refresh(projectId) },
    isWorking: (projectId) => pool.forProject(projectId).isBusy() || chat.isBusy(projectId) || terminal.sessions.hasRunningInProject(projectId),
    feedback: createFeedbackService({
      appVersion: app.getVersion(), platform: process.platform, systemVersion: process.getSystemVersion(),
      openExternal: (url) => shell.openExternal(url), copy: (text) => clipboard.writeText(text)
    }),
    dataFolder: app.getPath('userData'),
    openPath: (path) => shell.openPath(path),
    openExternal: (url) => shell.openExternal(url)
  })
  const attention = startAttentionNotifications(eventBus, (projectId) => projectService.resume(projectId), () => {
    if (!keepAwakeShuttingDown) keepAwakeManager?.update(lastAgentsWorking)
  })
  projectClone = createProjectCloneService({
    stagingRoot: join(app.getPath('userData'), 'clone-staging'),
    pickParent: async () => {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
      return result.canceled ? null : result.filePaths[0] ?? null
    },
    openFolder: (folder) => projectService.openFolder(folder),
    publish: (progress) => {
      BrowserWindow.getAllWindows().forEach((window) => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('mirante:projects:clone-progress', progress)
      })
      localServer?.broadcast('mirante:projects:clone-progress', progress)
    },
    sourceEnv: process.env
  })
  registerProjectCloneIpc(ipcHub, projectClone)
  if (process.env.MIRANTE_WEB_SERVER === '1') {
    const rawPort = Number.parseInt(process.env.MIRANTE_WEB_PORT ?? '0', 10)
    localServer = createLocalServer({
      hub: ipcHub,
      port: Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 0,
      token: process.env.MIRANTE_WEB_TOKEN || undefined,
      staticDir: join(__dirname, '../renderer')
    })
    const address = await localServer.start()
    console.info(`[mirante-web] servidor local escutando em ${address.url}/?token=${encodeURIComponent(address.token)}`)
  }
  for (const id of openProjects) {
    await pool.forProject(id).reconcile()
    void pool.forProject(id).coordinate()
  }
  // Depois do reconcile: execuções interrompidas já foram projetadas. O serviço revalida o estado e respeita a opção.
  for (const id of openProjects) void workspaceCleanup.sweep(id).catch(() => undefined)
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})

app.on('before-quit', (event) => {
  pullRequestMonitor?.stop()
  terminalSessions?.closeAll()
  if (shuttingDown || !orchestrators) return
  event.preventDefault()
  shuttingDown = true
  void Promise.all([localServer?.close(), gateway?.shutdown(), orchestrators.shutdown(), miranteChat?.shutdown(), projectClone?.shutdown()]).catch(() => undefined).finally(() => app.quit())
})
app.on('will-quit', () => terminalSessions?.killAll())
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
