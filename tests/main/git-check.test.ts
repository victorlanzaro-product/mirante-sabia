import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isGitAvailable } from '../../src/main/git-check'
import { createProjectCloneService } from '../../src/main/project-clone'
import { inspectProjectFolder, validateProjectFolder } from '../../src/main/project-service'
import type { ExecOutcome } from '../../src/main/executables'
import { GIT_MISSING_REASON, isGitMissingError } from '../../src/shared/git-missing'

const exit = (code: number): ExecOutcome => ({ kind: 'exit', code, stdout: '', stderr: '' })

describe('Git no computador', () => {
  const check = async (git: string | undefined, answers: Record<string, ExecOutcome>, platform: NodeJS.Platform = 'darwin') => {
    const ran: string[] = []
    const available = await isGitAvailable({ platform, resolveExecutable: () => git, exec: async (file) => { ran.push(file); return answers[file] ?? exit(0) } })
    return { available, ran }
  }

  it('sem o arquivo, falta o Git e nada roda', async () => {
    expect(await check(undefined, {})).toEqual({ available: false, ran: [] })
  })

  it('no Mac sem as ferramentas da Apple, o atalho existe mas não é executado', async () => {
    expect(await check('/usr/bin/git', { '/usr/bin/xcode-select': exit(2) })).toEqual({ available: false, ran: ['/usr/bin/xcode-select'] })
  })

  it('atalho que existe e falha ao rodar conta como falta', async () => {
    expect((await check('/usr/bin/git', { '/usr/bin/git': exit(1) })).available).toBe(false)
    expect((await check('/usr/bin/git', { '/usr/bin/git': { kind: 'timeout' } })).available).toBe(false)
  })

  it('com as ferramentas da Apple ou com o Git do Homebrew, está pronto', async () => {
    expect((await check('/usr/bin/git', {})).available).toBe(true)
    expect(await check('/opt/homebrew/bin/git', {})).toEqual({ available: true, ran: ['/opt/homebrew/bin/git'] })
  })
})

// O Git falso é um script `#!/bin/sh`; no Windows o PATH só encontra `git.exe` ou `git.cmd`.
describe.skipIf(process.platform === 'win32')('projeto num computador sem Git', () => {
  let root: string
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'mirante-sem-git-')))
    mkdirSync(join(root, 'bin'))
    // Como o atalho da Apple: existe, mas falha ao rodar.
    writeFileSync(join(root, 'bin', 'git'), '#!/bin/sh\necho "xcrun: error: invalid active developer path" >&2\nexit 1\n', { mode: 0o755 })
    vi.stubEnv('PATH', join(root, 'bin'))
  })
  afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }) })

  it('abrir pasta diz que falta o Git, não que a pasta está errada', async () => {
    const failure = await validateProjectFolder(root).catch((error: unknown) => error)
    expect(isGitMissingError(failure)).toBe(true)
    expect(String(failure)).not.toContain('não é um repositório')
  })

  it('a inspeção avisa mesmo sem projeto aberto e volta ao normal quando o Git chega', async () => {
    expect(await inspectProjectFolder()).toEqual({ hasGit: false, gitMissing: true })
    expect(await inspectProjectFolder(root)).toEqual({ workspacePath: root, hasGit: false, gitMissing: true })
    writeFileSync(join(root, 'bin', 'git'), '#!/bin/sh\necho "git version 2.50.1"\n', { mode: 0o755 })
    expect(await inspectProjectFolder()).toEqual({ hasGit: false })
  })

  it('baixar do GitHub avisa antes de criar qualquer pasta', async () => {
    const service = createProjectCloneService({ stagingRoot: join(root, 'staging'), pickParent: async () => root, openFolder: async () => { throw new Error('não deveria abrir') }, publish: () => {}, sourceEnv: process.env })
    await service.chooseParent()
    await expect(service.startClone({ url: 'https://github.com/dono-ficticio/projeto' })).rejects.toThrow(GIT_MISSING_REASON)
    // A tentativa seguinte não fica presa em "já estou baixando".
    await expect(service.startClone({ url: 'https://github.com/dono-ficticio/projeto' })).rejects.toThrow(GIT_MISSING_REASON)
  })
})
