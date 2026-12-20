/// <reference types="electron-vite/node" />
import { createGitHub } from './github'
import { createPullRequestService } from './pull-request-service'
import { createPermissionGateway } from './permission-gateway'
import { createPermissionRequests } from './permission-requests'
import { app, shell, BrowserWindow, dialog, ipcMain, nativeImage, Notification } from 'electron'
import iconPath from '../brand/sabia-512.png?asset'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { registerEventService } from './event-service'
import { createProjectOrchestrators, registerOrchestrationIpc, type ProjectOrchestrators } from './orchestration-service'
import { bootstrapProject, registerCommandService } from './command-service'
import { registerPrepareProjectIpc } from './prepare-project'
import { closeInterrupted, registerTerminalService } from './terminal/terminal-service'
import { LEGACY_PROJECT_ID } from '../shared/domain'
import { projectEvents } from '../core/projector'
import type { EventBus } from '../core/event-bus'
import { fallbackToLegacy, getActiveProjectId, ipcScoped, ipcProjectId, knownProjectIds, loadProjectRegistry, onActiveProjectChange } from './active-project'
import { hydrateUserPath, registerToolDetectionIpc } from './tool-detection'
import { createProjectService, ensureDefaultSquad, registerProjectIpc } from './project-service'
import { createAttentionNotifier } from './attention-notifier'
import { pendingRequests } from './project-summary'
import { ptyShellFactory } from './terminal/pty-shell'
import { configureWorktreeRoot } from './git-workspace'
import { createWorkspaceCleanup } from './workspace-cleanup'
import { getNotificationPreferences, loadNotificationPreferences, onNotificationPreferencesChange } from './preferences-store'
import type { TerminalSessions } from './terminal/terminal-sessions'
import { mkdir } from 'node:fs/promises'
import { createMiranteChatService, MIRANTE_CHAT_CHANNELS, registerMiranteChatIpc, type MiranteChatService } from './mirante-chat-service'
import { detectTools } from './tool-detection'
import type { SessionAgent } from './terminal/agent-session'
import { createOpenFolderService, folderForScope } from './open-folder'
import { createPullRequestMonitor } from './pull-request-monitor'

let gateway: ReturnType<typeof createPermissionGateway> | undefined
let orchestrators: ProjectOrchestrators | undefined
let shuttingDown = false
let terminalSessions: TerminalSessions | undefined
let miranteChat: MiranteChatService | undefined
let pullRequestMonitor: ReturnType<typeof createPullRequestMonitor> | undefined

/** Avisa a faixa de projetos quando algo muda em qualquer projeto; agrupa rajadas de eventos. */
function notifyProjectChanges(bus: { subscribe(listener: () => void): unknown }) {
  let timer: NodeJS.Timeout | undefined
  bus.subscribe(() => {
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      BrowserWindow.getAllWindows().forEach((window) => window.webContents.send('mirante:projects:changed'))
    }, 400)
  })
}

/**
 * Aviso do sistema quando surge pedido novo em qualquer projeto aberto e você não está olhando para ele.
 * Clicar traz a janela e abre o projeto. O ícone do Dock mostra o total de pedidos.
 */
function startAttentionNotifications(bus: EventBus, focusProject: (projectId: string) => Promise<unknown>) {
  const openIds = () => [...new Set([LEGACY_PROJECT_ID, ...knownProjectIds()])]
  let lastBadgeCount = 0
  const applyBadge = (count: number) => {
    lastBadgeCount = count
    app.setBadgeCount(getNotificationPreferences().showBadge ? count : 0)
  }
  onNotificationPreferencesChange(() => {
    app.setBadgeCount(getNotificationPreferences().showBadge ? lastBadgeCount : 0)
  })
  createAttentionNotifier({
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
  const window = new BrowserWindow({
    icon: validIcon ? icon : undefined,
    width: 1440, height: 900, minWidth: 980, minHeight: 680,
    backgroundColor: '#10182B',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false }
  })
  window.on('focus', () => pullRequestMonitor?.nudge())
  if (is.dev && process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(async () => {
  hydrateUserPath()
  await loadProjectRegistry(join(app.getPath('userData'), 'projects.json'))
  await loadNotificationPreferences(join(app.getPath('userData'), 'preferences.json'))
  // Áreas isoladas fora da pasta temporária: o sistema não apaga uma entrega ainda não integrada.
  configureWorktreeRoot(join(app.getPath('userData'), 'tarefas'))
  const eventBus = await registerEventService(app.getPath('userData'))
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
  gateway = createPermissionGateway(permissions)
  await gateway.ready
  registerCommandService(eventBus, permissions, workspaceCleanup)
  const folders = createOpenFolderService({
    resolveFolder: async ({ projectId: rawProjectId, executionId }) => {
      const projectId = ipcProjectId(rawProjectId)
      const state = projectEvents(await eventBus.list(projectId))
      return folderForScope({ projectId, executionId }, projectId, state)
    },
    openPath: (path) => shell.openPath(path)
  })
  ipcMain.handle('mirante:commands:list-editors', () => folders.listEditors())
  ipcMain.handle('mirante:commands:open-folder', (_event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Pedido para abrir pasta inválido.')
    const scoped = ipcScoped(input as { projectId?: unknown })
    return folders.open({ ...(input as Record<string, unknown>), projectId: scoped.projectId })
  })
  ipcMain.handle('mirante:shell:open-pull-request', async (_, { executionId }: { executionId: string }) => {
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
  eventBus.subscribe((event) => { if (event.type === 'execution.pull_request.opened') pullRequestMonitor?.nudge() })
  pullRequestMonitor.start()
  ipcMain.handle('mirante:commands:preview-pull-request', (_, input) => prs.previewPullRequest(ipcScoped(input)))
  ipcMain.handle('mirante:commands:open-pull-request', (_, input) => prs.openPullRequest(ipcScoped(input)))
  ipcMain.handle('mirante:commands:refresh-pull-request', (_, input) => prs.refreshPullRequest(ipcScoped(input)))
  registerPrepareProjectIpc(eventBus)
  registerToolDetectionIpc(ipcMain)
  // Um orquestrador por projeto aberto: execuções seguem rodando quando você troca de projeto.
  const pool = createProjectOrchestrators(eventBus, process.cwd(), undefined, {
    permissions, gateway,
    prepareCiFix: prs.prepareCiFix,
    hasRunningTerminalSessionForExecution: (executionId) => terminalSessions?.hasRunningSessionForExecution(executionId) ?? false
  })
  orchestrators = pool
  const openProjects = [...new Set([LEGACY_PROJECT_ID, ...knownProjectIds(), getActiveProjectId()])]
  for (const id of openProjects) pool.forProject(id)
  onActiveProjectChange((id) => { pool.forProject(id); void workspaceCleanup.sweep(id).catch(() => undefined) })
  registerOrchestrationIpc(() => pool.focused())
  // Conversa com o Mirante: somente leitura; sem projeto, numa pasta vazia do próprio app.
  const chat = createMiranteChatService({
    bus: eventBus,
    neutralDir: async () => {
      const dir = join(app.getPath('userData'), 'conversa-do-mirante')
      await mkdir(dir, { recursive: true })
      return dir
    },
    detectTools: () => detectTools(),
    notify: (event) => {
      if (event.projectId !== getActiveProjectId()) return
      BrowserWindow.getAllWindows().forEach((window) => window.webContents.send(MIRANTE_CHAT_CHANNELS.event, event))
    }
  })
  miranteChat = chat
  registerMiranteChatIpc(ipcMain, chat, ipcProjectId)
  notifyProjectChanges(eventBus)
  let terminalToolPaths: Promise<Map<SessionAgent, string>> | undefined
  const resolveTerminalAgent = async (agent: SessionAgent) => {
    terminalToolPaths ??= detectTools().then((items) => new Map(items.flatMap((item) => item.executablePath ? [[item.provider, item.executablePath] as const] : []))).catch(() => new Map())
    return (await terminalToolPaths).get(agent)
  }
  const terminal = registerTerminalService({ bus: eventBus, projectId: getActiveProjectId, workspace: () => pool.focused().currentWorkspace(), spawn: ptyShellFactory, ipc: ipcMain, resolveAgentExecutable: resolveTerminalAgent })
  terminalSessions = terminal.sessions
  await terminal.ready
  for (const id of [LEGACY_PROJECT_ID, ...knownProjectIds()]) if (id !== getActiveProjectId()) await closeInterrupted(eventBus, id)
  const projectService = createProjectService({
    bus: eventBus,
    pickFolder: async () => {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
      return result.canceled ? null : result.filePaths[0] ?? null
    },
    runningIn: (projectId) => pool.forProject(projectId).activeRunCount()
  })
  registerProjectIpc(ipcMain, projectService)
  startAttentionNotifications(eventBus, (projectId) => projectService.resume(projectId))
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
  void Promise.all([gateway?.shutdown(), orchestrators.shutdown(), miranteChat?.shutdown()]).catch(() => undefined).finally(() => app.quit())
})
app.on('will-quit', () => terminalSessions?.killAll())
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
