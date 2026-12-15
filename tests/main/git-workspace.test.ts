import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { inspectWriterCommit, parseFileChanges, integrateWriterCommit, prepareWriterWorkspace, commitWriterWorkspace, removeWriterWorkspace } from '../../src/main/git-workspace'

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
})
