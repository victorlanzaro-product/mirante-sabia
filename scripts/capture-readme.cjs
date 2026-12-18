// Gera as duas capturas do README com a demonstração fictícia `?demo=ipe`.
// Uso: `npm run dev:web` e, em outro terminal, `npx electron scripts/capture-readme.cjs`.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const outputDir = path.resolve(__dirname, '..', 'outputs')
const baseUrl = process.env.MIRANTE_CAPTURE_URL || 'http://localhost:5174/'
const size = { width: 1440, height: 900 }
const pages = [
  { file: 'trabalho.png', hash: '#/ade', ready: '.cz-agent.is-selected' },
  { file: 'escritorio.png', hash: '#/office', ready: '.cz-pod.is-selected, .cz-mirante-pod.is-selected' }
]

/** Espera a tela, as fontes e as imagens; falha se a tela esperada não aparecer. */
const waitFor = (selector) => `(async () => {
  const limit = Date.now() + 10000
  while (!document.querySelector(${JSON.stringify(selector)})) {
    if (Date.now() > limit) throw new Error('Tela não encontrada: ' + ${JSON.stringify(selector)})
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await document.fonts.ready
  await Promise.all([...document.images].map((image) => image.decode().catch(() => {})))
  await new Promise((resolve) => setTimeout(resolve, 300))
})()`

async function capture() {
  await app.whenReady()
  for (const { file, hash, ready } of pages) {
    const window = new BrowserWindow({ ...size, useContentSize: true, show: false, webPreferences: { contextIsolation: true, sandbox: true } })
    await window.loadURL(`${baseUrl}?demo=ipe${hash}`)
    await window.webContents.executeJavaScript(waitFor(ready))
    // Em tela de alta densidade a captura vem maior; o README usa sempre 1440×900.
    const image = (await window.webContents.capturePage()).resize({ ...size, quality: 'best' })
    fs.writeFileSync(path.join(outputDir, file), image.toPNG())
    console.log(`outputs/${file}`)
    window.destroy()
  }
  app.quit()
}

// Fechar a primeira janela não pode encerrar o app antes da segunda captura.
app.on('window-all-closed', () => {})
capture().catch((error) => { console.error(error); app.exit(1) })
