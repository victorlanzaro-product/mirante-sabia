// E2E da T2 (abas ADE/Escritório) no Electron real, via CDP.
// Uso: abra o app com --inspect=9229 (processo Main, ou MAIN_INSPECT_PORT) e --remote-debugging-port=9333
// (renderer, ou CDP_PORT) e rode `node scripts/e2e-t2-abas.mjs`.
// O roteiro troca o app para ?demo=12, executa o cenário e sai com código 1 se alguma afirmação falhar.
// Os pedidos ao Main são contados no próprio Main, em volta dos handlers de ipcMain.handle: a ponte do
// contextBridge é congelada no renderer e não dá para espioná-la por lá.
// T2_E2E_SELFTEST=1 pula o clique na cena e faz um pedido ao Main no meio da troca: o roteiro TEM de falhar.
const port = process.env.CDP_PORT ?? '9333'
const mainPort = process.env.MAIN_INSPECT_PORT ?? '9229'
const selftest = process.env.T2_E2E_SELFTEST === '1'

/** Avalia uma expressão no processo Main via inspector do Node. */
async function mainEval(expression) {
  const targets = await fetch(`http://127.0.0.1:${mainPort}/json`).then((r) => r.json()).catch(() => null)
  if (!targets?.length) throw new Error(`inspector do Main indisponível na porta ${mainPort}; abra o Electron com --inspect=${mainPort}`)
  const sock = new WebSocket(targets[0].webSocketDebuggerUrl)
  await new Promise((r) => { sock.onopen = r })
  return new Promise((res, rej) => {
    sock.onmessage = (m) => {
      const d = JSON.parse(m.data); if (d.id !== 1) return
      sock.close()
      if (d.result?.exceptionDetails) rej(new Error(d.result.exceptionDetails.exception?.description ?? 'erro no Main'))
      else res(d.result?.result?.value)
    }
    sock.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, returnByValue: true } }))
  })
}
// Espião idempotente: embrulha cada handler uma vez e conta canal por canal; `events:list` é leitura e fica de fora.
const installSpy = `(() => {
  const { ipcMain, BrowserWindow } = require('electron')
  const spy = globalThis.__t2Spy ??= { calls: [], wrapped: new Set() }
  for (const [channel, handler] of ipcMain._invokeHandlers) {
    if (spy.wrapped.has(channel) || !channel.startsWith('mirante:')) continue
    ipcMain._invokeHandlers.set(channel, (...args) => { spy.calls.push(channel); return handler(...args) })
    spy.wrapped.add(channel)
  }
  spy.calls = []
  return { wrapped: spy.wrapped.size, windows: BrowserWindow.getAllWindows().length }
})()`
const readSpy = `(() => ({ calls: globalThis.__t2Spy.calls.filter((c) => c !== 'mirante:events:list'), windows: require('electron').BrowserWindow.getAllWindows().length }))()`

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
let id = 0
const ev = (expression) => new Promise((res, rej) => {
  const my = ++id
  ws.addEventListener('message', function h(m) {
    const d = JSON.parse(m.data)
    if (d.id !== my) return
    ws.removeEventListener('message', h)
    if (d.result?.exceptionDetails) rej(new Error(d.result.exceptionDetails.exception?.description ?? 'erro no renderer'))
    else res(d.result?.result?.value)
  })
  ws.send(JSON.stringify({ id: my, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!(await ev('location.search')).includes('demo=12')) { await ev(`location.search='?demo=12'`).catch(() => {}); await sleep(5000) }

// Prova de que o espião enxerga pedidos reais: uma leitura inofensiva tem de aparecer na contagem.
const spyInfo = await mainEval(installSpy)
await ev('window.mirante.workspace.current()')
const probe = await mainEval(readSpy)
const spyStart = await mainEval(installSpy)

const scenario = String.raw`(async (selftest) => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]
  // Centro da ADE: o único lugar onde a sessão do agente selecionado aparece.
  const CENTER = 'section.ade-center[aria-label="Sessão do agente"]'
  const out = {}
  let opened = 0
  const spyOpen = () => { opened++; return null }
  window.open = spyOpen
  out.openSpyInstalled = window.open === spyOpen
  const tab = (name) => $$('[role=tab]').find((b) => b.textContent === name)
  const state = () => ({ agent: $(CENTER + ' .ade-session-head h2')?.textContent, task: $('#active-task')?.value })
  out.tabs = $$('[role=tablist] [role=tab]').map((b) => b.textContent)

  tab('Trabalho')?.focus()
  tab('Trabalho')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await wait(250)
  out.arrowFocus = { selected: tab('Escritório')?.getAttribute('aria-selected'), focused: document.activeElement?.id }
  tab('Escritório')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
  await wait(250)
  out.homeFocus = { selected: tab('Trabalho')?.getAttribute('aria-selected'), focused: document.activeElement?.id }

  $$('.ade-agent')[2].click(); await wait(200)
  const sel = $('#active-task'); const opt = [...sel.options].filter((o) => o.value).at(-1)
  sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(200)
  const a = { ...state(), reason: $(CENTER + ' .ade-needs-you p')?.textContent ?? null }
  out.a = a

  tab('Escritório').click(); await wait(300)
  out.officeSelected = tab('Escritório').getAttribute('aria-selected')
  tab('Trabalho').click(); await wait(300)
  out.backAde = state()

  tab('Escritório').click(); await wait(300)
  const other = $$('.eixo-hit:not(.is-selected)')[0]
  out.clicked = other?.getAttribute('aria-label')?.split(',')[0] ?? null
  if (!selftest) other?.click(); else { tab('Trabalho').click(); await window.mirante.workspace.current() }
  await wait(400)

  const center = $(CENTER)
  out.centerFound = Boolean(center)
  const text = center?.textContent ?? ''
  out.b = state()
  out.residueName = Boolean(a.agent) && text.includes(a.agent)
  out.residueReason = Boolean(a.reason) && text.includes(a.reason)
  out.opened = opened
  return out
})(${selftest})`

const r = await ev(scenario)
const spyEnd = await mainEval(readSpy)
r.spy = { wrapped: spyInfo.wrapped, probe: probe.calls, calls: spyEnd.calls, windowsBefore: spyStart.windows, windowsAfter: spyEnd.windows }
const checks = [
  ['duas abas Trabalho e Escritório', JSON.stringify(r.tabs) === '["Trabalho","Escritório"]'],
  ['seta direita seleciona Escritório e move o foco', r.arrowFocus?.selected === 'true' && r.arrowFocus.focused === 'app-tab-office'],
  ['Home volta ao Trabalho e move o foco', r.homeFocus?.selected === 'true' && r.homeFocus.focused === 'app-tab-ade'],
  ['agente A e motivo capturados antes da troca', Boolean(r.a.agent) && Boolean(r.a.reason)],
  ['aba Escritório selecionada', r.officeSelected === 'true'],
  ['ADE→Escritório→ADE preserva agente e tarefa', r.backAde.agent === r.a.agent && r.backAde.task === r.a.task],
  ['há outro agente na cena para clicar', Boolean(r.clicked) && r.clicked !== r.a.agent],
  ['centro da sessão existe (alvo real)', r.centerFound],
  ['sessão mostra o agente B clicado', r.b.agent === r.clicked],
  ['nome de A não aparece na sessão de B', r.residueName === false],
  ['motivo de A não aparece na sessão de B', r.residueReason === false],
  ['espião no Main cobre os canais mirante:*', r.spy.wrapped > 0],
  ['espião no Main registra um pedido real (sonda)', r.spy.probe.includes('mirante:workspace:current')],
  ['nenhum pedido ao Main durante as trocas', r.spy.calls.length === 0],
  ['espião de window.open instalado', r.openSpyInstalled === true],
  ['nenhuma chamada a window.open', r.opened === 0],
  ['nenhuma janela nova no Main', r.spy.windowsAfter === r.spy.windowsBefore]
]
console.log(JSON.stringify(r, null, 1))
let failed = 0
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++ }
console.log(failed ? `FALHOU: ${failed} de ${checks.length}` : `OK: ${checks.length} afirmações`)
process.exit(failed ? 1 : 0)
