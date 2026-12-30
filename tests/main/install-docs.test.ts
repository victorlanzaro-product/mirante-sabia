import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readText = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

const macSteps = [
  'Abra o `.dmg` e arraste o Mirante Sabia para Aplicativos.',
  'Dê dois cliques nele. O macOS vai avisar que não pode verificar o app. Isso é esperado, porque o Mirante ainda não tem a assinatura paga da Apple. Feche o aviso.',
  'Vá em Ajustes do Sistema > Privacidade e Segurança e role até Segurança.',
  'Clique em "Abrir Mesmo Assim". O botão fica disponível por cerca de 1 hora depois do passo 2.',
  'Quando o aviso aparecer de novo, clique em "Abrir" e digite sua senha se o Mac pedir.',
  'Nas próximas vezes, é só abrir normalmente.',
  'Se o botão não aparecer, tente abrir de novo.',
]

const windowsSteps = [
  'Abra o `.exe`.',
  'Em "O Windows protegeu o computador", clique em "Mais informações".',
  'Confira se o arquivo veio das Releases do Mirante Sabiá e clique em "Executar assim mesmo".',
  'Siga o instalador.',
]

describe('notas de release da primeira abertura', () => {
  it('traz o passo a passo do Mac e do Windows, sem rótulo de beta no Windows', () => {
    const notes = readText('.github/release-notes.md')
    for (const step of macSteps) expect(notes).toContain(step)
    for (const step of windowsSteps) expect(notes).toContain(step)
    expect(notes).toContain('Problemas conhecidos')
    expect(notes).toMatch(/terminal embutido não funciona/)
    expect(notes).not.toMatch(/clique direito|right-click|botão direito/i)
    expect(notes).not.toMatch(/beta experimental|Windows \(beta\)|Windows \(64-bit — beta/i)
  })

  it('lê as notas de release de um arquivo versionado e aponta para os guias com URL absoluta', () => {
    const workflow = readText('.github/workflows/release.yml')
    const notes = readText('.github/release-notes.md')
    expect(workflow).toContain('--notes-file .github/release-notes.md')
    expect(workflow).not.toContain("cat <<'EOF' > release-notes.md")
    expect(notes).toContain('https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-mac.md')
    expect(notes).toContain('https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-windows.md')
    expect(notes).toContain('salva a chave sem criptografia')
    expect(notes).not.toMatch(/\]\(docs\//)
    expect(notes).not.toMatch(/\]\(\.\.\//)
  })

  it('trata o Mac com Apple Silicon como plataforma principal e omite instalador Intel', () => {
    const notes = readText('.github/release-notes.md')
    expect(notes).toMatch(/Apple Silicon/)
    expect(notes).toContain('plataforma principal')
    expect(notes).not.toMatch(/macOS Intel|Intel `x64`|processador Intel|Mac Intel/i)
    expect(readText('.github/workflows/release.yml')).not.toContain('dist:mac:x64')
    expect(readText('.github/workflows/release.yml')).not.toContain('macos-15-intel')
    expect(readText('.github/workflows/release.yml')).not.toMatch(/beta experimental|Windows \(beta\)/i)
  })
})
