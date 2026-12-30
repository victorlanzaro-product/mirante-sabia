import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readText = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

const packageJson = JSON.parse(readText('package.json')) as {
  scripts: Record<string, string>
  devDependencies: Record<string, string>
  overrides?: Record<string, string | Record<string, string>>
  build?: {
    productName?: string
    files?: string[]
    npmRebuild?: boolean
    mac?: {
      icon?: string
      identity?: string | null
      hardenedRuntime?: boolean
      target?: Array<{ target: string; arch: string[] }>
      extendInfo?: Record<string, string>
    }
  }
}

const packageLock = JSON.parse(readText('package-lock.json')) as { packages: Record<string, { version?: string }> }

describe('distribuição macOS', () => {
  it('gera DMG arm64 com assinatura ad-hoc e recompila dependências nativas para Electron', () => {
    expect(packageJson.devDependencies['electron-builder']).toBeTruthy()
    expect(packageJson.scripts['dist:mac']).toContain('electron-builder --mac dmg --arm64')
    expect(packageJson.build?.mac?.target).toContainEqual({ target: 'dmg', arch: ['arm64'] })
    expect(packageJson.build?.mac?.identity).toBe('-')
    expect(packageJson.build?.mac?.hardenedRuntime).toBe(false)
    expect(packageJson.build?.npmRebuild).toBe(true)
  })

  // Com acento em productName, o app empacotado fecha ao abrir no macOS (SIGTRAP).
  it('mantém productName em ASCII e o acento apenas no nome de exibição', () => {
    expect(packageJson.build?.productName).toMatch(/^[\x20-\x7E]+$/)
    expect(packageJson.build?.productName).toBe('Mirante Sabia')
    expect(packageJson.build?.mac?.extendInfo?.CFBundleDisplayName).toBe('Mirante Sabiá')
  })

  it('usa o ícone do Sabiá em PNG quadrado de pelo menos 512 px', () => {
    expect(packageJson.build?.mac?.icon).toBe('src/brand/sabia-512.png')
    const icon = readFileSync(resolve(process.cwd(), 'src/brand/sabia-512.png'))
    expect(icon.subarray(1, 4).toString('ascii')).toBe('PNG')
    const [width, height] = [icon.readUInt32BE(16), icon.readUInt32BE(20)]
    expect(width).toBe(height)
    expect(width).toBeGreaterThanOrEqual(512)
  })

  it('empacota apenas o build, o package.json e as dependências', () => {
    expect(packageJson.build?.files).toEqual(['out/**/*', 'package.json', 'node_modules/**/*'])
  })

  // O node-gyp 12 não funciona com o override de tar 8: a recompilação do node-pty falha sem headers em cache.
  it('recompila o node-pty com um node-gyp compatível com tar 8', () => {
    expect(packageJson.overrides?.['@electron/rebuild']).toEqual({ 'node-gyp': '^13.2.0' })
    const versions = Object.entries(packageLock.packages)
      .filter(([path]) => path.endsWith('node_modules/node-gyp'))
      .map(([, entry]) => Number(entry.version?.split('.')[0]))
    expect(versions.length).toBeGreaterThan(0)
    expect(Math.min(...versions)).toBeGreaterThanOrEqual(13)
  })

  it('explica a aprovação em Privacidade e Segurança e deixa xattr como último recurso', () => {
    const guide = readText('docs/instalar-no-mac.md')
    expect(guide).toContain('Ajustes do Sistema → Privacidade e Segurança')
    expect(guide).toContain('Abrir Mesmo Assim')
    expect(guide).toContain('Abrir')
    expect(guide).toContain('**Somente no macOS 13 e 14:**')
    expect(guide).toContain('A partir do macOS 15, isso não libera mais o app no Gatekeeper')
    expect(guide.indexOf('Ajustes do Sistema → Privacidade e Segurança')).toBeLessThan(guide.indexOf('botão direito'))
    expect(guide.indexOf('Abrir Mesmo Assim')).toBeLessThan(guide.indexOf('xattr -dr com.apple.quarantine'))
  })

  it('usa no guia o caminho real do app instalado', () => {
    const guide = readText('docs/instalar-no-mac.md')
    const appPath = `"/Applications/${packageJson.build?.productName}.app"`
    expect(guide).toContain(`xattr -dr com.apple.quarantine ${appPath}`)
    expect(guide).toContain(`codesign --verify --deep --strict ${appPath}`)
    expect(guide).not.toContain('Mirante Sabiá.app')
  })

  it('informa no guia requisitos, origem do instalador e limite do Cursor CLI, sem termos internos', () => {
    const guide = readText('docs/instalar-no-mac.md')
    expect(guide).toContain('macOS 13')
    expect(guide).toContain('Apple Silicon')
    expect(guide).toContain('https://github.com/victorlanzaro-product/mirante-sabia/releases')
    expect(guide.indexOf('npm run setup')).toBeGreaterThan(-1)
    expect(guide.indexOf('npm run setup')).toBeLessThan(guide.indexOf('npm run dist:mac'))
    expect(guide).toContain('não pode ser Dev')
    expect(guide).not.toMatch(/fase 6|Mac de teste|testes Linux/i)
  })
})
