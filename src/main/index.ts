import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { registerEventService } from './event-service'
import { registerOrchestrationService, type OrchestrationService } from './orchestration-service'
import { registerCommandService } from './command-service'

let orchestrationService: OrchestrationService | undefined
let shuttingDown = false

const createWindow = () => {
  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 680,
    backgroundColor: '#18172a',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false }
  })
  if (is.dev && process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(async () => {
  const eventBus = await registerEventService(app.getPath('userData'))
  registerCommandService(eventBus)
  orchestrationService = registerOrchestrationService(eventBus, process.cwd())
  await orchestrationService.reconcile()
  void orchestrationService.coordinate()
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})

app.on('before-quit', (event) => {
  if (shuttingDown || !orchestrationService) return
  event.preventDefault()
  shuttingDown = true
  void orchestrationService.shutdown().catch(() => undefined).finally(() => app.quit())
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
