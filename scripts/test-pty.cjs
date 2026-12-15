// Roda os testes do terminal no Node do Electron, onde o node-pty compilado carrega. A variável é definida aqui porque o cmd do Windows não aceita `VAR=1 comando`.
const { spawnSync } = require('node:child_process')
const { resolve } = require('node:path')
const electron = require('electron')

const { status, error } = spawnSync(electron, ['node_modules/vitest/vitest.mjs', 'run', 'tests/main/terminal-sessions.test.ts', 'tests/main/terminal-service.test.ts'], {
  cwd: resolve(__dirname, '..'), stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
})
if (error) throw error
process.exit(status ?? 1)
