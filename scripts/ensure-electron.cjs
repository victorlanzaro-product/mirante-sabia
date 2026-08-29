const { existsSync, writeFileSync, rmSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { join, resolve } = require('node:path')

const electronRoot = resolve('node_modules/electron')
const binary = join(electronRoot, 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const framework = join(electronRoot, 'dist', 'Electron.app', 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework')
const installMarker = join(electronRoot, 'path.txt')

if (!existsSync(binary) || !existsSync(framework) || !existsSync(installMarker)) {
  console.log('Preparando o Electron para desenvolvimento...')
  rmSync(join(electronRoot, 'dist'), { recursive: true, force: true })
  execFileSync(process.execPath, [join(electronRoot, 'install.js')], {
    stdio: 'inherit',
    env: { ...process.env, electron_config_cache: resolve('.electron-cache'), force_no_cache: 'true' }
  })
}

if (!existsSync(binary) || !existsSync(framework)) throw new Error('O Electron foi baixado incompletamente. Verifique sua conexão e rode npm run dev novamente.')
// Some npm script managers skip this marker even after the binary is extracted.
writeFileSync(installMarker, 'Electron.app/Contents/MacOS/Electron')
