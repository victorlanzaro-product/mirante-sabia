// Onde fica o Electron baixado em cada sistema. Segue a regra de node_modules/electron/install.js (getPlatformPath e isInstalled).
const { existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

const electronPlatform = (env = process.env, host = process.platform) => env.ELECTRON_INSTALL_PLATFORM || env.npm_config_platform || host

/** `executable` vai para path.txt, sempre com `/`. `required` são arquivos sem os quais o Electron não abre: se faltam, o download ficou pela metade. */
function electronLayout(platform) {
  switch (platform) {
    case 'mas':
    case 'darwin':
      return { executable: 'Electron.app/Contents/MacOS/Electron', required: ['Electron.app/Contents/Frameworks/Electron Framework.framework/Electron Framework'] }
    case 'freebsd':
    case 'openbsd':
    case 'linux':
      return { executable: 'electron', required: ['resources.pak', 'icudtl.dat', 'libffmpeg.so'] }
    case 'win32':
      return { executable: 'electron.exe', required: ['resources.pak', 'icudtl.dat', 'ffmpeg.dll'] }
    default:
      throw new Error(`O Electron não tem versão para este sistema: ${platform}`)
  }
}

/** Diz por que `dist` não serve, ou `undefined` se está completo e na versão certa. Não olha path.txt, que pode ser regravado sem baixar nada. */
function findInstallProblem(electronRoot, platform, version) {
  const { executable, required } = electronLayout(platform)
  const dist = join(electronRoot, 'dist')
  const missing = [executable, ...required, 'version'].find((file) => !existsSync(join(dist, file)))
  if (missing) return `falta ${missing}`
  const installed = readFileSync(join(dist, 'version'), 'utf8').trim().replace(/^v/, '')
  return installed === version ? undefined : `versão ${installed || 'desconhecida'} no lugar da ${version}`
}

module.exports = { electronPlatform, electronLayout, findInstallProblem }
