import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { chmod, mkdtemp, mkdir, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Project } from '../../src/shared/domain'
import { createProjectCloneService, type CloneProgress, type ProjectCloneDeps } from '../../src/main/project-clone'
import { getGitCloneFailureMessage } from '../../src/main/git-clone-failure'

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Fictício', '-c', 'user.email=ficticio@example.invalid', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
const localRemoteSpawn: typeof spawn = (command, args, options) => {
  const cloneAt = args.indexOf('clone')
  const localOnlyArgs = [...args.slice(0, cloneAt), '-c', 'protocol.file.allow=always', ...args.slice(cloneAt)]
  return spawn(command, localOnlyArgs, options)
}
const waitUntil = async (predicate: () => boolean, timeoutMs = 5000) => {
  const end = Date.now() + timeoutMs
  while (!predicate() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 10))
  expect(predicate()).toBe(true)
}
describe('createProjectCloneService', () => {
  let root: string
  let parent: string
  let stagingRoot: string
  let remote: string
  let progress: CloneProgress[]
  let opened: string[]
  let service: ReturnType<typeof createProjectCloneService>
  const sourceEnv = { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_TOKEN: 'nao-repassar', ANTHROPIC_API_KEY: 'tambem-nao' }
  const makeService = (deps: Omit<ProjectCloneDeps, 'stagingRoot' | 'renameStaging'> & Partial<Pick<ProjectCloneDeps, 'renameStaging'>>) => createProjectCloneService({
    stagingRoot,
    ...deps
  })

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'mirante-clone-test-')))
    parent = join(root, 'destinos')
    stagingRoot = join(root, 'clone-staging')
    await mkdir(parent)
    remote = join(root, 'repo-bare.git')
    const source = join(root, 'fonte')
    await mkdir(source)
    git(source, 'init', '-q')
    await writeFile(join(source, 'README.md'), 'projeto fictício\n')
    git(source, 'add', 'README.md')
    git(source, 'commit', '-qm', 'init')
    execFileSync('git', ['init', '--bare', '-q', remote], { stdio: 'pipe' })
    git(source, 'push', '-q', remote, 'HEAD:main')
    execFileSync('git', ['--git-dir', remote, 'symbolic-ref', 'HEAD', 'refs/heads/main'], { stdio: 'pipe' })
    progress = []
    opened = []
    service = makeService({
      pickParent: async () => parent,
      openFolder: async (folder) => { opened.push(folder); return { id: 'fixture' } as Project },
      publish: (event) => progress.push(event),
      sourceEnv,
      spawnProcess: localRemoteSpawn,
      resolveRemote: () => remote,
      newId: () => 'clone-fixture'
    })
  })

  afterEach(async () => { await rm(root, { recursive: true, force: true }) })

  it.skipIf(process.platform === 'win32')('recusa a raiz de staging existente sem modo privado 0700', async () => {
    await service.chooseParent()
    await mkdir(stagingRoot, { mode: 0o755 })
    await chmod(stagingRoot, 0o755)
    await expect(service.startClone({ url: 'https://github.com/o/r' })).rejects.toThrow('Não consegui preparar uma pasta privada')
    expect(await readdir(parent)).toEqual([])
  })

  it('recusa uma raiz de staging que seja link simbólico', async () => {
    await service.chooseParent()
    const target = join(root, 'target-staging')
    await mkdir(target, { mode: 0o700 })
    await symlink(target, stagingRoot)
    await expect(service.startClone({ url: 'https://github.com/o/r' })).rejects.toThrow('Não consegui preparar uma pasta privada')
    expect(await readdir(target)).toEqual([])
    expect(await readdir(parent)).toEqual([])
  })

  it('baixa de um remoto bare local e abre a pasta uma vez sem ecoar a URL', async () => {
    expect(await service.chooseParent()).toBe('destinos')
    const started = await service.startClone({ url: 'https://github.com/o/r.git' })
    expect(started).toEqual({ cloneId: 'clone-fixture', targetName: 'r' })
    await waitUntil(() => progress.some((event) => event.phase === 'done'))
    expect(opened).toEqual([join(parent, 'r')])
    expect((await readFile(join(parent, 'r', 'README.md'), 'utf8'))).toContain('projeto fictício')
    expect(JSON.stringify(progress)).not.toContain('https://github.com')
  })

  it.each(['empty-directory', 'directory', 'file', 'symlink'] as const)('preserva qualquer destino preexistente: %s', async (kind) => {
    await service.chooseParent()
    const destination = join(parent, 'r')
    const outside = join(root, 'fora')
    if (kind === 'empty-directory') await mkdir(destination)
    if (kind === 'directory') { await mkdir(destination); await writeFile(join(destination, 'keep'), 'não tocar') }
    if (kind === 'file') await writeFile(destination, 'arquivo intacto')
    if (kind === 'symlink') { await writeFile(outside, 'alvo intacto'); await symlink(outside, destination) }
    await expect(service.startClone({ url: 'https://github.com/o/r' })).rejects.toThrow('Já existe uma pasta chamada "r"')
    expect(opened).toEqual([])
    if (kind === 'empty-directory') expect(await readdir(destination)).toEqual([])
    if (kind === 'directory') expect(await readFile(join(destination, 'keep'), 'utf8')).toBe('não tocar')
    if (kind === 'file') expect(await readFile(destination, 'utf8')).toBe('arquivo intacto')
    if (kind === 'symlink') expect(await readFile(outside, 'utf8')).toBe('alvo intacto')
  })

  it('não inicia o Git quando o endereço contém credencial', async () => {
    await service.chooseParent()
    await expect(service.startClone({ url: 'https://victor:senha-ficticia@github.com/o/r' })).rejects.toThrow('Tire usuário, senha ou token')
    expect(progress).toEqual([])
    expect(opened).toEqual([])
  })

  it('não usa credenciais do ambiente e mostra progresso seguro', async () => {
    let passedEnv: NodeJS.ProcessEnv = {}
    service = makeService({
      pickParent: async () => parent,
      openFolder: async (folder) => { opened.push(folder); return { id: 'fixture' } as Project },
      publish: (event) => progress.push(event),
      sourceEnv,
      newId: () => 'env-clone',
      spawnProcess: ((_command: string, _args: readonly string[], options: Parameters<typeof spawn>[2]) => {
        passedEnv = options?.env ?? {}
        return spawn(process.execPath, ['-e', 'process.stderr.write("Receiving objects: 42%\\n")'], options)
      }) as typeof spawn
    })
    await service.chooseParent()
    await service.startClone({ url: 'https://github.com/o/r' })
    await waitUntil(() => progress.some((event) => event.phase === 'done'))
    expect(passedEnv.GIT_TERMINAL_PROMPT).toBe('0')
    expect(passedEnv.GIT_ASKPASS).toBe('/usr/bin/true')
    expect(passedEnv.GIT_SSH_COMMAND).toContain('BatchMode=yes')
    expect(passedEnv.GITHUB_TOKEN).toBeUndefined()
    expect(passedEnv.ANTHROPIC_API_KEY).toBeUndefined()
    expect(progress.some((event) => event.phase === 'receiving' && event.percent === 42)).toBe(true)
    expect(JSON.stringify(progress)).not.toContain(remote)
  })

  it('cancela e remove só a pasta temporária, sem deixar nada no destino', async () => {
    await service.chooseParent()
    const neighbor = join(parent, 'vizinha.txt')
    await writeFile(neighbor, 'preservar')
    service = makeService({
      pickParent: async () => parent,
      openFolder: async () => ({ id: 'fixture' } as Project),
      publish: (event) => progress.push(event),
      sourceEnv,
      newId: () => 'slow-clone',
      spawnProcess: ((_command: string, _args: readonly string[], options: Parameters<typeof spawn>[2]) => spawn(process.execPath, ['-e', 'process.stderr.write("Receiving objects: 1%\\n"); setInterval(() => {}, 1000)'], options)) as typeof spawn
    })
    await service.chooseParent()
    const started = await service.startClone({ url: 'https://github.com/o/r' })
    await service.cancelClone({ cloneId: started.cloneId })
    await waitUntil(() => progress.some((event) => event.phase === 'cancelled'))
    expect(await readFile(neighbor, 'utf8')).toBe('preservar')
    expect(await readdir(parent)).toEqual(['vizinha.txt'])
    expect(await readdir(stagingRoot)).toEqual([])
    expect(progress.find((event) => event.phase === 'cancelled')?.message).toBe('Download cancelado. Nada ficou na pasta.')
  })

  it('não segue um link trocado no destino durante uma falha', async () => {
    await service.chooseParent()
    const outside = join(root, 'outside.txt')
    await writeFile(outside, 'manter')
    service = makeService({
      pickParent: async () => parent,
      openFolder: async () => ({ id: 'fixture' } as Project),
      publish: (event) => progress.push(event),
      sourceEnv,
      resolveRemote: () => remote,
      spawnProcess: ((_command: string, _args: readonly string[], options: Parameters<typeof spawn>[2]) => spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(1), 300)'], options)) as typeof spawn
    })
    await service.chooseParent()
    await service.startClone({ url: 'https://github.com/o/r' })
    await rm(join(parent, 'r'), { recursive: true, force: true })
    await symlink(outside, join(parent, 'r'))
    await waitUntil(() => progress.some((event) => event.phase === 'failed'))
    expect(await readFile(outside, 'utf8')).toBe('manter')
  })

  it('preserva uma pasta substituta criada durante o clone quando rename falha e limpa o temporário', async () => {
    await service.chooseParent()
    service = makeService({
      pickParent: async () => parent,
      openFolder: async () => ({ id: 'fixture' } as Project),
      publish: (event) => progress.push(event),
      sourceEnv,
      spawnProcess: localRemoteSpawn,
      resolveRemote: () => remote,
      renameStaging: async (source, destination) => {
        await mkdir(destination)
        await writeFile(join(destination, 'keep'), 'preservar')
        await rename(source, destination)
      }
    })
    await service.chooseParent()
    await service.startClone({ url: 'https://github.com/o/r' })
    await waitUntil(() => progress.some((event) => event.phase === 'failed'))
    expect(await readFile(join(parent, 'r', 'keep'), 'utf8')).toBe('preservar')
    expect(await readdir(stagingRoot)).toEqual([])
    expect(progress.find((event) => event.phase === 'failed')?.message).toBe('Já existe uma pasta chamada "r" aqui. Escolha outra pasta ou apague a antiga você mesmo.')
  })

  it('permite tentar de novo depois de cancelar sem deixar um clone incompleto', async () => {
    let spawnCount = 0
    service = makeService({
      pickParent: async () => parent,
      openFolder: async (folder) => { opened.push(folder); return { id: 'fixture' } as Project },
      publish: (event) => progress.push(event),
      sourceEnv,
      resolveRemote: () => remote,
      spawnProcess: ((_command: string, args: readonly string[], options: Parameters<typeof spawn>[2]) => {
        spawnCount += 1
        return spawnCount === 1
          ? spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options)
          : localRemoteSpawn('git', args, options)
      }) as typeof spawn
    })
    await service.chooseParent()
    const first = await service.startClone({ url: 'https://github.com/o/r' })
    await service.cancelClone({ cloneId: first.cloneId })
    expect(await readdir(parent)).toEqual([])
    expect(await readdir(stagingRoot)).toEqual([])

    const retry = await service.startClone({ url: 'https://github.com/o/r' })
    await waitUntil(() => progress.some((event) => event.phase === 'done' && event.cloneId === retry.cloneId))
    expect(opened).toEqual([join(parent, 'r')])
    expect(await readFile(join(parent, 'r', 'README.md'), 'utf8')).toContain('projeto fictício')
  })

  it('recusa um segundo download enquanto o primeiro está ativo', async () => {
    await service.chooseParent()
    service = makeService({
      pickParent: async () => parent,
      openFolder: async () => ({ id: 'fixture' } as Project),
      publish: (event) => progress.push(event),
      sourceEnv,
      newId: () => 'busy-clone',
      spawnProcess: ((_command: string, _args: readonly string[], options: Parameters<typeof spawn>[2]) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options)) as typeof spawn
    })
    await service.chooseParent()
    await service.startClone({ url: 'https://github.com/o/r' })
    await expect(service.startClone({ url: 'https://github.com/o/other' })).rejects.toThrow('Já estou baixando um projeto.')
    await service.shutdown()
    await waitUntil(() => progress.some((event) => event.phase === 'cancelled'))
  })

  it('reserva o slot antes de qualquer espera e só inicia um clone concorrente', async () => {
    let spawnCount = 0
    service = makeService({
      pickParent: async () => parent,
      openFolder: async () => ({ id: 'fixture' } as Project),
      publish: (event) => progress.push(event),
      sourceEnv,
      newId: () => 'single-clone',
      spawnProcess: ((_command: string, _args: readonly string[], options: Parameters<typeof spawn>[2]) => {
        spawnCount += 1
        return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options)
      }) as typeof spawn
    })
    await service.chooseParent()

    const first = service.startClone({ url: 'https://github.com/o/r' })
    const second = service.startClone({ url: 'https://github.com/o/other' })
    await expect(second).rejects.toThrow('Já estou baixando um projeto.')
    await expect(first).resolves.toMatchObject({ cloneId: 'single-clone', targetName: 'r' })
    expect(spawnCount).toBe(1)

    await service.shutdown()
    await waitUntil(() => progress.some((event) => event.phase === 'cancelled'))
  })

  it('mantém o projeto vazio baixado e dá uma mensagem acionável', async () => {
    const empty = join(root, 'vazio.git')
    execFileSync('git', ['init', '--bare', '-q', empty], { stdio: 'pipe' })
    service = makeService({
      pickParent: async () => parent,
      openFolder: async () => { throw new Error('project path rejected: repositório Git sem commits') },
      publish: (event) => progress.push(event),
      sourceEnv,
      spawnProcess: localRemoteSpawn,
      resolveRemote: () => empty
    })
    await service.chooseParent()
    await service.startClone({ url: 'https://github.com/o/r' })
    await waitUntil(() => progress.some((event) => event.phase === 'failed'))
    expect(progress.at(-1)?.message).toBe('O projeto foi baixado, mas está vazio. Faça o primeiro commit e abra a pasta.')
    expect(await realpath(join(parent, 'r'))).toBe(join(parent, 'r'))
  })
})

describe('getGitCloneFailureMessage', () => {
  it.each([
    ['fatal: repository not found https://github.com/o/r', 'Não consegui acessar este projeto.'],
    ['fatal: could not read Username for https://github.com/o/r: terminal prompts disabled', 'Não consegui acessar este projeto.'],
    ['fatal: Authentication failed for https://github.com/o/r', 'Não consegui acessar este projeto.'],
    ['fatal: Permission denied (publickey) git@github.com:o/r', 'Não consegui acessar este projeto.'],
    ["fatal: unable to access 'https://github.com/o/r': Could not resolve host", 'Sem conexão com o GitHub agora.'],
    ['fatal: Host key verification failed for git@github.com:o/r', 'Este computador ainda não conhece o servidor']
  ])('traduz erro sem repetir o endereço (%s)', (stderr, expected) => {
    const message = getGitCloneFailureMessage(stderr)
    expect(message).toContain(expected)
    expect(message).not.toContain('github.com/o/r')
  })
})
