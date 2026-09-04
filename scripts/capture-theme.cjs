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

  const pages = [
    ['office-6-natural.png', `${baseUrl}?demo=6`],
    ['office-12-natural.png', `${baseUrl}?demo=12`],
    ['canvas-natural.png', `${baseUrl}?demo=12#/canvas`],
    ['activity-natural.png', `${baseUrl}?demo=12#/activity`],
    ['settings-natural.png', `${baseUrl}?demo=12#/settings`]
  ]
  for (const [filename, url] of pages) {
    await window.loadURL(url)
    await new Promise((resolve) => setTimeout(resolve, 900))
    const image = await window.webContents.capturePage()
    fs.writeFileSync(path.join(outputDir, filename), image.toPNG())
  }
  await window.close()
  await app.quit()
}

capture().catch((error) => {
  console.error(error)
  app.exit(1)
})
