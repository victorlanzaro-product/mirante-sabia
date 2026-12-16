/// <reference types="electron-vite/node" />
import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron'
import iconPath from '../brand/guara-512.png?asset'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { registerEventService } from './event-service'
import { registerOrchestrationService, type OrchestrationService } from './orchestration-service'
import { bindMaestroRuntime, registerCommandService } from './command-service'
import { closeInterrupted, registerTerminalService } from './terminal/terminal-service'
import { LEGACY_PROJECT_ID } from '../shared/domain'
import { projectEvents } from '../core/projector'
import { fallbackToLegacy, getActiveProjectId, knownProjectIds, loadProjectRegistry } from './active-project'
import { hydrateUserPath, registerToolDetectionIpc } from './tool-detection'
import { createProjectService, ensureDefaultSquad, registerProjectIpc } from './project-service'
import { ptyShellFactory } from './terminal/pty-shell'
import { configureWorktreeRoot } from './git-workspace'
import { cleanupWriterWorkspaces } from './worktree-cleanup'
import type { TerminalSessions } from './terminal/terminal-sessions'

let orchestrationService: OrchestrationService | undefined
let shuttingDown = false
let terminalSessions: TerminalSessions | undefined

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
  if (is.dev && process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(async () => {
  hydrateUserPath()
  await loadProjectRegistry(join(app.getPath('userData'), 'projects.json'))
  // Áreas isoladas fora da pasta temporária: o sistema não apaga uma entrega ainda não integrada.
  configureWorktreeRoot(join(app.getPath('userData'), 'tarefas'))
  const eventBus = await registerEventService(app.getPath('userData'))
  // Ativo persistido que sumiu do event log volta ao legado (a tarefa inicial nunca se perde).
  if (getActiveProjectId() !== LEGACY_PROJECT_ID && !projectEvents(await eventBus.list(getActiveProjectId())).projects[getActiveProjectId()]) fallbackToLegacy()
  // Projeto que já abre ativo e foi criado antes do squad padrão também ganha Maestro, Dev e Reviewer.
  await ensureDefaultSquad(eventBus, getActiveProjectId())
  registerCommandService(eventBus)
  registerToolDetectionIpc(ipcMain)
  orchestrationService = registerOrchestrationService(eventBus, process.cwd(), undefined, getActiveProjectId(), true)
  bindMaestroRuntime({
    proposePlan: (goal) => orchestrationService!.proposePlan(goal),
    cancel: (executionId) => orchestrationService!.cancel(executionId)
  })
  const terminal = registerTerminalService({ bus: eventBus, projectId: getActiveProjectId, workspace: () => orchestrationService!.currentWorkspace(), spawn: ptyShellFactory, ipc: ipcMain })
  terminalSessions = terminal.sessions
  await terminal.ready
  for (const id of [LEGACY_PROJECT_ID, ...knownProjectIds()]) if (id !== getActiveProjectId()) await closeInterrupted(eventBus, id)
  registerProjectIpc(ipcMain, createProjectService({
    bus: eventBus,
    pickFolder: async () => {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
      return result.canceled ? null : result.filePaths[0] ?? null
    },
    switchBlocked: () => (orchestrationService!.activeRunCount() > 0 ? 'há execuções em andamento' : terminalSessions?.hasRunning() ? 'feche os terminais abertos' : undefined)
  }))
  for (const id of new Set([getActiveProjectId(), LEGACY_PROJECT_ID, ...knownProjectIds()])) {
    await orchestrationService.reconcile(id)
  }
  void orchestrationService.coordinate()
  for (const id of new Set([LEGACY_PROJECT_ID, ...knownProjectIds()])) void cleanupWriterWorkspaces(eventBus, id).catch(() => undefined)
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})

app.on('before-quit', (event) => {
  terminalSessions?.closeAll()
  if (shuttingDown || !orchestrationService) return
  event.preventDefault()
  shuttingDown = true
  void orchestrationService.shutdown().catch(() => undefined).finally(() => app.quit())
})
app.on('will-quit', () => terminalSessions?.killAll())
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
