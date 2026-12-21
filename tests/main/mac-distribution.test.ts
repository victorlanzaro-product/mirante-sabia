import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
  devDependencies: Record<string, string>
  build?: { mac?: { identity?: string | null; hardenedRuntime?: boolean; target?: Array<{ target: string; arch: string[] }> }; npmRebuild?: boolean }
}

describe('distribuição macOS', () => {
  it('gera DMG arm64 sem assinatura e recompila dependências nativas para Electron', () => {
    expect(packageJson.devDependencies['electron-builder']).toBeTruthy()
    expect(packageJson.scripts['dist:mac']).toContain('electron-builder --mac dmg --arm64')
    expect(packageJson.build?.mac?.target).toContainEqual({ target: 'dmg', arch: ['arm64'] })
    expect(packageJson.build?.mac?.identity).toBeNull()
    expect(packageJson.build?.mac?.hardenedRuntime).toBe(false)
    expect(packageJson.build?.npmRebuild).toBe(true)
  })

  it('explica como abrir o app sem assinatura no macOS', () => {
    const guide = readFileSync(resolve(process.cwd(), 'docs/instalar-no-mac.md'), 'utf8')
    expect(guide).toContain('clique com o botão direito')
    expect(guide).toContain('Abrir')
    expect(guide).toContain('xattr -dr com.apple.quarantine')
  })
})
