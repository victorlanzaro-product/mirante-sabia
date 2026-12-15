const { existsSync, readFileSync, writeFileSync, rmSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { join, resolve } = require('node:path')
const { electronPlatform, electronLayout, findInstallProblem } = require('./electron-install.cjs')

const electronRoot = resolve('node_modules/electron')
const installMarker = join(electronRoot, 'path.txt')
const { version } = JSON.parse(readFileSync(join(electronRoot, 'package.json'), 'utf8'))
const platform = electronPlatform()
const { executable } = electronLayout(platform)
const findProblem = () => findInstallProblem(electronRoot, platform, version)

const problem = findProblem()
if (problem) {
  console.log(`Preparando o Electron para desenvolvimento (${problem})...`)
  rmSync(join(electronRoot, 'dist'), { recursive: true, force: true })
  execFileSync(process.execPath, [join(electronRoot, 'install.js')], {
    stdio: 'inherit',
    env: { ...process.env, electron_config_cache: resolve('.electron-cache'), force_no_cache: 'true' }
  })
  const remaining = findProblem()
  if (remaining) throw new Error(`O Electron foi baixado incompletamente (${remaining}). Verifique sua conexão e rode npm run dev novamente.`)
}

// Some npm script managers skip this marker even after the binary is extracted.
if (!existsSync(installMarker) || readFileSync(installMarker, 'utf8') !== executable) writeFileSync(installMarker, executable)
