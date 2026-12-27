import { execFile } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { isGitMissingError } from '../shared/git-missing'
import { requireGit } from './git-check'
import { redactBounded } from './redaction'

const unpublished = 'Há commits locais que ainda não estão no GitHub. Envie-os antes de abrir o PR, para não publicar trabalho sem querer.'
const validSha = (value: string) => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value)

export function repositoryName(url: string) {
  return /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1]
}

async function run(cwd: string, command: string, args: string[], input = '') {
  // O `gh` também chama o Git por conta própria: os dois passam pela mesma checagem.
  await requireGit()
  return new Promise<string>((resolve, reject) => {
    const child = execFile(command, args, {
      cwd, shell: false, timeout: 120_000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GIT_NO_REPLACE_OBJECTS: '1', GH_HOST: 'github.com' }
    }, (error, stdout) => error ? reject(error) : resolve(stdout))
    // O comando pode terminar sem ler a entrada (EPIPE). Quem decide se deu certo é o código de saída.
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => { if (error.code !== 'EPIPE') reject(error) })
    if (input) child.stdin?.end(input)
    else child.stdin?.end()
  })
}

export function createGitHub(cli = 'gh') {
  const git = async (cwd: string, ...args: string[]) => (await run(cwd, 'git', args)).trim()
  async function repository(cwd: string) {
    const fetchUrl = await git(cwd, 'remote', 'get-url', 'origin').catch((error) => { if (isGitMissingError(error)) throw error; return '' })
    const name = repositoryName(fetchUrl)
    if (!name) return undefined
    const pushUrl = await git(cwd, 'remote', 'get-url', '--push', '--all', 'origin')
    if (repositoryName(pushUrl) !== name) throw Error('O destino de envio difere do repositório de origem.')
    return name
  }
  async function contains(cwd: string, sha: string, ref = 'HEAD') {
    if (!validSha(sha)) return false
    return git(cwd, 'merge-base', '--is-ancestor', sha, ref).then(() => true, () => false)
  }
  async function checkBranch(cwd: string, sha: string, branch: string) {
    if (!validSha(sha) || !/^mirante\/[a-z0-9-]+$/.test(branch)) throw Error('Entrega inválida.')
    const remote = await git(cwd, 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch)
    if (remote && remote.split(/\s/)[0] !== sha) throw Error('A branch ' + branch + ' já existe no GitHub com outro conteúdo.')
    return Boolean(remote)
  }
  async function pushUpdate(cwd: string, previous: string, sha: string, branch: string, repo: string) {
    if (!validSha(previous) || !validSha(sha) || !/^[\w-]+\/[\w.-]+$/.test(repo) || !/^mirante\/[a-z0-9-]+$/.test(branch)) throw Error('Correção inválida.')
    const remoteUrl = await git(cwd, 'remote', 'get-url', 'origin').catch(() => '')
    const actualRepo = await repository(cwd)
    if (actualRepo ? actualRepo !== repo : ((!isAbsolute(remoteUrl) && !remoteUrl.startsWith('file://')) ||
        (await git(cwd, 'remote', 'get-url', '--push', '--all', 'origin').catch(() => '')) !== remoteUrl)) throw Error('O repositório mudou.')
    const parents = await git(cwd, 'show', '-s', '--format=%P', sha)
    if (parents !== previous) throw Error('A correção precisa partir do último commit enviado ao PR.')
    const ref = 'refs/heads/' + branch
    const remote = await git(cwd, 'ls-remote', '--heads', 'origin', ref)
    const remoteSha = remote.split(/\s/)[0]
    if (remoteSha === sha) return
    if (remoteSha !== previous) throw Error('O PR recebeu outro commit. Atualize e confira no GitHub.')
    try {
      await git(cwd, '-c', 'push.followTags=false', 'push', '--no-follow-tags', '--recurse-submodules=no', 'origin', sha + ':' + ref)
    } catch (error) {
      const latest = (await git(cwd, 'ls-remote', '--heads', 'origin', ref).catch(() => '')).split(/\s/)[0]
      if (latest !== previous && latest !== sha) throw Error('O PR recebeu outro commit. Atualize e confira no GitHub.')
      throw error
    }
  }
  const failedConclusions = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])
  const passedConclusions = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED'])
  async function status(cwd: string, repo: string, number: number) {
    if (!/^[\w-]+\/[\w.-]+$/.test(repo) || !Number.isSafeInteger(number) || number < 1) throw Error('PR inválido.')
    const data = JSON.parse(await run(cwd, cli, ['pr', 'view', String(number), '--repo', repo, '--json', 'state,mergeCommit,headRefOid,statusCheckRollup']))
    const rawState = String(data.state).toLowerCase()
    const mergeSha = typeof data.mergeCommit?.oid === 'string' ? data.mergeCommit.oid : undefined
    const state = rawState === 'merged' || (rawState === 'closed' && Boolean(mergeSha)) ? 'merged' : rawState
    if (state !== 'open' && state !== 'closed' && state !== 'merged') throw Error('Estado do PR desconhecido.')
    if (typeof data.headRefOid !== 'string' || !data.headRefOid) throw Error('SHA do PR indisponível.')
    const rollup = Array.isArray(data.statusCheckRollup) ? data.statusCheckRollup : []
    let pending = false
    const failed: Array<{ name: string; url?: string }> = []
    for (const item of rollup) {
      if (!item || typeof item !== 'object') { pending = true; continue }
      const name = typeof item.name === 'string' ? item.name : typeof item.context === 'string' ? item.context : 'Verificação sem nome'
      const typename = typeof item.__typename === 'string' ? item.__typename : ''
      const conclusion = typeof item.conclusion === 'string' ? item.conclusion.toUpperCase() : ''
      const contextState = typeof item.state === 'string' ? item.state.toUpperCase() : ''
      let outcome: 'pending' | 'failed' | 'passed'
      if (typename === 'StatusContext' || contextState) {
        outcome = contextState === 'FAILURE' || contextState === 'ERROR' ? 'failed' : contextState === 'SUCCESS' ? 'passed' : 'pending'
      } else if (failedConclusions.has(conclusion)) outcome = 'failed'
      else if (passedConclusions.has(conclusion)) outcome = 'passed'
      else outcome = 'pending'
      if (outcome === 'pending') pending = true
      if (outcome === 'failed') {
        const url = typeof item.detailsUrl === 'string' ? item.detailsUrl : typeof item.targetUrl === 'string' ? item.targetUrl : undefined
        failed.push({ name, ...(url ? { url } : {}) })
      }
    }
    const checks = { sha: data.headRefOid as string, state: rollup.length === 0 ? 'none' as const : pending ? 'pending' as const : failed.length ? 'failed' as const : 'passed' as const, failed }
    return { state, headSha: data.headRefOid as string, ...(mergeSha ? { mergeSha } : {}), checks }
  }
  async function failedLog(cwd: string, repo: string, url: string): Promise<string | undefined> {
    if (!/^[\w-]+\/[\w.-]+$/.test(repo)) return undefined
    const escapedRepo = repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp(`^https:\\/\\/github\\.com\\/${escapedRepo}\\/actions\\/runs\\/(\\d+)\\/job\\/(\\d+)$`).exec(url)
    if (!match) return undefined
    try {
      const output = await run(cwd, cli, ['run', 'view', '--repo', repo, '--job', match[2], '--log-failed'])
      const redacted = redactBounded(output, 32 * 1024 * 1024)
      const lines = redacted.split(/\r?\n/)
      if (lines.at(-1) === '') lines.pop()
      return redactBounded(lines.slice(-200).join('\n'), 12_000)
    } catch { return undefined }
  }
  return {
    repository, contains, checkBranch, status, failedLog, pushUpdate,
    async auth(cwd: string) {
      try { await run(cwd, cli, ['auth', 'status', '--hostname', 'github.com']) }
      catch (e) {
        if (isGitMissingError(e)) throw e
        throw Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'Instale o GitHub CLI (gh) para abrir o PR.' : 'Entre no GitHub com "gh auth login".')
      }
    },
    async base(cwd: string, initial: string, sha: string) {
      if (!validSha(initial) || !validSha(sha)) throw Error(unpublished)
      // Um único pai, exatamente a base registrada. Recusa merges e commits intermediários.
      const parents = await git(cwd, 'show', '-s', '--format=%P', sha)
      if (parents !== initial) throw Error(unpublished)
      const head = await git(cwd, 'ls-remote', '--symref', 'origin', 'HEAD')
      const primary = /^ref: refs\/heads\/(.+)\tHEAD/m.exec(head)?.[1]
      const tracking = await git(cwd, 'rev-parse', '--symbolic-full-name', '@{upstream}').catch(() => '')
      const prefix = 'refs/remotes/origin/'
      for (const branch of new Set([primary, tracking.startsWith(prefix) ? tracking.slice(prefix.length) : undefined])) {
        if (!branch) continue
        const ref = prefix + branch
        await git(cwd, 'fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', 'origin', 'refs/heads/' + branch + ':' + ref)
        if (await contains(cwd, initial, ref)) return branch
      }
      throw Error(unpublished)
    },
    async diff(cwd: string, initial: string, sha: string) {
      const args = ['diff', '--no-ext-diff', '--no-textconv']
      const patch = await run(cwd, 'git', [...args, initial, sha, '--'])
      const files = await git(cwd, ...args, '--name-only', initial, sha, '--')
      return { patch, files }
    },
    async push(cwd: string, sha: string, branch: string, expectedRepo?: string) {
      if (expectedRepo && await repository(cwd) !== expectedRepo) throw Error('O repositório mudou.')
      if (await checkBranch(cwd, sha, branch)) return
      await git(cwd, '-c', 'push.followTags=false', 'push', '--no-follow-tags', '--recurse-submodules=no', 'origin', sha + ':refs/heads/' + branch)
    },
    async find(cwd: string, repo: string, base: string, branch: string, sha: string) {
      const items = JSON.parse(await run(cwd, cli, ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'open', '--json', 'url,number,baseRefName,headRefOid,isCrossRepository']))
      const existing = items.find((p: { isCrossRepository: boolean }) => !p.isCrossRepository)
      if (!existing) return undefined
      if (existing.baseRefName !== base || existing.headRefOid !== sha) throw Error('Já existe um PR com outra base ou conteúdo.')
      return { url: String(existing.url), number: Number(existing.number) }
    },
    async create(cwd: string, repo: string, base: string, branch: string, title: string, body: string) {
      const url = (await run(cwd, cli, ['pr', 'create', '--repo', repo, '--base', base, '--head', branch, '--title', title, '--body-file', '-'], body)).trim()
      const number = Number(/\/pull\/(\d+)$/.exec(url)?.[1])
      if (!number || url !== 'https://github.com/' + repo + '/pull/' + number) throw Error('Endereço do PR inválido.')
      return { url, number }
    },
    async view(cwd: string, repo: string, number: number) {
      const data = JSON.parse(await run(cwd, cli, ['pr', 'view', String(number), '--repo', repo, '--json', 'state,mergeCommit,headRefOid']))
      const state = String(data.state).toLowerCase()
      if (state !== 'open' && state !== 'closed' && state !== 'merged') throw Error('Estado do PR desconhecido.')
      return { state, mergeSha: data.mergeCommit?.oid as string | undefined, headSha: data.headRefOid as string }
    }
  }
}
