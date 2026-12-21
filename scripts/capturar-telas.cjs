const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

if (!process.versions.electron) {
  const electron = require('electron')
  if (typeof electron !== 'string') throw new Error('Não encontrei o executável do Electron.')
  const child = spawnSync(electron, [__filename, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env })
  process.exit(child.status ?? 1)
}

const { app, BrowserWindow } = require('electron')
app.on('window-all-closed', () => {})

const ROOT = path.resolve(__dirname, '..')
const BASE_URL = process.env.MIRANTE_CAPTURE_URL || 'http://localhost:5174/'
const SIZES = [{ width: 1024, height: 700 }, { width: 1440, height: 900 }]
const DEMOS = ['ipe', '12']
const CAPTURE_NOW = '2026-08-28T10:01:10.000Z'
const capturedFiles = new Set()

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function clearPreviousCaptures(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) clearPreviousCaptures(target)
    else if (entry.isFile() && entry.name.endsWith('.png') && /^(trabalho-|escritorio-|atividade-|quadro-|revisao-|configuracoes-|preparar-projeto-|diff-)/.test(entry.name)) fs.unlinkSync(target)
  }
}

async function waitFor(window, predicate, label) {
  const result = await window.webContents.executeJavaScript(`(async () => {
    const deadline = performance.now() + 10000
    while (!(${predicate})) {
      if (performance.now() > deadline) throw new Error('Tela não encontrada em 10 s: ' + ${JSON.stringify(label)})
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    await document.fonts.ready
    await Promise.all([...document.images].map(image => image.decode().catch(() => {})))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return true
  })()`)
  return result
}

async function resetWebStorage(window) {
  const appOrigin = new URL(BASE_URL).origin
  if (!window.webContents.getURL().startsWith(appOrigin)) await window.loadURL(BASE_URL)
  await window.webContents.executeJavaScript('localStorage.clear(); sessionStorage.clear()')
}

async function captureDemoMarker(window, demo, screen) {
  const projectName = screen === 'preparar-projeto'
    ? (demo === 'ipe' ? 'Loja Ipê (fictícia)' : 'Site da Padaria (fictício)')
    : (demo === 'ipe' ? 'Projeto Ipê' : 'Demonstração fictícia · Squad 12')
  await window.webContents.executeJavaScript(`(() => {
    const candidates = Array.from(document.querySelectorAll('.cz-project-name, .cz-project'))
    const element = candidates.find(candidate => candidate.textContent.trim().includes(${JSON.stringify(projectName)}))
    if (!element) throw new Error('A demo ${demo} não mostrou o projeto esperado em ${screen}: ' + ${JSON.stringify(projectName)})
    const bounds = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    if (!bounds.width || !bounds.height || style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
      throw new Error('O projeto esperado da demo ${demo} não está visível em ${screen}.')
    }
    const paintMarker = document.createElement('div')
    paintMarker.dataset.qaCaptureMarker = 'true'
    paintMarker.style.cssText = 'position:fixed;left:0;top:0;width:8px;height:8px;background:#ff00ff;z-index:2147483647;pointer-events:none'
    document.documentElement.append(paintMarker)
  })()`)
}

function hasMagentaPaint(image) {
  const { width } = image.getSize()
  const bitmap = image.toBitmap()
  const offset = (4 * width + 4) * 4
  return bitmap[offset] > 220 && bitmap[offset + 1] < 40 && bitmap[offset + 2] > 220
}

function differsOutsideMarker(first, second) {
  const firstSize = first.getSize()
  const secondSize = second.getSize()
  if (firstSize.width !== secondSize.width || firstSize.height !== secondSize.height) return true
  const a = first.toBitmap()
  const b = second.toBitmap()
  const { width, height } = firstSize
  let changed = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x < 8 && y < 8) continue
      const offset = (y * width + x) * 4
      if (a[offset] !== b[offset] || a[offset + 1] !== b[offset + 1] || a[offset + 2] !== b[offset + 2]) changed += 1
    }
  }
  return changed > 0
}

async function loadDemo(window, demo, hash) {
  await resetWebStorage(window)
  await window.loadURL(`${BASE_URL}?demo=${encodeURIComponent(demo)}${hash}`)
  await window.webContents.executeJavaScript(`(() => {
    const style = document.createElement('style')
    style.dataset.qaCapture = 'true'
    style.textContent = '*{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}*::before,*::after{animation:none!important;transition:none!important}'
    document.head.append(style)
  })()`)
}

async function saveCapture(window, outputDir, screen, demo, size) {
  const actualDemo = await window.webContents.executeJavaScript("new URL(window.location.href).searchParams.get('demo')")
  if (actualDemo !== demo) throw new Error(`A demo ${demo} não está carregada em ${screen}; URL indica ${actualDemo ?? 'nenhuma'}.`)
  const clearControlHover = async () => {
    window.webContents.sendInputEvent({ type: 'mouseMove', x: -1, y: -1 })
    window.webContents.sendInputEvent({ type: 'mouseLeave', x: -1, y: -1 })
    const hovered = await window.webContents.executeJavaScript(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(
      Array.from(document.querySelectorAll('button:hover, input:hover, select:hover, textarea:hover, summary:hover, a:hover')).map(element => element.outerHTML.slice(0, 120))
    ))))`)
    if (hovered.length) throw new Error(`O ponteiro ainda está sobre controles em ${screen}: ${hovered.join(', ')}`)
  }
  window.webContents.invalidate()
  await pause(900)
  await window.webContents.executeJavaScript(`(() => {
    const log = document.querySelector('.cz-mirante-log')
    if (log) log.scrollTop = log.scrollHeight
  })()`)
  await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
  await captureDemoMarker(window, demo, screen)
  await clearControlHover()
  window.webContents.invalidate()
  await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
  const painted = await window.webContents.capturePage()
  if (painted.isEmpty()) throw new Error(`A captura de validação ficou vazia em ${screen}-${demo}.`)
  if (!hasMagentaPaint(painted)) throw new Error(`A imagem não confirmou a pintura da demo ${demo} em ${screen}.`)
  await window.webContents.executeJavaScript("document.querySelector('[data-qa-capture-marker]')?.remove()")
  await clearControlHover()
  window.webContents.invalidate()
  await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
  const image = await window.webContents.capturePage()
  if (image.isEmpty()) throw new Error(`A imagem final ficou vazia em ${screen}-${demo}.`)
  if (differsOutsideMarker(painted, image)) throw new Error(`A imagem final não corresponde à demo pintada em ${screen}-${demo}.`)
  const sample = image.resize({ width: 32, height: 32 }).toBitmap()
  const colors = new Set()
  for (let offset = 0; offset < sample.length; offset += 4) colors.add(`${sample[offset]},${sample[offset + 1]},${sample[offset + 2]}`)
  if (colors.size < 12) throw new Error(`A imagem de ${screen}-${demo} parece vazia ou desatualizada (${colors.size} cores observadas).`)
  const filename = `${screen}-${demo}-${size.width}x${size.height}.png`
  const target = path.join(outputDir, filename)
  fs.writeFileSync(target, image.resize({ width: size.width, height: size.height, quality: 'best' }).toPNG())
  capturedFiles.add(filename)
  console.log(path.relative(ROOT, target))
}

async function click(window, selector, label) {
  const found = await window.webContents.executeJavaScript(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) throw new Error('Controle não encontrado: ' + ${JSON.stringify(label)})
    element.click()
    return true
  })()`)
  return found
}

async function captureSettings(window, outputDir, demo, size) {
  await loadDemo(window, demo, '#/settings')
  await waitFor(window, "!document.querySelector('[aria-modal=\"true\"]') && document.querySelector('.settings-main .settings-section-head h3')", 'Configurações sem diálogo aberto')
  const labels = await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.settings-nav-item')).map(button => button.querySelector(':scope > span')?.textContent.trim() ?? button.textContent.trim())`)
  if (!labels.length) throw new Error('Configurações não mostrou seções para captura.')
  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index]
    const slug = label.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, '-')
    await window.webContents.executeJavaScript(`(() => {
      const buttons = Array.from(document.querySelectorAll('.settings-nav-item'))
      const button = buttons[${index}]
      if (!button) throw new Error('Seção de Configurações não encontrada: ' + ${JSON.stringify(label)})
      button.click()
    })()`)
    await waitFor(window, `!document.querySelector('[aria-modal=\"true\"]') && document.querySelector('.settings-main .settings-section-head h3')?.textContent.trim() === ${JSON.stringify(label)}`, `${label}, sem diálogo aberto`)
    await saveCapture(window, outputDir, `configuracoes-${slug}`, demo, size)
  }
  return labels.length
}

async function capturePrepareProject(window, outputDir, demo, size) {
  await resetWebStorage(window)
  const page = new URL('scripts/qa-capture/prepare-project.html', BASE_URL)
  page.searchParams.set('demo', demo)
  await window.loadURL(page.toString())
  await waitFor(window, "document.querySelector('.cz-prepare')", 'Preparar projeto')
  await saveCapture(window, outputDir, 'preparar-projeto', demo, size)
}

async function captureDemo(window, outputDir, demo, size) {
  await loadDemo(window, demo, '#/ade')
  await waitFor(window, "document.querySelector('.cz-agent.is-selected')", 'Trabalho')
  await saveCapture(window, outputDir, 'trabalho', demo, size)

  await loadDemo(window, demo, '#/office')
  await waitFor(window, "document.querySelector('.cz-pod.is-selected, .cz-mirante-pod.is-selected')", 'Escritório')
  await saveCapture(window, outputDir, 'escritorio', demo, size)

  await loadDemo(window, demo, '#/activity')
  await waitFor(window, "document.querySelector('.activity-view')", 'Atividade')
  await saveCapture(window, outputDir, 'atividade', demo, size)

  await loadDemo(window, demo, '#/ade')
  await waitFor(window, "document.querySelector('button[aria-label=\"Abrir quadro completo\"]')", 'Quadro')
  await click(window, 'button[aria-label="Abrir quadro completo"]', 'Abrir quadro completo')
  await waitFor(window, "document.querySelector('#cz-drawer-title')?.textContent.trim() === 'Quadro'", 'Quadro completo')
  await saveCapture(window, outputDir, 'quadro', demo, size)

  const review = await window.webContents.executeJavaScript(`(() => {
    const cards = Array.from(document.querySelectorAll('.kanban-card'))
    const action = cards.flatMap(card => Array.from(card.querySelectorAll('.kanban-card-foot button'))).find(button => /Revisar entrega|Ver entrega/.test(button.textContent))
    if (!action) return false
    action.click()
    return true
  })()`)
  if (!review) throw new Error(`Ação para abrir Revisão não encontrada no demo ${demo}; a captura é obrigatória.`)
  await waitFor(window, "document.querySelector('[aria-modal=\"true\"]')", `Revisão no demo ${demo}`)
  await saveCapture(window, outputDir, 'revisao', demo, size)

  const closed = await window.webContents.executeJavaScript(`(() => {
    const modal = document.querySelector('[aria-modal="true"]')
    if (!modal) return false
    const close = Array.from(modal.querySelectorAll('button')).find(button => button.textContent.trim() === 'Fechar')
    if (!close) throw new Error('Revisão abriu sem controle Fechar.')
    close.click()
    return true
  })()`)
  if (!closed) throw new Error(`O diálogo de Revisão do demo ${demo} desapareceu antes de ser fechado.`)
  await waitFor(window, "!document.querySelector('[aria-modal=\"true\"]')", `Fechamento de Revisão no demo ${demo}`)

  const settingsCount = await captureSettings(window, outputDir, demo, size)
  await capturePrepareProject(window, outputDir, demo, size)
  return settingsCount
}

async function main() {
  const requested = process.argv[2]
  if (!requested) throw new Error('Uso: node scripts/capturar-telas.cjs <pasta>')
  const outputDir = path.resolve(process.cwd(), requested)
  fs.mkdirSync(outputDir, { recursive: true })
  clearPreviousCaptures(outputDir)
  await app.whenReady()
  let settingsCount
  for (const size of SIZES) {
    const window = new BrowserWindow({
      ...size,
      useContentSize: true,
      show: true,
      backgroundColor: '#10182b',
      webPreferences: { contextIsolation: true, sandbox: true, devTools: false }
    })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    console.log('Preparando relógio fixo da captura')
    await window.loadURL('about:blank')
    window.webContents.debugger.attach('1.3')
    await window.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const NativeDate = Date
        const now = NativeDate.parse(${JSON.stringify(CAPTURE_NOW)})
        class CaptureDate extends NativeDate {
          constructor(...args) { super(...(args.length ? args : [now])) }
          static now() { return now }
        }
        window.Date = CaptureDate
      })()`
    })
    console.log('Relógio fixo preparado')
    try {
      for (const demo of DEMOS) {
        const count = await captureDemo(window, outputDir, demo, size)
        if (settingsCount === undefined) settingsCount = count
        else if (settingsCount !== count) throw new Error(`Número de seções de Configurações variou: esperado ${settingsCount}, recebido ${count}.`)
      }
    } finally {
      if (window.webContents.debugger.isAttached()) window.webContents.debugger.detach()
      window.destroy()
    }
  }
  const expectedCount = DEMOS.length * SIZES.length * (6 + settingsCount)
  const actualFiles = fs.readdirSync(outputDir).filter((name) => name.endsWith('.png') && /^(trabalho-|escritorio-|atividade-|quadro-|revisao-|configuracoes-|preparar-projeto-|diff-)/.test(name))
  if (capturedFiles.size !== expectedCount || actualFiles.length !== expectedCount || actualFiles.some((name) => !capturedFiles.has(name))) {
    throw new Error(`Conjunto incompleto de capturas: esperado ${expectedCount}, gravado ${capturedFiles.size}, encontrado ${actualFiles.length}.`)
  }
  console.log(`Conjunto completo: ${capturedFiles.size}/${expectedCount} imagens.`)
}

main().then(() => app.quit()).catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  app.exit(1)
})
