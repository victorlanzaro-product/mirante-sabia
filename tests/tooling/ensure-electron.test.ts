import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { electronLayout, electronPlatform, findInstallProblem } from '../../scripts/electron-install.cjs'

const VERSION = '99.0.0'
const script = resolve('scripts/ensure-electron.cjs')
const executables = { darwin: 'Electron.app/Contents/MacOS/Electron', linux: 'electron', win32: 'electron.exe' }
const platforms = Object.keys(executables) as Array<keyof typeof executables>

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const write = (path: string, content = 'fictício') => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content) }
const fill = (root: string, platform: string, version = VERSION) => {
  const { executable, required } = electronLayout(platform)
  for (const file of [executable, ...required]) write(join(root, 'dist', file))
  write(join(root, 'dist', 'version'), version)
}
/** Projeto fictício. O install.js falso só deixa um rastro e, se pedido, copia um dist pronto: nada é baixado. */
function project() {
  const cwd = mkdtempSync(join(tmpdir(), 'mirante-electron-'))
  dirs.push(cwd)
  const root = join(cwd, 'node_modules', 'electron')
  write(join(root, 'package.json'), JSON.stringify({ version: VERSION }))
  write(join(root, 'install.js'), `const fs = require('node:fs'), path = require('node:path')
fs.writeFileSync(path.join(__dirname, 'baixou'), '')
const ready = path.join(__dirname, 'pronto', 'dist')
if (fs.existsSync(ready)) fs.cpSync(ready, path.join(__dirname, 'dist'), { recursive: true })`)
  const run = (platform: string) => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8', env: { ...process.env, ELECTRON_INSTALL_PLATFORM: platform } })
  return { root, run, downloaded: () => existsSync(join(root, 'baixou')), marker: () => readFileSync(join(root, 'path.txt'), 'utf8') }
}

describe('caminhos do Electron por sistema', () => {
  it.each(platforms)('%s usa o executável que o Electron grava em path.txt', (platform) => {
    expect(electronLayout(platform).executable).toBe(executables[platform])
  })

  it('segue a ordem do Electron para escolher o sistema', () => {
    expect(electronPlatform({}, 'linux')).toBe('linux')
    expect(electronPlatform({ npm_config_platform: 'win32' }, 'linux')).toBe('win32')
    expect(electronPlatform({ ELECTRON_INSTALL_PLATFORM: 'darwin', npm_config_platform: 'win32' }, 'linux')).toBe('darwin')
  })

  it('recusa sistema sem versão do Electron', () => {
    expect(() => electronLayout('aix')).toThrow('aix')
  })

  it.each(platforms.flatMap((platform) => [electronLayout(platform).executable, ...electronLayout(platform).required, 'version'].map((file) => ({ platform, file }))))(
    '$platform sem $file é download incompleto', ({ platform, file }) => {
      const { root } = project()
      fill(root, platform)
      expect(findInstallProblem(root, platform, VERSION)).toBeUndefined()
      rmSync(join(root, 'dist', file))
      expect(findInstallProblem(root, platform, VERSION)).toBe(`falta ${file}`)
    })
})

describe.each(platforms)('ensure-electron em %s', (platform) => {
  it('mantém o dist válido e corrige path.txt sem baixar', () => {
    const { root, run, downloaded, marker } = project()
    fill(root, platform)
    for (const before of [undefined, 'caminho/errado']) {
      if (before) write(join(root, 'path.txt'), before)
      expect(run(platform).status).toBe(0)
      expect(marker()).toBe(executables[platform])
    }
    expect(downloaded()).toBe(false)
    expect(findInstallProblem(root, platform, VERSION)).toBeUndefined()
  })

  it('troca um dist de outra versão', () => {
    const { root, run, downloaded, marker } = project()
    fill(root, platform, '98.0.0')
    fill(join(root, 'pronto'), platform)
    expect(run(platform).status).toBe(0)
    expect(downloaded()).toBe(true)
    expect(marker()).toBe(executables[platform])
    expect(findInstallProblem(root, platform, VERSION)).toBeUndefined()
  })

  it('para com erro quando o download continua incompleto', () => {
    const { root, run, downloaded } = project()
    const result = run(platform)
    expect(downloaded()).toBe(true)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('O Electron foi baixado incompletamente')
    expect(existsSync(join(root, 'path.txt'))).toBe(false)
  })
})
