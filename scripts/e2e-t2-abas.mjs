// E2E da T2 (abas ADE/Escritório) no Electron real, via CDP.
// Uso: abra o app com --remote-debugging-port=9333 (ou CDP_PORT) e rode `node scripts/e2e-t2-abas.mjs`.
// O roteiro troca o app para ?demo=12, executa o cenário e sai com código 1 se alguma afirmação falhar.
// T2_E2E_SELFTEST=1 pula o clique na cena: o agente A continua na sessão e o roteiro TEM de falhar.
const port = process.env.CDP_PORT ?? '9333'
const selftest = process.env.T2_E2E_SELFTEST === '1'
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

const scenario = String.raw`(async (selftest) => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]
  // Centro da ADE: o único lugar onde a sessão do agente selecionado aparece.
  const CENTER = 'section.ade-center[aria-label="Sessão do agente"]'
  const out = {}
  let opened = 0, commands = 0
  window.open = () => { opened++; return null }
  if (window.mirante?.commands) for (const k of Object.keys(window.mirante.commands)) { const f = window.mirante.commands[k]; try { window.mirante.commands[k] = (...a) => { commands++; return f(...a) } } catch {} }
  const tab = (name) => $$('[role=tab]').find((b) => b.textContent === name)
  const state = () => ({ agent: $(CENTER + ' .ade-session-head h2')?.textContent, task: $('#active-task')?.value })
  out.tabs = $$('[role=tablist] [role=tab]').map((b) => b.textContent)

  $$('.ade-agent')[2].click(); await wait(200)
  const sel = $('#active-task'); const opt = [...sel.options].filter((o) => o.value).at(-1)
  sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(200)
  const a = { ...state(), reason: $(CENTER + ' .ade-needs-you p')?.textContent ?? null }
  out.a = a

  tab('Escritório').click(); await wait(300)
  out.officeSelected = tab('Escritório').getAttribute('aria-selected')
  tab('ADE').click(); await wait(300)
  out.backAde = state()

  tab('Escritório').click(); await wait(300)
  const other = $$('.eixo-hit:not(.is-selected)')[0]
  out.clicked = other?.getAttribute('aria-label')?.split(',')[0] ?? null
  if (!selftest) other?.click(); else tab('ADE').click()
  await wait(400)

  const center = $(CENTER)
  out.centerFound = Boolean(center)
  const text = center?.textContent ?? ''
  out.b = state()
  out.residueName = Boolean(a.agent) && text.includes(a.agent)
  out.residueReason = Boolean(a.reason) && text.includes(a.reason)
  out.opened = opened; out.commands = commands
  return out
})(${selftest})`

const r = await ev(scenario)
const checks = [
  ['duas abas ADE e Escritório', JSON.stringify(r.tabs) === '["ADE","Escritório"]'],
  ['agente A e motivo capturados antes da troca', Boolean(r.a.agent) && Boolean(r.a.reason)],
  ['aba Escritório selecionada', r.officeSelected === 'true'],
  ['ADE→Escritório→ADE preserva agente e tarefa', r.backAde.agent === r.a.agent && r.backAde.task === r.a.task],
  ['há outro agente na cena para clicar', Boolean(r.clicked) && r.clicked !== r.a.agent],
  ['centro da sessão existe (alvo real)', r.centerFound],
  ['sessão mostra o agente B clicado', r.b.agent === r.clicked],
  ['nome de A não aparece na sessão de B', r.residueName === false],
  ['motivo de A não aparece na sessão de B', r.residueReason === false],
  ['nenhum comando enviado ao Main', r.commands === 0],
  ['nenhuma janela aberta', r.opened === 0]
]
console.log(JSON.stringify(r, null, 1))
let failed = 0
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++ }
console.log(failed ? `FALHOU: ${failed} de ${checks.length}` : `OK: ${checks.length} afirmações`)
process.exit(failed ? 1 : 0)
