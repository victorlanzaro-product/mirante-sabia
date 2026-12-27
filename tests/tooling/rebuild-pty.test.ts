import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

// Projeto fictício: o npx falso só falha, sem baixar nem compilar nada.
it.skipIf(process.platform === 'win32')('a falha de compilação diz tudo o que precisa estar instalado', () => {
  const root = mkdtempSync(join(tmpdir(), 'mirante-pty-'))
  dirs.push(root)
  for (const dir of ['scripts', 'bin', 'node_modules/electron', 'node_modules/node-pty']) mkdirSync(join(root, dir), { recursive: true })
  copyFileSync(resolve('scripts/rebuild-pty.cjs'), join(root, 'scripts/rebuild-pty.cjs'))
  writeFileSync(join(root, 'node_modules/electron/package.json'), JSON.stringify({ version: '99.0.0' }))
  writeFileSync(join(root, 'bin/npx'), '#!/bin/sh\nexit 7\n')
  chmodSync(join(root, 'bin/npx'), 0o755)
  const { status, stderr } = spawnSync(process.execPath, [join(root, 'scripts/rebuild-pty.cjs')], { encoding: 'utf8', env: { ...process.env, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` } })
  expect(status).toBe(7)
  for (const need of [/\bmake\b/, /compilador C\+\+/, /Python 3/, /xcode-select --install/]) expect(stderr).toMatch(need)
})
