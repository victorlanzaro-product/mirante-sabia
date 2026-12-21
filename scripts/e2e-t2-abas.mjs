// Verifica as duas áreas principais e o foco automático das abas no Electron.
// Uso: abra o app com --remote-debugging-port=9333 e rode este arquivo.
const port = process.env.CDP_PORT ?? '9333'
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const target = list.find((item) => item.type === 'page')
if (!target) throw new Error(`renderer indisponível na porta ${port}`)
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve) => { ws.onopen = resolve })
let sequence = 0
const evaluate = (expression) => new Promise((resolve, reject) => {
  const id = ++sequence
  const onMessage = (message) => {
    const result = JSON.parse(message.data)
    if (result.id !== id) return
    ws.removeEventListener('message', onMessage)
    if (result.result?.exceptionDetails) reject(new Error(result.result.exceptionDetails.exception?.description ?? 'erro no renderer'))
    else resolve(result.result?.result?.value)
  }
  ws.addEventListener('message', onMessage)
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
})

const result = await evaluate(`(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const tabs = () => [...document.querySelectorAll('[role="tablist"][aria-label="Áreas do projeto"] [role="tab"]')]
  const tab = (label) => tabs().find((item) => item.textContent === label)
  const deadline = Date.now() + 10000
  while (!tab('Trabalho') || !tab('Escritório')) {
    if (Date.now() > deadline) throw new Error('as abas não apareceram')
    await wait(50)
  }
  const out = { labels: tabs().map((item) => item.textContent) }
  tab('Trabalho').focus()
  tab('Trabalho').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await wait(100)
  out.arrow = { selected: tab('Escritório').getAttribute('aria-selected'), focused: document.activeElement.id }
  tab('Escritório').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
  await wait(100)
  out.home = { selected: tab('Trabalho').getAttribute('aria-selected'), focused: document.activeElement.id }
  return out
})()`)
ws.close()

const checks = [
  ['há só Trabalho e Escritório', JSON.stringify(result.labels) === '["Trabalho","Escritório"]'],
  ['seta direita seleciona Escritório e move o foco', result.arrow?.selected === 'true' && result.arrow.focused === 'app-tab-office'],
  ['Home seleciona Trabalho e move o foco', result.home?.selected === 'true' && result.home.focused === 'app-tab-ade']
]
console.log(JSON.stringify(result, null, 2))
let failed = 0
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`)
  if (!passed) failed++
}
console.log(failed ? `FALHOU: ${failed} de ${checks.length}` : `OK: ${checks.length} afirmações`)
process.exit(failed ? 1 : 0)
