// Captura a ADE e a cena "Lobinhos do Eixo" com a demo fictícia de 12 agentes.
// Uso: npm run dev:web (outra aba) e depois `xvfb-run electron scripts/capture-ade.cjs`.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const outputDir = path.resolve(__dirname, '..', 'outputs')
const baseUrl = process.env.MIRANTE_CAPTURE_URL || 'http://localhost:5174/'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function capture() {
  await app.whenReady()
  const window = new BrowserWindow({ width: 1440, height: 900, show: false, backgroundColor: '#10182b', webPreferences: { contextIsolation: true, sandbox: true } })
  const shot = async (filename) => fs.writeFileSync(path.join(outputDir, filename), (await window.webContents.capturePage()).toPNG())
  await window.loadURL(`${baseUrl}?demo=12`)
  await wait(900)
  await shot('a1a-ade-demo12.png')
  // Vai ao escritório pelo botão da ADE e captura só a cena (1280×720).
  await window.webContents.executeJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent === 'Ver no escritório').click()")
  await wait(600)
  const box = await window.webContents.executeJavaScript("(() => { const r = document.querySelector('.eixo-stage').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } })()")
  fs.writeFileSync(path.join(outputDir, 'a1a-eixo-demo12.png'), (await window.webContents.capturePage(box)).toPNG())
  await shot('a1a-escritorio-demo12.png')
  // Volta: a seleção e o foco ficam no mesmo agente.
  await window.webContents.executeJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent === '← Voltar à ADE').click()")
  await wait(400)
  const state = await window.webContents.executeJavaScript("({ hash: location.hash, selected: document.querySelector('.ade-agent.is-selected strong')?.textContent, focused: document.activeElement?.querySelector?.('strong')?.textContent })")
  console.log(JSON.stringify(state))
  await window.close()
  app.quit()
}

capture().catch((error) => { console.error(error); app.exit(1) })
