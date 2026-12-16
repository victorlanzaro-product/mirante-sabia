import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commitWriterWorkspace, configureWorktreeRoot, LEGACY_WORKTREE_ROOT, parseWorktreeInclude, prepareWriterWorkspace, removeWriterWorkspace } from '../../src/main/git-workspace'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
let base: string

// Repositório fictício com .gitignore no formato do próprio Mirante (`node_modules/` com barra).
function repository(gitignore = 'node_modules/\n.env\nconfig/local/\n') {
  const repo = join(base, 'repo')
  mkdirSync(repo)
  git(repo, 'init', '-q')
  writeFileSync(join(repo, '.gitignore'), gitignore)
  writeFileSync(join(repo, 'README.md'), 'fixture fictícia\n')
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', 'commit', '-qm', 'base')
  return repo
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'mirante-pronto-')))
  configureWorktreeRoot(join(base, 'tarefas'))
})
afterEach(() => {
  configureWorktreeRoot(LEGACY_WORKTREE_ROOT)
  rmSync(base, { recursive: true, force: true })
})

describe('Área isolada pronta para rodar', () => {
  it('liga node_modules da origem, e o link nunca entra no commit da entrega', async () => {
    const repo = repository()
    mkdirSync(join(repo, 'node_modules', 'pacote-ficticio'), { recursive: true })
    writeFileSync(join(repo, 'node_modules', 'pacote-ficticio', 'index.js'), 'module.exports = 1\n')

    const prepared = await prepareWriterWorkspace(repo, 'exec-link')
    expect(prepared.path.startsWith(join(base, 'tarefas'))).toBe(true)
    expect(lstatSync(join(prepared.path, 'node_modules')).isSymbolicLink()).toBe(true)
    expect(existsSync(join(prepared.path, 'node_modules', 'pacote-ficticio', 'index.js'))).toBe(true)

    writeFileSync(join(prepared.path, 'ENTREGA.md'), 'entrega\n')
    const sha = await commitWriterWorkspace(prepared, 'Entrega fictícia')
    expect(git(prepared.path, 'show', '--name-only', '--format=', sha!).split('\n')).toEqual(['ENTREGA.md'])

    await removeWriterWorkspace(prepared)
    expect(existsSync(prepared.path)).toBe(false)
    expect(existsSync(join(repo, 'node_modules', 'pacote-ficticio', 'index.js'))).toBe(true)
  })

  it('sem nenhuma mudança do agente, o link sozinho não vira commit', async () => {
    const repo = repository()
    mkdirSync(join(repo, 'node_modules'))
    const prepared = await prepareWriterWorkspace(repo, 'exec-vazio')
    await expect(commitWriterWorkspace(prepared, 'Nada')).resolves.toBeUndefined()
    await removeWriterWorkspace(prepared)
  })

  it('copia o que o .worktreeinclude lista, só se o Git ignora na origem', async () => {
    const repo = repository()
    writeFileSync(join(repo, '.env'), 'CHAVE_FICTICIA=1\n')
    mkdirSync(join(repo, 'config', 'local'), { recursive: true })
    writeFileSync(join(repo, 'config', 'local', 'dev.json'), '{}\n')
    writeFileSync(join(repo, 'rastreado.txt'), 'nao ignorado\n')
    writeFileSync(join(repo, '.worktreeinclude'), '# arquivos locais\n.env\nconfig/local/\nrastreado.txt\n../fora\n/abs\n*.log\n')

    const prepared = await prepareWriterWorkspace(repo, 'exec-include')
    expect(readFileSync(join(prepared.path, '.env'), 'utf8')).toBe('CHAVE_FICTICIA=1\n')
    expect(lstatSync(join(prepared.path, '.env')).isSymbolicLink()).toBe(false)
    expect(existsSync(join(prepared.path, 'config', 'local', 'dev.json'))).toBe(true)
    expect(existsSync(join(prepared.path, 'rastreado.txt'))).toBe(false)

    writeFileSync(join(prepared.path, 'ENTREGA.md'), 'entrega\n')
    const sha = await commitWriterWorkspace(prepared, 'Entrega')
    expect(git(prepared.path, 'show', '--name-only', '--format=', sha!).split('\n')).toEqual(['ENTREGA.md'])
    await removeWriterWorkspace(prepared)
  })

  it('dois repositórios com o mesmo nome não dividem pasta', async () => {
    const a = repository()
    const other = join(base, 'outro')
    mkdirSync(other)
    const b = join(other, 'repo')
    mkdirSync(b)
    git(b, 'init', '-q')
    writeFileSync(join(b, 'x'), 'x')
    git(b, 'add', '.')
    git(b, '-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', 'commit', '-qm', 'base')
    const pa = await prepareWriterWorkspace(a, 'mesmo-id')
    const pb = await prepareWriterWorkspace(b, 'mesmo-id')
    expect(pa.path).not.toBe(pb.path)
    await removeWriterWorkspace(pa)
    await removeWriterWorkspace(pb)
  })

  it('.worktreeinclude recusa caminho absoluto, `..`, curinga e linhas repetidas', () => {
    expect(parseWorktreeInclude('.env\n\n# c\n.env\n/etc/passwd\n../x\na/../../b\n*.pem\nconfig/\n')).toEqual(['.env', 'config'])
  })
})
