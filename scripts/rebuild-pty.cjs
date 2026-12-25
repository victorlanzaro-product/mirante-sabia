// Compila o node-pty para a versão instalada do Electron. Em Node, e não em `$(...)`, para rodar também no cmd do Windows.
const { execSync } = require('node:child_process')
const { resolve } = require('node:path')
const { version } = require('electron/package.json')

// execSync usa o shell do sistema: no Windows, `npx` é um .cmd e não abre sem ele.
try {
  execSync(`npx --yes node-gyp@11 rebuild --runtime=electron --target=${version} --dist-url=https://electronjs.org/headers`, { cwd: resolve(__dirname, '../node_modules/node-pty'), stdio: 'inherit' })
} catch (error) {
  console.error('Não foi possível compilar o node-pty. Confira se make, um compilador C++ e Python 3 estão instalados. No Mac, make e o compilador vêm com `xcode-select --install`.')
  process.exit(error.status || 1)
}
