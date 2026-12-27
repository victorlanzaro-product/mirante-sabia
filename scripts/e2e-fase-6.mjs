import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, writeFile, chmod, access } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const root = resolve(new URL('..', import.meta.url).pathname)
const electron = require('electron')
const tempRoot = await mkdtemp(join(root, '.e2e-fase-6-'))
const userData = join(tempRoot, 'user-data')
const projectPath = join(tempRoot, 'projeto-pessoal')
const controlPath = join(tempRoot, 'cli-control')
const fakeBin = join(tempRoot, 'bin')
const projectId = `project-e2e-${process.pid}`
const port = await freePort()
let appProcess
let appOutput = ''
let cdp

function run(command, args, cwd, extraEnv = {}) {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...extraEnv }, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} falhou (${result.status}): ${result.stderr || result.stdout}`)
  return result.stdout.trim()
}

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  const found = address.port
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  return found
}

async function seedProject() {
  await mkdir(controlPath, { recursive: true })
  await mkdir(userData, { recursive: true })
  await mkdir(projectPath, { recursive: true })
  run('git', ['init', '--initial-branch=main'], projectPath)
  run('git', ['config', 'user.name', 'Victor Lanzaro'], projectPath)
  run('git', ['config', 'user.email', '233629982+victorlanzaro-product@users.noreply.github.com'], projectPath)
  await writeFile(join(projectPath, 'README.md'), 'Projeto pessoal descartável para o E2E.\n')
  await writeFile(join(projectPath, 'e2e-conflito-conteudo.txt'), 'linha original\n')
  run('git', ['add', 'README.md', 'e2e-conflito-conteudo.txt'], projectPath)
  run('git', ['commit', '-m', 'inicializar projeto E2E'], projectPath)

  const now = new Date().toISOString()
  const project = { id: projectId, name: 'Projeto pessoal E2E', goal: 'Testar o ciclo local completo', status: 'active', createdAt: now, workspacePath: projectPath, autoCleanupWorktree: false, reviewPreference: 'as-needed' }
  const agents = [
    { id: 'maestro', projectId, name: 'Mirante', role: 'maestro', runtime: 'codex-cli', status: 'idle' },
    { id: 'solo', projectId, name: 'Especialista E2E', role: 'specialist', runtime: 'codex-cli', status: 'idle', specialistId: 'specialist:solo', specialistVersion: '1.0.0' },
    { id: 'human', projectId, name: 'Você', role: 'human', runtime: 'human', status: 'waiting' }
  ]
  const specialists = [
    { id: 'specialist:solo', projectId, version: '1.0.0', name: 'Especialista E2E', role: 'specialist', mission: 'Implementar uma entrega fictícia.', provider: 'codex-cli', createdAt: now }
  ]
  const connections = [
    { id: 'maestro-solo', projectId, sourceId: 'maestro', targetId: 'solo', kind: 'delegates' }
  ]
  const events = [
    ['project.created', 'human', { project }],
    ...specialists.map((specialist) => ['specialist.registered', 'maestro', { specialist }]),
    ...agents.map((agent) => ['agent.created', 'maestro', { agent }]),
    ...connections.map((connection) => ['connection.created', 'maestro', { connection }])
  ]
  const SQL = require('sql.js')
  const initSqlJs = SQL.default ?? SQL
  const db = await initSqlJs({ locateFile: (file) => join(root, 'node_modules', 'sql.js', 'dist', file) })
  const database = new db.Database()
  database.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    INSERT INTO schema_migrations VALUES (1, '${now}');
    CREATE TABLE events (id TEXT PRIMARY KEY, project_id TEXT, type TEXT, body TEXT, occurred_at TEXT, sequence INTEGER);
    CREATE UNIQUE INDEX events_sequence_unique ON events(sequence);`)
  events.forEach(([type, actorId, payload], index) => {
    const event = { id: `seed-${index + 1}`, type, projectId, actorId, correlationId: `project:${projectId}`, occurredAt: now, payload }
    database.run('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?)', [event.id, projectId, type, JSON.stringify(event), now, index + 1])
  })
  await writeFile(join(userData, 'mirante-sabia.db'), Buffer.from(database.export()))
  database.close()
  await writeFile(join(userData, 'projects.json'), JSON.stringify({ activeId: projectId, recent: [projectId] }))
}

async function createFakeCodex() {
  await mkdir(fakeBin, { recursive: true })
  const fake = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const args = process.argv.slice(2)
async function main() {
if (args.includes('--version')) { process.stdout.write('codex fake 1.0\\n'); process.exit(0) }
if (args[0] === 'login' && args[1] === 'status') { process.stdout.write('Logged in (simulated)\\n'); process.exit(0) }
if (args[0] === 'exec' && args.includes('--help')) { process.stdout.write('--json --skip-git-repo-check --sandbox --model\\n'); process.exit(0) }
if (args[0] !== 'exec') { process.stderr.write('argumento simulado desconhecido\\n'); process.exit(2) }
const prompt = args.slice(args.indexOf('--') + 1).join(' ')
const review = prompt.includes('Você é o Reviewer de uma execução')
const artifactName = prompt.includes('E2E_CONTEUDO_CONFLITO') ? 'e2e-conflito-conteudo.txt'
  : prompt.includes('E2E conflito') ? 'e2e-conflito.md'
  : prompt.includes('concorrente 1') ? 'e2e-concorrente-1.md'
    : prompt.includes('concorrente 2') ? 'e2e-concorrente-2.md'
      : 'e2e-entrega.md'
const control = process.env.MIRANTE_E2E_CONTROL
let counted = false
async function updateActive(delta) {
  const lock = path.join(control, 'counter.lock')
  const stateFile = path.join(control, 'counter.json')
  const end = Date.now() + 10000
  while (true) {
    try { fs.mkdirSync(lock); break } catch (error) { if (error.code !== 'EEXIST' || Date.now() > end) throw error; await sleep(5) }
  }
  try {
    let state = { active: 0, max: 0 }
    try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch {}
    state.active += delta
    state.max = Math.max(state.max, state.active)
    fs.writeFileSync(stateFile, JSON.stringify(state))
  } finally { fs.rmdirSync(lock) }
}
try {
  await updateActive(1)
  counted = true
  if (prompt.includes('E2E_GATE_CONCURRENCY')) {
    fs.writeFileSync(path.join(control, 'started-' + process.pid), 'started')
    const end = Date.now() + 30000
    while (!fs.existsSync(path.join(control, 'release-concurrency'))) {
      if (Date.now() > end) throw new Error('timeout aguardando liberação do cenário de concorrência')
      await sleep(10)
    }
  } else await sleep(80)
  const thread = 'fake-thread-' + process.pid
  process.stdout.write(JSON.stringify({ type: 'thread.started', thread_id: thread }) + '\\n')
  const text = review ? JSON.stringify({ approved: true, notes: 'Revisão simulada aprovada.' }) : 'Entrega simulada criada em e2e-entrega.md.'
  if (!review) fs.writeFileSync(path.join(process.cwd(), artifactName), prompt.includes('E2E_CONTEUDO_CONFLITO') ? 'linha da entrega\\n' : 'Entrega fictícia para validar o fluxo E2E: ' + artifactName + '.\\n')
  process.stdout.write(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }) + '\\n')
} catch (error) { process.stderr.write(String(error)); process.exitCode = 1 }
finally { if (counted) await updateActive(-1) }
}
main().catch((error) => { process.stderr.write(String(error)); process.exitCode = 1 })
`
  const binary = join(fakeBin, 'codex')
  await writeFile(binary, fake)
  await chmod(binary, 0o755)
  // No Mac o app põe o PATH do shell de login na frente: o zsh do teste começa pelo Codex simulado, mesmo com um Codex real instalado.
  await writeFile(join(fakeBin, '.zprofile'), `export PATH="${fakeBin}:$PATH"\n`)
}

async function waitForDebugger() {
  const base = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/json/list`)
      const targets = await response.json()
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl)
      if (page) return page.webSocketDebuggerUrl
    } catch {}
    if (appProcess?.exitCode !== null && appProcess?.exitCode !== undefined) throw new Error(`Electron terminou antes de abrir: ${appProcess.exitCode}`)
    await sleep(100)
  }
  throw new Error('Electron não abriu o endpoint de teste a tempo.')
}

class DevTools {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.id = 0
    this.pending = new Map()
  }
  async ready() {
    await new Promise((resolveOpen, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket CDP não conectou a tempo.')), 10_000)
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolveOpen() }, { once: true })
      this.ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Falha de conexão com CDP.')) }, { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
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
      expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true
    })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    if (result.result?.type === 'undefined') return undefined
    if (!Object.hasOwn(result.result ?? {}, 'value')) throw new Error('A ponte não retornou um resultado serializável.')
    return result.result.value
  }
  close() { this.ws.close() }
}

async function waitUntil(label, read, predicate, timeoutMs = 45_000) {
  const end = Date.now() + timeoutMs
  let latest
  while (Date.now() < end) {
    latest = await read()
    if (predicate(latest)) return latest
    await sleep(100)
  }
  throw new Error(`Timeout aguardando ${label}: ${JSON.stringify(latest).slice(0, 1200)}`)
}

/** A janela aparece no CDP ainda em branco: a ponte só existe depois que o index.html e o preload carregam. */
async function waitForBridge() {
  await waitUntil('a janela carregar com a ponte do app', async () => {
    try {
      return await cdp.evaluate('return { href: location.href, readyState: document.readyState, ponte: typeof window.mirante }')
    } catch (error) {
      // Trocar a página em branco pelo index.html derruba a leitura em curso; a próxima já vê a página nova.
      return { erro: error.message }
    }
  }, (page) => page.readyState === 'complete' && page.ponte === 'object')
}

async function events() { return cdp.evaluate(`return await window.mirante.events.list(${JSON.stringify(projectId)})`) }
async function taskEvents(taskId) { return (await events()).filter((event) => event.payload?.task?.id === taskId || event.payload?.execution?.taskId === taskId || event.payload?.taskId === taskId || event.payload?.approval?.taskId === taskId) }
async function waitForApproval(taskId) {
  const end = Date.now() + 12_000
  let latest = []
  while (Date.now() < end) {
    latest = await taskEvents(taskId)
    const approval = latest.find((event) => event.type === 'approval.requested')
    if (approval) return approval.payload
    const failures = latest.filter((event) => event.type === 'execution.failed' || event.type === 'task.failed')
    if (failures.length) throw new Error(`A tarefa ${taskId} falhou antes da aprovação: ${JSON.stringify(failures.map(({ type, payload }) => ({ type, reason: payload?.reason })))}`)
    await sleep(100)
  }
  const summary = latest.map(({ type, actorId, payload }) => ({ type, actorId, taskId: payload?.taskId, executionId: payload?.executionId, reason: payload?.reason, approved: payload?.approved, notes: payload?.notes }))
  throw new Error(`Timeout aguardando aprovação da tarefa ${taskId}; eventos: ${JSON.stringify(summary)}`)
}
async function addTask(title, assigneeId = 'solo') {
  return cdp.evaluate(`return await window.mirante.commands.createTask({title:${JSON.stringify(title)},objective:'Criar uma entrega fictícia e verificável.',acceptanceCriteria:['Arquivo presente após integrar'],assigneeId:${JSON.stringify(assigneeId)}})`)
}
async function startTask(taskId, prompt) {
  return cdp.evaluate(`return await window.mirante.codex.start(${JSON.stringify(taskId)},${JSON.stringify(prompt)})`)
}
async function approve(taskId) {
  const approval = await waitForApproval(taskId)
  await cdp.evaluate(`return await window.mirante.commands.decideApproval({approvalId:${JSON.stringify(approval.approval.id)},approved:true})`)
  return approval.approval.id
}
async function waitForExecutionCommit(taskId) {
  const end = Date.now() + 12_000
  let latest = []
  while (Date.now() < end) {
    latest = await taskEvents(taskId)
    const commit = latest.find((event) => event.type === 'execution.commit.created')
    if (commit) return commit.payload
    const failures = latest.filter((event) => event.type === 'execution.failed' || event.type === 'task.failed')
    if (failures.length) throw new Error(`A tarefa ${taskId} falhou antes do commit: ${JSON.stringify(failures.map(({ type, payload }) => ({ type, reason: payload?.reason })))}`)
    await sleep(100)
  }
  const summary = latest.map(({ type, actorId, payload }) => ({ type, actorId, taskId: payload?.taskId, executionId: payload?.executionId, reason: payload?.reason }))
  throw new Error(`Timeout aguardando commit da tarefa ${taskId}; eventos: ${JSON.stringify(summary)}`)
}
async function verifyClean(cwd) {
  return run('git', ['status', '--porcelain'], cwd)
}

async function main() {
  assert.ok(['linux', 'darwin'].includes(process.platform), 'Este E2E roda no macOS ou no Linux com xvfb-run.')
  await seedProject()
  await createFakeCodex()
  const mac = process.platform === 'darwin'
  // O Keychain simulado evita uma janela de senha do macOS, que travaria o teste.
  const platformArgs = mac ? ['--use-mock-keychain'] : ['--no-sandbox', '--disable-gpu']
  appProcess = spawn(electron, [root, `--user-data-dir=${userData}`, `--remote-debugging-port=${port}`, ...platformArgs], {
    cwd: root,
    env: { ...process.env, PATH: `${fakeBin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`, MIRANTE_E2E_CONTROL: controlPath, ...(mac ? { SHELL: '/bin/zsh', ZDOTDIR: fakeBin } : {}) },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  appProcess.stdout.on('data', (chunk) => { appOutput = (appOutput + chunk.toString()).slice(-4000) })
  appProcess.stderr.on('data', (chunk) => { appOutput = (appOutput + chunk.toString()).slice(-4000) })
  cdp = new DevTools(await waitForDebugger())
  await cdp.ready()
  await waitForBridge()
  const listed = await cdp.evaluate('return await window.mirante.projects.list()')
  assert.equal(listed.active.id, projectId, 'o projeto Git temporário deve abrir como projeto ativo')
  await cdp.evaluate(`return await window.mirante.projects.resume(${JSON.stringify(projectId)})`)
  await cdp.evaluate(`return await window.mirante.commands.selectRuntimePersonalProfile('codex-cli', ${JSON.stringify(projectId)})`)
  await cdp.evaluate(`return await window.mirante.commands.configurePolicy({}, {maxConcurrentExecutions:2})`)

  const first = await addTask('E2E: ciclo de entrega aprovado e integrado')
  const firstHandle = await startTask(first.taskId, 'E2E principal. Crie e entregue o arquivo e2e-entrega.md.')
  assert.ok(['queued', 'starting', 'running'].includes(firstHandle.status), `a primeira execução não iniciou: ${firstHandle.status}`)
  await waitForExecutionCommit(first.taskId)
  await approve(first.taskId)
  const firstTaskEvents = await taskEvents(first.taskId)
  const firstExecution = firstTaskEvents.find((event) => event.type === 'execution.commit.created').payload
  const preview = await cdp.evaluate(`return await window.mirante.commands.previewIntegration({executionId:${JSON.stringify(firstExecution.executionId)}})`)
  assert.equal(preview.canIntegrate, true, `a entrega aprovada deveria estar pronta para integrar: ${preview.blockReason ?? ''}`)
  const integrated = await cdp.evaluate(`return await window.mirante.commands.integrateExecution({executionId:${JSON.stringify(preview.executionId)},targetBranch:${JSON.stringify(preview.targetBranch)},sourceCommitSha:${JSON.stringify(preview.sourceCommitSha)},targetHeadSha:${JSON.stringify(preview.targetHeadSha)},humanConfirmed:true})`)
  assert.equal(integrated.targetBranch, 'main')
  assert.match(run('git', ['log', '-1', '--format=%s'], projectPath), /E2E|entrega/i)
  assert.match(await readFile(join(projectPath, 'e2e-entrega.md'), 'utf8'), /Entrega fictícia/)
  assert.equal(await verifyClean(projectPath), '', 'a integração aprovada deve deixar a branch de destino limpa')

  const conflictTask = await addTask('E2E: detectar destino alterado depois da prévia')
  const conflictHandle = await startTask(conflictTask.taskId, 'E2E conflito. Crie e entregue o arquivo e2e-conflito.md.')
  assert.ok(['queued', 'starting', 'running'].includes(conflictHandle.status))
  await waitForExecutionCommit(conflictTask.taskId)
  await approve(conflictTask.taskId)
  const conflictEvents = await taskEvents(conflictTask.taskId)
  const conflictExecution = conflictEvents.find((event) => event.type === 'execution.commit.created').payload
  const conflictPreview = await cdp.evaluate(`return await window.mirante.commands.previewIntegration({executionId:${JSON.stringify(conflictExecution.executionId)}})`)
  assert.equal(conflictPreview.canIntegrate, true)
  await writeFile(join(projectPath, 'conflito-do-operador.txt'), 'mudança concorrente, preservada\n')
  run('git', ['add', 'conflito-do-operador.txt'], projectPath)
  run('git', ['commit', '-m', 'mudança concorrente no destino'], projectPath)
  const concurrentHead = run('git', ['rev-parse', 'HEAD'], projectPath)
  let conflictMessage = ''
  try {
    await cdp.evaluate(`return await window.mirante.commands.integrateExecution({executionId:${JSON.stringify(conflictPreview.executionId)},targetBranch:${JSON.stringify(conflictPreview.targetBranch)},sourceCommitSha:${JSON.stringify(conflictPreview.sourceCommitSha)},targetHeadSha:${JSON.stringify(conflictPreview.targetHeadSha)},humanConfirmed:true})`)
  } catch (error) { conflictMessage = error.message }
  assert.match(conflictMessage, /HEAD.*mudou|Recarregue a revisão/i, `integração deve parar quando o destino muda: ${conflictMessage}`)
  assert.equal(run('git', ['rev-parse', 'HEAD'], projectPath), concurrentHead, 'o conflito não pode mover o HEAD nem desfazer a alteração concorrente')
  assert.equal(await verifyClean(projectPath), '', 'o conflito deve deixar o destino limpo')
  assert.match(await readFile(join(projectPath, 'conflito-do-operador.txt'), 'utf8'), /preservada/)
  assert.equal(await access(join(projectPath, 'e2e-entrega.md')).then(() => true, () => false), true)
  assert.equal(await access(join(projectPath, 'e2e-conflito.md')).then(() => true, () => false), false, 'a entrega em conflito deve continuar isolada')

  const contentConflictTask = await addTask('E2E: conflito de conteúdo real')
  const contentConflictHandle = await startTask(contentConflictTask.taskId, 'E2E_CONTEUDO_CONFLITO: altere a linha existente em e2e-conflito-conteudo.txt para linha da entrega.')
  assert.ok(['queued', 'starting', 'running'].includes(contentConflictHandle.status))
  await waitForExecutionCommit(contentConflictTask.taskId)
  await approve(contentConflictTask.taskId)
  const contentConflictEvents = await taskEvents(contentConflictTask.taskId)
  const contentConflictExecution = contentConflictEvents.find((event) => event.type === 'execution.commit.created').payload
  const contentConflictSourcePath = contentConflictEvents.find((event) => event.type === 'execution.created' && event.payload?.execution?.id === contentConflictExecution.executionId).payload.execution.workspacePath
  assert.equal(await readFile(join(contentConflictSourcePath, 'e2e-conflito-conteudo.txt'), 'utf8'), 'linha da entrega\n')
  await writeFile(join(projectPath, 'e2e-conflito-conteudo.txt'), 'linha do operador\n')
  run('git', ['add', 'e2e-conflito-conteudo.txt'], projectPath)
  run('git', ['commit', '-m', 'alterar a mesma linha no destino'], projectPath)
  const contentConflictHead = run('git', ['rev-parse', 'HEAD'], projectPath)
  const contentConflictPreview = await cdp.evaluate(`return await window.mirante.commands.previewIntegration({executionId:${JSON.stringify(contentConflictExecution.executionId)}})`)
  assert.equal(contentConflictPreview.canIntegrate, true, `a prévia deve permitir tentar integrar antes de detectar conflito: ${contentConflictPreview.blockReason ?? ''}`)
  let contentConflictMessage = ''
  try {
    await cdp.evaluate(`return await window.mirante.commands.integrateExecution({executionId:${JSON.stringify(contentConflictPreview.executionId)},targetBranch:${JSON.stringify(contentConflictPreview.targetBranch)},sourceCommitSha:${JSON.stringify(contentConflictPreview.sourceCommitSha)},targetHeadSha:${JSON.stringify(contentConflictPreview.targetHeadSha)},humanConfirmed:true})`)
  } catch (error) { contentConflictMessage = error.message }
  assert.match(contentConflictMessage, /integração encontrou conflitos/i, `conflito de conteúdo deve ser reconhecido e revertido: ${contentConflictMessage}`)
  assert.equal(run('git', ['rev-parse', 'HEAD'], projectPath), contentConflictHead, 'conflito real não pode mover o HEAD do destino')
  assert.equal(await verifyClean(projectPath), '', 'cherry-pick conflituoso deve abortar e deixar o destino limpo')
  assert.equal(await readFile(join(projectPath, 'e2e-conflito-conteudo.txt'), 'utf8'), 'linha do operador\n', 'texto concorrente do destino deve permanecer intacto')
  assert.equal(await readFile(join(contentConflictSourcePath, 'e2e-conflito-conteudo.txt'), 'utf8'), 'linha da entrega\n', 'worktree de origem deve continuar com a entrega preservada')
  assert.equal(run('git', ['rev-parse', 'HEAD'], contentConflictSourcePath), contentConflictExecution.commitSha, 'commit de origem deve permanecer disponível')

  const dev2 = await cdp.evaluate(`return await window.mirante.commands.createAgent({name:'Especialista E2E 2',role:'specialist',mission:'Implementar teste concorrente.',provider:'codex-cli'})`)
  const dev3 = await cdp.evaluate(`return await window.mirante.commands.createAgent({name:'Especialista E2E 3',role:'specialist',mission:'Implementar teste concorrente.',provider:'codex-cli'})`)
  const concurrentOne = await addTask('E2E concorrente 1', dev2.agentId)
  const concurrentTwo = await addTask('E2E concorrente 2', dev3.agentId)
  const overLimit = await addTask('E2E acima do limite', 'solo')
  const oneHandle = await startTask(concurrentOne.taskId, 'E2E_GATE_CONCURRENCY: execução concorrente 1.')
  const twoHandle = await startTask(concurrentTwo.taskId, 'E2E_GATE_CONCURRENCY: execução concorrente 2.')
  assert.ok(['queued', 'starting', 'running'].includes(oneHandle.status))
  assert.ok(['queued', 'starting', 'running'].includes(twoHandle.status))
  await waitUntil('duas CLIs simuladas iniciadas', async () => {
    try { return JSON.parse(await readFile(join(controlPath, 'counter.json'), 'utf8')) } catch { return { active: 0, max: 0 } }
  }, (state) => state.active === 2)
  let limitMessage = ''
  try { await startTask(overLimit.taskId, 'Esta execução deve ser recusada pelo limite global.') }
  catch (error) { limitMessage = error.message }
  assert.match(limitMessage, /Limite de 2 execuções simultâneas/i, `o terceiro Dev deve ser recusado: ${limitMessage}`)
  const activeEvents = (await events()).filter((event) => event.type === 'execution.started')
  assert.ok(activeEvents.length >= 2)
  await writeFile(join(controlPath, 'release-concurrency'), 'ok')
  await waitForApproval(concurrentOne.taskId)
  await waitForApproval(concurrentTwo.taskId)
  const counter = JSON.parse(await readFile(join(controlPath, 'counter.json'), 'utf8'))
  assert.equal(counter.active, 0, 'as CLIs simuladas devem encerrar e devolver as vagas')
  assert.ok(counter.max <= 2, `limite global excedido: ${counter.max}`)
  assert.equal(counter.max, 2, 'o teste precisa provar concorrência real de duas execuções')
  assert.equal(await verifyClean(projectPath), '', 'as execuções concorrentes isoladas não devem sujar a branch de destino')

  process.stdout.write(`PASS: time de 1 especialista sem revisor chegou a Integrar em ${integrated.targetBranch}; destino alterado depois da prévia e conflito de conteúdo real preservados; duas execuções simultâneas, terceira recusada (máximo observado ${counter.max}).\n`)
}

try {
  await main()
} catch (error) {
  process.stderr.write(`FAIL: ${error instanceof Error ? error.stack : String(error)}\n`)
  if (appProcess) {
    process.stderr.write(`Electron: ${appProcess.exitCode === null ? 'ainda em execução' : `saiu com ${appProcess.exitCode}`}\n${appOutput}\n`)
  }
  process.exitCode = 1
} finally {
  cdp?.close()
  if (appProcess && appProcess.exitCode === null) {
    const exited = once(appProcess, 'exit').catch(() => undefined)
    appProcess.kill('SIGTERM')
    const closed = await Promise.race([exited.then(() => true), sleep(5000).then(() => false)])
    if (!closed) {
      appProcess.kill('SIGKILL')
      await exited
    }
  }
  // Os processos auxiliares do Electron ainda gravam por um instante depois que o principal sai.
  await rm(tempRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
}
