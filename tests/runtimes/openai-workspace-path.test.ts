import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hasBlockedGitSegment,
  isBlockedGitSegment,
  normalizePathSegment,
  readWorkspaceFile,
  resolveInsideWorkspace,
  writeWorkspaceFile
} from '../../src/runtimes/openai/workspace-path'

describe('sandbox de caminhos do adapter OpenAI', () => {
  const dirs: string[] = []

  afterEach(async () => {
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true })
    }
  })

  async function tempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), prefix))
    dirs.push(dir)
    return dir
  }

  it('normaliza segmentos .git no estilo Windows e nomes 8.3', () => {
    expect(normalizePathSegment('.git.')).toBe('.git')
    expect(normalizePathSegment('.git ')).toBe('.git')
    expect(normalizePathSegment('.git. .')).toBe('.git')
    expect(isBlockedGitSegment('.git')).toBe(true)
    expect(isBlockedGitSegment('.GIT')).toBe(true)
    expect(isBlockedGitSegment('.git.')).toBe(true)
    expect(isBlockedGitSegment('.git ')).toBe(true)
    expect(isBlockedGitSegment('.git. ')).toBe(true)
    expect(isBlockedGitSegment('GIT~1')).toBe(true)
    expect(isBlockedGitSegment('git~2')).toBe(true)
    expect(isBlockedGitSegment('.git~1')).toBe(true)
    expect(isBlockedGitSegment('src')).toBe(false)
    expect(isBlockedGitSegment('.gitignore')).toBe(false)
    expect(isBlockedGitSegment('.git::$DATA')).toBe(true)
    expect(isBlockedGitSegment('.git.::$DATA')).toBe(true)
    expect(isBlockedGitSegment('GIT~1::$DATA')).toBe(true)
    expect(isBlockedGitSegment('.git:$DATA')).toBe(true)
    expect(normalizePathSegment('C:')).toBe('C:')
    expect(isBlockedGitSegment('C:')).toBe(false)

    const root = '/tmp/workspace-ficticio'
    expect(hasBlockedGitSegment(root, `${root}/.git./config`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}/.git /hooks/pre-commit`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}/GIT~1/config`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}\\.git\\config`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}/.git::$DATA`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}/.git.::$DATA/config`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}/GIT~1::$DATA`)).toBe(true)
    expect(hasBlockedGitSegment(root, `${root}/src/index.ts`)).toBe(false)
  })

  it('bloqueia .git com ponto/espaço final, nome 8.3, barra invertida e caminho absoluto', async () => {
    const workspace = await tempDir('mirante-openai-winpath-')
    await mkdir(join(workspace, '.git', 'hooks'), { recursive: true })
    await writeFile(join(workspace, '.git', 'config'), '[core]\n', 'utf8')
    await writeFile(join(workspace, 'ok.txt'), 'permitido', 'utf8')

    const blocked = [
      '.git/config',
      '.git./config',
      '.git /config',
      '.GIT./config',
      'GIT~1/config',
      '.git\\config',
      '.git\\hooks\\pre-commit',
      '.git::$DATA',
      '.git.::$DATA/config',
      'GIT~1::$DATA',
      join(workspace, '.git', 'config')
    ]
    for (const target of blocked) {
      await expect(resolveInsideWorkspace(workspace, target), target).rejects.toThrow(/\.git|fora do workspace|inválido/)
    }

    await expect(resolveInsideWorkspace(workspace, '/etc/passwd')).rejects.toThrow(/fora do workspace/)
    if (process.platform === 'win32') {
      await expect(resolveInsideWorkspace(workspace, 'C:\\Windows\\notepad.exe')).rejects.toThrow(/fora do workspace/)
      await expect(resolveInsideWorkspace(workspace, '\\\\localhost\\C$\\Windows\\notepad.exe')).rejects.toThrow(/fora do workspace/)
    }
    const allowed = await resolveInsideWorkspace(workspace, 'ok.txt')
    expect(allowed.fullPath.endsWith('ok.txt')).toBe(true)
  })

  it('bloqueia escrita por hard link e não altera o arquivo externo', async () => {
    const outside = await tempDir('mirante-openai-hard-out-')
    const workspace = await tempDir('mirante-openai-hard-ws-')
    const outsideFile = join(outside, 'segredo.txt')
    const hardLink = join(workspace, 'atalho.txt')
    await writeFile(outsideFile, 'conteudo-externo', 'utf8')
    await link(outsideFile, hardLink)

    const { root, fullPath } = await resolveInsideWorkspace(workspace, 'atalho.txt', { forWrite: true })
    await expect(writeWorkspaceFile(root, fullPath, 'sobrescrito')).rejects.toThrow(/hard link/)
    // A leitura de um hard link cujo nome está no workspace não grava outro inode.
    expect(await readWorkspaceFile(root, fullPath, 1024)).toBe('conteudo-externo')
    expect(await readFile(outsideFile, 'utf8')).toBe('conteudo-externo')
  })

  it('lê hard link interno legítimo entre dois arquivos do workspace', async () => {
    const workspace = await tempDir('mirante-openai-hard-in-')
    await writeFile(join(workspace, 'origem.txt'), 'mesmo-inode', 'utf8')
    await link(join(workspace, 'origem.txt'), join(workspace, 'copia.txt'))
    const { root, fullPath } = await resolveInsideWorkspace(workspace, 'copia.txt')
    expect(await readWorkspaceFile(root, fullPath, 1024)).toBe('mesmo-inode')
  })

  it('não grava fora do workspace quando o diretório pai já é um symlink', async () => {
    const outside = await tempDir('mirante-openai-junc-out-')
    const workspace = await tempDir('mirante-openai-junc-ws-')
    await symlink(outside, join(workspace, 'pasta-link'))

    await expect(
      resolveInsideWorkspace(workspace, 'pasta-link/fuga.txt', { forWrite: true })
    ).rejects.toThrow(/fora do workspace|links simbólicos/)
    await expect(readFile(join(outside, 'fuga.txt'), 'utf8')).rejects.toThrow()
  })

  it('recusa a escrita se o diretório pai for trocado por symlink antes do open', async () => {
    const outside = await tempDir('mirante-openai-toctou-out-')
    const workspace = await tempDir('mirante-openai-toctou-ws-')
    const parent = join(workspace, 'sub')
    await mkdir(parent)
    const { root, fullPath } = await resolveInsideWorkspace(workspace, 'sub/arquivo.txt', { forWrite: true })

    await rm(parent, { recursive: true, force: true })
    await symlink(outside, parent)

    await expect(writeWorkspaceFile(root, fullPath, 'nao-deve-vazar')).rejects.toThrow(/fora do workspace|links simbólicos|não é permitido|ELOOP|symbolic/)
    await expect(readFile(join(outside, 'arquivo.txt'), 'utf8')).rejects.toThrow()
  })

  it('não vaza escrita quando o diretório pai oscila para symlink durante a corrida', async () => {
    const outside = await tempDir('mirante-openai-race-out-')
    const workspace = await tempDir('mirante-openai-race-ws-')
    const parent = join(workspace, 'sub')
    await mkdir(parent)
    const { root, fullPath } = await resolveInsideWorkspace(workspace, 'sub/arquivo.txt', { forWrite: true })

    let stop = false
    const racer = (async () => {
      while (!stop) {
        try { await rm(parent, { recursive: true, force: true }) } catch { /* corrida esperada */ }
        try { await symlink(outside, parent) } catch { /* corrida esperada */ }
        try { await rm(parent, { force: true }) } catch { /* corrida esperada */ }
        try { await mkdir(parent) } catch { /* corrida esperada */ }
      }
    })()

    try {
      for (let i = 0; i < 40; i++) {
        try {
          await writeWorkspaceFile(root, fullPath, `tentativa-${i}`)
        } catch {
          /* falha fechada durante a troca */
        }
      }
    } finally {
      stop = true
      await racer
    }

    const leaked = await readFile(join(outside, 'arquivo.txt'), 'utf8').catch(() => '')
    expect(leaked).toBe('')
  })

  it('grava arquivo novo dentro do workspace depois de criar pastas intermediárias', async () => {
    const workspace = await tempDir('mirante-openai-write-ok-')
    const { root, fullPath } = await resolveInsideWorkspace(workspace, 'a/b/c.txt', { forWrite: true })
    await writeWorkspaceFile(root, fullPath, 'dentro')
    expect(await readFile(join(workspace, 'a', 'b', 'c.txt'), 'utf8')).toBe('dentro')
  })
})
