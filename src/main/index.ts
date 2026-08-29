import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { registerEventService } from './event-service'
import { registerCodexRunService, type CodexRunService } from './codex-run-service'
import { registerCommandService } from './command-service'

let codexRunService: CodexRunService | undefined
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
  codexRunService = registerCodexRunService(eventBus, process.cwd())
  await codexRunService.reconcile()
  void codexRunService.coordinate()
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})

app.on('before-quit', (event) => {
  if (shuttingDown || !codexRunService) return
  event.preventDefault()
  shuttingDown = true
  void codexRunService.shutdown().catch(() => undefined).finally(() => app.quit())
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
