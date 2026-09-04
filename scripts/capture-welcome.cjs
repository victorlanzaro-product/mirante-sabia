const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const outputDir = path.join(root, 'outputs')
const baseUrl = process.env.MIRANTE_CAPTURE_URL || 'http://localhost:5174/'

async function capture() {
  await app.whenReady()
  const window = new BrowserWindow({
    width: 1600,
    height: 1000,
    show: false,
    backgroundColor: '#EEF1F6',
    webPreferences: { contextIsolation: true, sandbox: true }
  })
  await window.loadURL(baseUrl)
  await new Promise((resolve) => setTimeout(resolve, 900))
  const image = await window.webContents.capturePage()
  fs.writeFileSync(path.join(outputDir, 'welcome-natural.png'), image.toPNG())
  await window.webContents.executeJavaScript("document.querySelector('.welcome-primary')?.click()")
  await new Promise((resolve) => setTimeout(resolve, 120))
  const autonomyImage = await window.webContents.capturePage()
  fs.writeFileSync(path.join(outputDir, 'autonomy-natural.png'), autonomyImage.toPNG())
  await window.close()
  await app.quit()
}

capture().catch((error) => {
  console.error(error)
  app.exit(1)
})
