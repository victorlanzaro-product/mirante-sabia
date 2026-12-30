import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inspectWriterCommit, parseFileChanges, integrateWriterCommit, integrateWriterCommitVerified, prepareWriterWorkspace, commitWriterWorkspace, removeWriterWorkspace } from '../../src/main/git-workspace'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

const paths: string[] = []
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

afterEach(() => {
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('isolated Git writer workspace', () => {
  it('creates an isolated worktree, commits the delivery and integrates it explicitly', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-base-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, 'README.md'), 'base\n')
    git(repository, 'add', 'README.md')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')

    const prepared = await prepareWriterWorkspace(repository, `test-${Date.now()}`)
    expect(prepared).toMatchObject({ isolation: 'git_worktree', basePath: git(repository, 'rev-parse', '--show-toplevel') })
    expect(prepared.path).not.toBe(repository)
    writeFileSync(join(prepared.path, 'DELIVERABLE.md'), 'isolated delivery\n')
    const commitSha = await commitWriterWorkspace(prepared, 'Criar entrega')
    expect(commitSha).toMatch(/^[a-f0-9]{40}$/)
    expect(existsSync(join(repository, 'DELIVERABLE.md'))).toBe(false)

    await integrateWriterCommit(repository, commitSha!)
    expect(readFileSync(join(repository, 'DELIVERABLE.md'), 'utf8')).toBe('isolated delivery\n')
    await removeWriterWorkspace(prepared)
    expect(existsSync(prepared.path)).toBe(false)
  })

  it('refuses to integrate over uncommitted operator changes', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-dirty-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, 'README.md'), 'base\n')
    git(repository, 'add', 'README.md')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    const prepared = await prepareWriterWorkspace(repository, `dirty-${Date.now()}`)
    writeFileSync(join(prepared.path, 'CHANGE.md'), 'agent\n')
    const commitSha = await commitWriterWorkspace(prepared, 'Mudança')
    writeFileSync(join(repository, 'operator.txt'), 'preserve me\n')
    await expect(integrateWriterCommit(repository, commitSha!)).rejects.toThrow('alterações não commitadas')
    expect(readFileSync(join(repository, 'operator.txt'), 'utf8')).toBe('preserve me\n')
    await removeWriterWorkspace(prepared)
  })

  it('keeps two concurrent writers isolated and integrates non-conflicting deliveries', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-parallel-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, 'README.md'), 'base\n')
    git(repository, 'add', 'README.md')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    const first = await prepareWriterWorkspace(repository, `parallel-a-${Date.now()}`)
    const second = await prepareWriterWorkspace(repository, `parallel-b-${Date.now()}`)
    writeFileSync(join(first.path, 'A.md'), 'writer A\n')
    writeFileSync(join(second.path, 'B.md'), 'writer B\n')
    const [firstCommit, secondCommit] = await Promise.all([
      commitWriterWorkspace(first, 'Entrega A'), commitWriterWorkspace(second, 'Entrega B')
    ])
    expect(existsSync(join(first.path, 'B.md'))).toBe(false)
    expect(existsSync(join(second.path, 'A.md'))).toBe(false)
    await integrateWriterCommit(repository, firstCommit!)
    await integrateWriterCommit(repository, secondCommit!)
    expect(readFileSync(join(repository, 'A.md'), 'utf8')).toBe('writer A\n')
    expect(readFileSync(join(repository, 'B.md'), 'utf8')).toBe('writer B\n')
    await Promise.all([removeWriterWorkspace(first), removeWriterWorkspace(second)])
  })

  it('amends a rejected delivery so rework remains one integrable commit', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-rework-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, 'README.md'), 'base\n')
    git(repository, 'add', 'README.md')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    const prepared = await prepareWriterWorkspace(repository, `rework-${Date.now()}`)
    writeFileSync(join(prepared.path, 'DELIVERABLE.md'), 'first attempt\n')
    const firstCommit = await commitWriterWorkspace(prepared, 'Entrega')
    writeFileSync(join(prepared.path, 'DELIVERABLE.md'), 'corrected attempt\n')
    const correctedCommit = await commitWriterWorkspace(prepared, 'Entrega corrigida')
    expect(correctedCommit).not.toBe(firstCommit)
    expect(git(prepared.path, 'rev-list', '--count', `${prepared.initialHead}..HEAD`)).toBe('1')
    await integrateWriterCommit(repository, correctedCommit!)
    expect(readFileSync(join(repository, 'DELIVERABLE.md'), 'utf8')).toBe('corrected attempt\n')
    await removeWriterWorkspace(prepared)
  })

  it('lists added, modified and removed files with line counts', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-diff-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, 'keep.txt'), 'a\nb\nc\n')
    writeFileSync(join(repository, 'gone.txt'), 'x\ny\n')
    git(repository, 'add', '-A')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    const prepared = await prepareWriterWorkspace(repository, `diff-${Date.now()}`)
    writeFileSync(join(prepared.path, 'keep.txt'), 'a\nB\nc\nd\n')
    writeFileSync(join(prepared.path, 'novo arquivo.txt'), '1\n2\n3\n')
    rmSync(join(prepared.path, 'gone.txt'))
    const commitSha = await commitWriterWorkspace(prepared, 'Diff rico')
    const diff = await inspectWriterCommit(prepared, commitSha!)
    expect(diff.fileChanges).toEqual([
      { path: 'gone.txt', status: 'deleted', additions: 0, deletions: 2 },
      { path: 'keep.txt', status: 'modified', additions: 2, deletions: 1 },
      { path: 'novo arquivo.txt', status: 'added', additions: 3, deletions: 0 }
    ])
    expect(diff.files).toHaveLength(3)
    await removeWriterWorkspace(prepared)
  })

  it('omits line counts for binary files', () => {
    expect(parseFileChanges('A\0img.bin\0', '-\t-\timg.bin\0')).toEqual([{ path: 'img.bin', status: 'added' }])
  })

  it('links git-ignored node_modules into the isolated worktree without staging or deleting the original', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-deps-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, '.gitignore'), 'node_modules/\n')
    writeFileSync(join(repository, 'README.md'), 'base\n')
    git(repository, 'add', '-A')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    mkdirSync(join(repository, 'node_modules', 'pkg-ficticio'), { recursive: true })
    writeFileSync(join(repository, 'node_modules', 'pkg-ficticio', 'index.js'), 'export const ok = true\n')

    const prepared = await prepareWriterWorkspace(repository, `deps-${Date.now()}`)
    expect(existsSync(join(prepared.path, 'node_modules', 'pkg-ficticio', 'index.js'))).toBe(true)
    expect(await commitWriterWorkspace(prepared, 'Sem mudancas reais')).toBeUndefined()

    writeFileSync(join(prepared.path, 'README.md'), 'atualizado\n')
    const commitSha = await commitWriterWorkspace(prepared, 'Com dependencias')
    const diff = await inspectWriterCommit(prepared, commitSha!)
    expect(diff.files).toEqual(['README.md'])

    await removeWriterWorkspace(prepared)
    expect(existsSync(join(repository, 'node_modules', 'pkg-ficticio', 'index.js'))).toBe(true)
  })

  it('does not link node_modules when the repository does not ignore it', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-noignore-'))
    paths.push(repository)
    git(repository, 'init')
    writeFileSync(join(repository, 'README.md'), 'base\n')
    git(repository, 'add', '-A')
    git(repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    mkdirSync(join(repository, 'node_modules', 'pkg-ficticio'), { recursive: true })
    writeFileSync(join(repository, 'node_modules', 'pkg-ficticio', 'index.js'), 'export const ok = true\n')

    const prepared = await prepareWriterWorkspace(repository, `noignore-${Date.now()}`)
    expect(existsSync(join(prepared.path, 'node_modules'))).toBe(false)
    await removeWriterWorkspace(prepared)
  })

  it('recognizes a clean commit already created by the agent inside the worktree', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-agent-commit-'))
    paths.push(repository)
    git(repository, 'init', '-b', 'main')
    git(repository, 'config', 'user.name', 'Dev Ficticio')
    git(repository, 'config', 'user.email', 'dev@example.invalid')
    writeFileSync(join(repository, 'a.txt'), 'base\n')
    git(repository, 'add', '-A')
    git(repository, 'commit', '-m', 'base')

    const prepared = await prepareWriterWorkspace(repository, `agent-commit-${Date.now()}`)
    writeFileSync(join(prepared.path, 'a.txt'), 'feito pelo agente\n')
    git(prepared.path, 'add', '-A')
    git(prepared.path, 'commit', '-m', 'feat: ajuste do agente')
    const agentSha = git(prepared.path, 'rev-parse', 'HEAD')

    const commitSha = await commitWriterWorkspace(prepared, 'Ajuste')
    expect(commitSha).toBe(agentSha)
    await removeWriterWorkspace(prepared)
  })

  it('returns undefined instead of failing when the agent commits cancel each other out', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-cancel-'))
    paths.push(repository)
    git(repository, 'init', '-b', 'main')
    git(repository, 'config', 'user.name', 'Autor Ficticio')
    git(repository, 'config', 'user.email', 'autor@example.invalid')
    writeFileSync(join(repository, 'base.txt'), 'v0\n')
    git(repository, 'add', '-A')
    git(repository, 'commit', '-m', 'base')

    const prepared = await prepareWriterWorkspace(repository, `cancel-${Date.now()}`)
    writeFileSync(join(prepared.path, 'temp.txt'), '1\n')
    git(prepared.path, 'add', '-A')
    git(prepared.path, 'commit', '-m', 'adiciona')
    git(prepared.path, 'rm', '-q', 'temp.txt')
    git(prepared.path, 'commit', '-m', 'remove')

    await expect(commitWriterWorkspace(prepared, 'Sem mudança líquida')).resolves.toBeUndefined()
  })

  it('squashes multiple agent commits in the worktree into one integrable commit using repository git identity', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'mirante-git-squash-'))
    paths.push(repository)
    git(repository, 'init', '-b', 'main')
    git(repository, 'config', 'user.name', 'Autor Ficticio')
    git(repository, 'config', 'user.email', 'autor@example.invalid')
    writeFileSync(join(repository, 'base.txt'), 'v0\n')
    git(repository, 'add', '-A')
    git(repository, 'commit', '-m', 'base')
    const baseHead = git(repository, 'rev-parse', 'HEAD')

    const prepared = await prepareWriterWorkspace(repository, `squash-${Date.now()}`)
    writeFileSync(join(prepared.path, 'first.txt'), '1\n')
    git(prepared.path, 'add', '-A')
    git(prepared.path, 'commit', '-m', 'step 1')
    writeFileSync(join(prepared.path, 'second.txt'), '2\n')
    git(prepared.path, 'add', '-A')
    git(prepared.path, 'commit', '-m', 'step 2')

    const squashedSha = await commitWriterWorkspace(prepared, 'Entrega consolidada')
    expect(squashedSha).toMatch(/^[a-f0-9]{40}$/)
    expect(git(prepared.path, 'rev-list', '--count', `${baseHead}..${squashedSha}`)).toBe('1')
    expect(git(prepared.path, 'log', '-1', '--format=%an <%ae>', squashedSha!)).toBe('Autor Ficticio <autor@example.invalid>')

    await integrateWriterCommitVerified({
      basePath: repository, worktreePath: prepared.path,
      expectedTargetBranch: 'main', expectedSourceSha: squashedSha!, expectedTargetHeadSha: baseHead
    })
    expect(readFileSync(join(repository, 'first.txt'), 'utf8')).toBe('1\n')
    expect(readFileSync(join(repository, 'second.txt'), 'utf8')).toBe('2\n')
    expect(git(repository, 'log', '-1', '--format=%cn <%ce>')).toBe('Autor Ficticio <autor@example.invalid>')
    await removeWriterWorkspace(prepared)
  })
})

describe('integração que não consegue desfazer o conflito', () => {
  // O Git falso é um script `#!/bin/sh` no PATH; o Windows não executa esse arquivo.
  it.skipIf(process.platform === 'win32')('não apaga edição feita por fora e não afirma que restaurou', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mirante-abort-'))
    const path = process.env.PATH
    try {
      const repository = join(root, 'repo'); const bin = join(root, 'bin')
      execFileSync('mkdir', ['-p', repository, bin])
      const git = (...args: string[]) => execFileSync('git', ['-C', repository, '-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
      git('init', '-b', 'main')
      await writeFile(join(repository, 'a.txt'), 'base\n'); await writeFile(join(repository, 'nota.txt'), 'original\n')
      git('add', '.'); git('commit', '-m', 'base')
      git('checkout', '-q', '-b', 'entrega'); await writeFile(join(repository, 'a.txt'), 'agente\n'); git('commit', '-qam', 'agente')
      const source = git('rev-parse', 'HEAD')
      git('checkout', '-q', 'main'); await writeFile(join(repository, 'a.txt'), 'pessoa\n'); git('commit', '-qam', 'pessoa')
      const head = git('rev-parse', 'HEAD')
      // Git fictício: durante o --abort a pessoa salva um arquivo e o comando falha.
      const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
      await writeFile(join(bin, 'git'), `#!/bin/sh\ncase "$*" in *--abort*) echo 'edição da pessoa' > '${join(repository, 'nota.txt')}'; exit 1;; esac\nexec '${real}' "$@"\n`, { mode: 0o755 })
      process.env.PATH = `${bin}:${path}`
      const failure = await integrateWriterCommitVerified({ basePath: repository, expectedTargetBranch: 'main', expectedSourceSha: source, expectedTargetHeadSha: head }).catch((error: Error) => error.message)
      expect(await readFile(join(repository, 'nota.txt'), 'utf8')).toBe('edição da pessoa\n')
      expect(failure).toMatch(/não foi possível desfazer/i)
      expect(failure).not.toMatch(/foi restaurado/i)
    } finally {
      process.env.PATH = path
      await rm(root, { recursive: true, force: true })
    }
  })
})
