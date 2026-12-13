/// <reference types="electron-vite/node" />
import { app, BrowserWindow, ipcMain, nativeImage } from 'electron'
import iconPath from '../brand/guara-512.png?asset'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { registerEventService } from './event-service'
import { registerOrchestrationService, type OrchestrationService } from './orchestration-service'
import { bindMaestroRuntime, registerCommandService } from './command-service'
import { registerTerminalService } from './terminal/terminal-service'
import { childShellFactory } from './terminal/child-shell'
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
    backgroundColor: '#EEF1F6',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false }
  })
  if (is.dev && process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(async () => {
  const eventBus = await registerEventService(app.getPath('userData'))
  registerCommandService(eventBus)
  orchestrationService = registerOrchestrationService(eventBus, process.cwd())
  bindMaestroRuntime({
    proposePlan: (goal) => orchestrationService!.proposePlan(goal),
    cancel: (executionId) => orchestrationService!.cancel(executionId)
  })
  // Sem node-pty compilado neste servidor (falta make/g++): shell por child_process, mesma interface.
  const terminal = registerTerminalService({ bus: eventBus, projectId: 'project-calculator', workspace: () => orchestrationService!.currentWorkspace(), spawn: childShellFactory, ipc: ipcMain })
  terminalSessions = terminal.sessions
  await terminal.ready
  await orchestrationService.reconcile()
  void orchestrationService.coordinate()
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
