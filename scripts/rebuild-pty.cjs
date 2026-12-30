// Compila o node-pty para a versão instalada do Electron. Em Node, e não em `$(...)`, para rodar também no cmd do Windows.
const { execFileSync } = require('node:child_process')
const { existsSync } = require('node:fs')
const { resolve } = require('node:path')
const { version } = require('electron/package.json')

// Usa o node-gyp do lockfile (13+): a 11 não reconhece o Visual Studio 2026 do windows-latest,
// e a 12 não funciona com o override de tar 8.
const root = resolve(__dirname, '..')
const gyp = resolve(root, 'node_modules/node-gyp/bin/node-gyp.js')

try {
  if (!existsSync(gyp)) throw Object.assign(new Error('node-gyp ausente'), { status: 1 })
  execFileSync(process.execPath, [gyp, 'rebuild', '--runtime=electron', `--target=${version}`, '--dist-url=https://electronjs.org/headers'], {
    cwd: resolve(root, 'node_modules/node-pty'),
    stdio: 'inherit'
  })
} catch (error) {
  console.error('Não foi possível compilar o node-pty. Confira se make, um compilador C++ e Python 3 estão instalados. No Mac, make e o compilador vêm com `xcode-select --install`. No Windows, instale o Visual Studio com a carga de trabalho "Desktop development with C++".')
  process.exit(error.status || 1)
}
