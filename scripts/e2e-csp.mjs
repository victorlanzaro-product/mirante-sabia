import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const root = resolve(new URL('..', import.meta.url).pathname)
const electron = require('electron')
const tempRoot = await mkdtemp(join(root, '.e2e-csp-'))
const userData = join(tempRoot, 'user-data')
const port = await freePort()
let appProcess
let appOutput = ''

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  const found = address.port
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  return found
}

async function waitForDebugger() {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })
      const targets = await response.json()
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl)
      if (page) return page
    } catch {}
    if (appProcess?.exitCode !== null && appProcess?.exitCode !== undefined) {
      throw new Error(`Electron terminou antes de abrir: ${appProcess.exitCode}\n${appOutput}`)
    }
    await sleep(100)
  }
  throw new Error(`Electron não abriu o endpoint de teste a tempo.\n${appOutput}`)
}

class DevTools {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.id = 0
    this.pending = new Map()
    this.events = []
  }
  async ready() {
    await new Promise((resolveOpen, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket CDP não conectou a tempo.')), 10_000)
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolveOpen() }, { once: true })
      this.ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Falha de conexão com CDP.')) }, { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.method) this.events.push(message)
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      if (message.error) pending.reject(new Error(message.error.message))
      else pending.resolve(message.result)
    })
  }
  call(method, params = {}) {
    const id = ++this.id
    return new Promise((resolveCall, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Timeout CDP em ${method}`)) }, 15_000)
      this.pending.set(id, { resolve: (value) => { clearTimeout(timer); resolveCall(value) }, reject: (error) => { clearTimeout(timer); reject(error) } })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async evaluate(body) {
    const result = await this.call('Runtime.evaluate', {
      expression: `(async () => { ${body} })()`,
      awaitPromise: true,
      returnByValue: true
    })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Falha ao avaliar no renderer.')
    return result.result?.value
  }
}

async function main() {
  assert.ok(['linux', 'darwin'].includes(process.platform), 'Este E2E roda no macOS ou no Linux com xvfb-run.')
  await mkdir(userData, { recursive: true })
  const mac = process.platform === 'darwin'
  const platformArgs = mac ? ['--use-mock-keychain'] : ['--no-sandbox', '--disable-gpu']
  appProcess = spawn(electron, [root, `--user-data-dir=${userData}`, `--remote-debugging-port=${port}`, ...platformArgs], {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  appProcess.stdout.on('data', (chunk) => { appOutput = (appOutput + chunk.toString()).slice(-4000) })
  appProcess.stderr.on('data', (chunk) => { appOutput = (appOutput + chunk.toString()).slice(-4000) })

  const page = await waitForDebugger()
  const cdp = new DevTools(page.webSocketDebuggerUrl)
  await cdp.ready()
  await cdp.call('Runtime.enable')
  await cdp.call('Log.enable')
  await cdp.call('Page.enable')
  await cdp.call('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__cspViolations = []
      const record = (event) => {
        window.__cspViolations.push({
          directive: event.violatedDirective,
          blockedURI: event.blockedURI
        })
      }
      window.addEventListener('securitypolicyviolation', record)
      document.addEventListener('securitypolicyviolation', record)
    `
  })
  await cdp.call('Page.reload', { ignoreCache: true })
  await sleep(2500)

  const title = await cdp.evaluate('return document.title')
  const rootChildren = await cdp.evaluate('return document.getElementById("root")?.childElementCount ?? -1')
  assert.equal(title, 'Mirante Sabiá')
  assert.ok(rootChildren > 0, 'o renderer precisa montar a UI')

  const loadViolations = await cdp.evaluate('return window.__cspViolations')
  const loadLogs = cdp.events
    .filter((event) => event.method === 'Log.entryAdded')
    .map((event) => event.params.entry?.text ?? '')
    .filter((text) => /content security policy|securitypolicyviolation|refused to/i.test(text))
  assert.deepEqual(loadViolations, [], `CSP violada no carregamento: ${JSON.stringify(loadViolations)}`)
  assert.deepEqual(loadLogs, [], `console acusou CSP no carregamento: ${JSON.stringify(loadLogs)}`)

  const beforeProbe = cdp.events.length
  const probe = await cdp.evaluate(`
    const script = document.createElement('script')
    script.textContent = 'window.__inlineCsp = 1'
    document.body.appendChild(script)
    await new Promise((resolve) => setTimeout(resolve, 200))
    return { inlineRan: window.__inlineCsp === 1, violations: window.__cspViolations || [] }
  `)
  assert.equal(probe.inlineRan, false, 'script inline deveria ser bloqueado pela CSP')
  const probeLogs = cdp.events
    .slice(beforeProbe)
    .filter((event) => event.method === 'Log.entryAdded' || event.method === 'Runtime.consoleAPICalled')
    .map((event) => event.params.entry?.text ?? (event.params.args || []).map((arg) => arg.value ?? arg.description).join(' '))
  assert.ok(
    probe.violations.length > 0 || probeLogs.some((text) => /content security policy|securitypolicyviolation/i.test(text)),
    `securitypolicyviolation precisa disparar no script inline de prova: ${JSON.stringify({ probe, probeLogs })}`
  )
}

try {
  await Promise.race([
    main(),
    sleep(90_000).then(() => { throw new Error(`E2E de CSP excedeu 90s.\n${appOutput}`) })
  ])
  console.log('e2e-csp: ok')
} finally {
  if (appProcess && appProcess.exitCode === null) {
    appProcess.kill('SIGTERM')
    const exited = await Promise.race([
      once(appProcess, 'exit').then(() => true),
      sleep(3000).then(() => false)
    ])
    if (!exited && appProcess.exitCode === null) appProcess.kill('SIGKILL')
  }
  await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined)
}
