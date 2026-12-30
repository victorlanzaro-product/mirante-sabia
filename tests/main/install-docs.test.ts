import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readText = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('notas de release da primeira abertura', () => {
  it('usa o rascunho da v0.1 com os nomes dos instaladores e sem atalho de botão direito', () => {
    const notes = readText('.github/release-notes.md')
    expect(notes).toContain('Mirante Sabia-0.1.0-arm64.dmg')
    expect(notes).toContain('Mirante Sabia Setup 0.1.0.exe')
    expect(notes).toContain('Windows 10 ou mais novo, 64 bits (x64)')
    expect(notes).toContain('arraste **Mirante Sabia** para **Aplicativos**')
    expect(notes).toContain('Abrir Mesmo Assim')
    expect(notes).toContain('Mais informações')
    expect(notes).toContain('Executar assim mesmo')
    expect(notes).toContain('O terminal embutido ainda não funciona no Windows; use o modo conversa.')
    expect(notes).toContain('[A CONFIRMAR: só vale depois da correção da issue #184')
    expect(notes).toContain('[A CONFIRMAR: revisar esta frase depois que o Mirante Dev remover a gravação em texto puro')
    expect(notes).not.toMatch(/clique direito|right-click|botão direito/i)
    expect(notes).not.toMatch(/beta experimental|Windows \(beta\)|Windows \(64-bit — beta/i)
    expect(notes).not.toContain('[A CONFIRMAR: nome do arquivo')
    expect(notes).not.toContain('[A CONFIRMAR: versão mínima do Windows')
  })

  it('lê as notas de release de um arquivo versionado e aponta para os guias com URL absoluta', () => {
    const workflow = readText('.github/workflows/release.yml')
    const notes = readText('.github/release-notes.md')
    expect(workflow).toContain('--notes-file .github/release-notes.md')
    expect(workflow).not.toContain("cat <<'EOF' > release-notes.md")
    expect(notes).toContain('https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-mac.md')
    expect(notes).toContain('https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-windows.md')
    expect(notes).not.toMatch(/\]\(docs\//)
    expect(notes).not.toMatch(/\]\(\.\.\//)
  })

  it('omite instalador Intel e rótulo de beta no Windows', () => {
    const notes = readText('.github/release-notes.md')
    expect(notes).toMatch(/Apple Silicon/)
    expect(notes).toContain('Não há versão para Mac Intel nesta versão.')
    expect(readText('.github/workflows/release.yml')).not.toContain('dist:mac:x64')
    expect(readText('.github/workflows/release.yml')).not.toContain('macos-15-intel')
    expect(readText('.github/workflows/release.yml')).not.toMatch(/beta experimental|Windows \(beta\)/i)
  })
})
