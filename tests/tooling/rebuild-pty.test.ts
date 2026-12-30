import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

// Projeto fictício: o node-gyp falso só falha, sem baixar nem compilar nada.
it('a falha de compilação diz tudo o que precisa estar instalado', () => {
  const root = mkdtempSync(join(tmpdir(), 'mirante-pty-'))
  dirs.push(root)
  for (const dir of ['scripts', 'node_modules/electron', 'node_modules/node-pty', 'node_modules/node-gyp/bin']) mkdirSync(join(root, dir), { recursive: true })
  copyFileSync(resolve('scripts/rebuild-pty.cjs'), join(root, 'scripts/rebuild-pty.cjs'))
  writeFileSync(join(root, 'node_modules/electron/package.json'), JSON.stringify({ version: '99.0.0' }))
  writeFileSync(join(root, 'node_modules/node-gyp/bin/node-gyp.js'), 'process.exit(7)\n')
  const { status, stderr } = spawnSync(process.execPath, [join(root, 'scripts/rebuild-pty.cjs')], { encoding: 'utf8' })
  expect(status).toBe(7)
  for (const need of [/\bmake\b/, /compilador C\+\+/, /Python 3/, /xcode-select --install/, /Visual Studio/]) expect(stderr).toMatch(need)
})
