import {it,expect} from 'vitest'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createGitHub,repositoryName} from '../../src/main/github'

it('aceita apenas endereço GitHub sem credenciais',()=>{
  expect(repositoryName('git@github.com:ficticio/app.git')).toBe('ficticio/app')
  expect(repositoryName('https://github.com/ficticio/app')).toBe('ficticio/app')
  expect(repositoryName('https://github.com.exemplo.invalid/ficticio/app')).toBeUndefined()
})
// O `gh` falso é um script `#!/bin/sh`, que o Windows não executa.
it.skipIf(process.platform==='win32')('remoto bare fictício, base publicada e gh falso',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'mirante-pr-'))
  try {
    const git=(...args:string[])=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim()
    const remote=join(dir,'remoto.git')
    git('init','-q','-b','main')
    git('init','--bare','-q','-b','main',remote)
    git('remote','add','origin',remote)
    git('config','user.name','Fictício')
    git('config','user.email','teste@example.invalid')
    const commit=(value:string)=>{
      writeFileSync(join(dir,'a.txt'),value)
      git('add','a.txt')
      git('commit','-qm','Fictício')
      return git('rev-parse','HEAD')
    }
    const base=commit('base')
    git('push','-q','-u','origin','main')
    const sha=commit('entrega')
    const other=commit('local')
    const gh=join(dir,'gh')
    writeFileSync(gh,'#!/bin/sh\necho "$GIT_TERMINAL_PROMPT $GH_PROMPT_DISABLED $@" > args\ncat > corpo\necho https://github.com/ficticio/app/pull/12\n',{mode:0o755})
    await expect(createGitHub(gh+'-ausente').auth(dir)).rejects.toThrow('Instale o GitHub CLI (gh) para abrir o PR.')
    writeFileSync(gh+'-sem-login','#!/bin/sh\nexit 1\n',{mode:0o755})
    await expect(createGitHub(gh+'-sem-login').auth(dir)).rejects.toThrow('Entre no GitHub com "gh auth login".')
    const api=createGitHub(gh)
    expect(await api.base(dir,base,sha)).toBe('main')
    await expect(api.base(dir,sha,other)).rejects.toThrow('Há commits locais')
    await expect(api.base(dir,base,other)).rejects.toThrow()
    git('push','-q','-u','origin','HEAD:refs/heads/alternativa')
    expect(await api.base(dir,sha,other)).toBe('alternativa')
    expect(git('rev-parse','HEAD')).toBe(other)
    await api.push(dir,sha,'mirante/teste')
    await api.push(dir,sha,'mirante/teste')
    expect(git('--git-dir='+remote,'rev-parse','mirante/teste')).toBe(sha)
    await expect(api.push(dir,other,'mirante/teste')).rejects.toThrow('A branch mirante/teste já existe no GitHub com outro conteúdo.')
    await api.create(dir,'ficticio/app','main','mirante/teste','Teste','texto fictício')
    const args=readFileSync(join(dir,'args'),'utf8')
    for(const arg of ['0 1 pr create','--body-file -','--repo ficticio/app','--base main','--head mirante/teste']) expect(args).toContain(arg)
    expect(readFileSync(join(dir,'corpo'),'utf8')).toBe('texto fictício')
  } finally {rmSync(dir,{recursive:true,force:true})}
},20000)
it.skipIf(process.platform==='win32')('comando que termina sem ler a entrada vale pelo código de saída, não pelo EPIPE',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'mirante-epipe-'))
  try {
    const gh=join(dir,'gh')
    const body='x'.repeat(4*1024*1024)
    const create=()=>createGitHub(gh).create(dir,'ficticio/app','main','mirante/teste','Teste',body)
    writeFileSync(gh,'#!/bin/sh\necho https://github.com/ficticio/app/pull/12\n',{mode:0o755})
    expect((await create()).number).toBe(12)
    writeFileSync(gh,'#!/bin/sh\necho "motivo fictício" >&2\nexit 4\n',{mode:0o755})
    await expect(create()).rejects.toThrow('motivo fictício')
  } finally {rmSync(dir,{recursive:true,force:true})}
},20000)

it.skipIf(process.platform === 'win32')('converte CheckRun e StatusContext, mantém pendente diante de falha parcial e reconhece lista vazia', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirante-pr-checks-'))
  try {
    const gh = join(dir, 'gh')
    const response = join(dir, 'response.json')
    writeFileSync(gh, '#!/bin/sh\necho "$@" > args\ncat response.json\n', { mode: 0o755 })
    const api = createGitHub(gh)
    writeFileSync(response, JSON.stringify({
      state: 'OPEN', mergeCommit: null, headRefOid: 'a'.repeat(40), statusCheckRollup: [
        { __typename: 'CheckRun', name: 'testes', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/ficticio/app/actions/runs/1/job/2' },
        { __typename: 'StatusContext', context: 'lint', state: 'PENDING', targetUrl: 'https://checks.ficticio.invalid/lint' }
      ]
    }))
    expect(await api.status(dir, 'ficticio/app', 12)).toEqual({
      state: 'open', headSha: 'a'.repeat(40), checks: { sha: 'a'.repeat(40), state: 'pending', failed: [{ name: 'testes', url: 'https://github.com/ficticio/app/actions/runs/1/job/2' }] }
    })
    expect(readFileSync(join(dir, 'args'), 'utf8').trim()).toBe('pr view 12 --repo ficticio/app --json state,mergeCommit,headRefOid,statusCheckRollup')
    writeFileSync(response, JSON.stringify({ state: 'OPEN', headRefOid: 'a'.repeat(40), statusCheckRollup: [{ __typename: 'CheckRun', name: 'testes', status: 'COMPLETED', conclusion: 'TIMED_OUT' }] }))
    expect((await api.status(dir, 'ficticio/app', 12)).checks).toMatchObject({ state: 'failed', failed: [{ name: 'testes' }] })
    writeFileSync(response, JSON.stringify({ state: 'OPEN', headRefOid: 'a'.repeat(40), statusCheckRollup: [] }))
    expect((await api.status(dir, 'ficticio/app', 12)).checks).toMatchObject({ state: 'none', failed: [] })
  } finally { rmSync(dir, { recursive: true, force: true }) }
}, 20_000)

it.skipIf(process.platform === 'win32')('busca log só do job Actions do mesmo repositório, remove segredos e limita linhas e tamanho', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirante-pr-log-'))
  try {
    const gh = join(dir, 'gh')
    writeFileSync(gh, '#!/bin/sh\necho "$@" > args\ni=0\nwhile [ "$i" -lt 205 ]; do echo "linha-$i"; i=$((i+1)); done\necho "token=segredo-ficticio"\n', { mode: 0o755 })
    const api = createGitHub(gh)
    expect(await api.failedLog(dir, 'ficticio/app', 'https://github.com/outro/app/actions/runs/1/job/2')).toBeUndefined()
    const output = await api.failedLog(dir, 'ficticio/app', 'https://github.com/ficticio/app/actions/runs/123/job/456')
    expect(readFileSync(join(dir, 'args'), 'utf8').trim()).toBe('run view --repo ficticio/app --job 456 --log-failed')
    expect(output).not.toContain('segredo-ficticio')
    expect(output).toContain('token=[REDACTED]')
    expect(output!.split('\n')).toContain('linha-6')
    expect(output!.split('\n')).not.toContain('linha-5')
    expect(output!.split('\n')).toHaveLength(200)
    expect(output!.length).toBeLessThanOrEqual(12_000)
    expect(await api.failedLog(dir, 'ficticio/app', 'https://github.com/ficticio/app/commit/abc')).toBeUndefined()
  } finally { rmSync(dir, { recursive: true, force: true }) }
}, 20_000)

it('envia uma correção como segundo commit na mesma branch e recusa topo remoto divergente', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirante-pr-update-'))
  try {
    const repo = join(dir, 'repo')
    const remote = join(dir, 'remoto.git')
    const other = join(dir, 'outro-clone')
    execFileSync('git', ['init', '-q', '-b', 'main', repo])
    execFileSync('git', ['init', '--bare', '-q', '-b', 'main', remote])
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Fictício', '-c', 'user.email=teste@example.invalid', ...args], { encoding: 'utf8' }).trim()
    git(repo, 'remote', 'add', 'origin', remote)
    writeFileSync(join(repo, 'a.txt'), 'base\n')
    git(repo, 'add', 'a.txt'); git(repo, 'commit', '-qm', 'base')
    const previous = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', '-qb', 'mirante/correcao')
    git(repo, 'push', '-q', 'origin', 'HEAD:refs/heads/mirante/correcao')
    writeFileSync(join(repo, 'a.txt'), 'primeira correção\n')
    git(repo, 'commit', '-qam', 'primeira correção')
    const first = git(repo, 'rev-parse', 'HEAD')
    const api = createGitHub()
    await api.pushUpdate(repo, previous, first, 'mirante/correcao', 'ficticio/app')
    await api.pushUpdate(repo, previous, first, 'mirante/correcao', 'ficticio/app')
    writeFileSync(join(repo, 'a.txt'), 'segunda correção\n')
    git(repo, 'commit', '-qam', 'segunda correção')
    const second = git(repo, 'rev-parse', 'HEAD')
    await api.pushUpdate(repo, first, second, 'mirante/correcao', 'ficticio/app')
    expect(git(repo, '--git-dir=' + remote, 'rev-parse', 'refs/heads/mirante/correcao')).toBe(second)

    execFileSync('git', ['clone', '-q', remote, other])
    git(other, 'checkout', '-qb', 'mirante/correcao', 'origin/mirante/correcao')
    writeFileSync(join(other, 'a.txt'), 'commit externo\n')
    git(other, 'commit', '-qam', 'commit externo')
    git(other, 'push', '-q', 'origin', 'HEAD:refs/heads/mirante/correcao')
    writeFileSync(join(repo, 'a.txt'), 'terceira correção\n')
    git(repo, 'commit', '-qam', 'terceira correção')
    const third = git(repo, 'rev-parse', 'HEAD')
    await expect(api.pushUpdate(repo, second, third, 'mirante/correcao', 'ficticio/app')).rejects.toThrow('O PR recebeu outro commit. Atualize e confira no GitHub.')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}, 20_000)
