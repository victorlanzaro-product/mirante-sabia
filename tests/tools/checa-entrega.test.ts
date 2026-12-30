import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Repositórios Git reais: 1 a 3 s por teste com a máquina livre. Com CI ou agentes em paralelo,
// o limite padrão de 5 s estoura; 20 s dá folga sem esconder um teste travado.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 })

const script = resolve(process.cwd(), 'ferramentas/checa_entrega.sh')
const victor = { name: 'Victor Lanzaro', email: '233629982+victorlanzaro-product@users.noreply.github.com' }
const openbot = 'Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>'
const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

/** Repositório descartável com main e uma branch feat/x com um commit cuja mensagem e autoria o teste escolhe. */
function repo(message: string, author = victor, committer = victor) {
  const dir = mkdtempSync(join(tmpdir(), 'checa-'))
  dirs.push(dir)
  const git = (args: string[], who = victor, by = victor) => execFileSync('git', args, {
    cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: who.name, GIT_AUTHOR_EMAIL: who.email, GIT_COMMITTER_NAME: by.name, GIT_COMMITTER_EMAIL: by.email }
  })
  git(['init', '-q', '-b', 'main'])
  writeFileSync(join(dir, 'a.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base'])
  git(['checkout', '-qb', 'feat/x'])
  writeFileSync(join(dir, 'a.txt'), 'mudança\n'); git(['add', '.']); git(['commit', '-qm', message], author, committer)
  return dir
}
// No Windows o `bash` do Git nem sempre está no PATH do processo; o instalador padrão fica em Program Files.
const bash = process.platform === 'win32'
  ? ['bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files\\Git\\usr\\bin\\bash.exe'].find((candidate) => candidate === 'bash.exe' || existsSync(candidate)) ?? 'bash.exe'
  : 'bash'
const checa = (dir: string) => { const run = spawnSync(bash, [script, dir, 'main'], { encoding: 'utf8' }); return { code: run.status, out: (run.stdout ?? '').trim() } }

describe('checa_entrega.sh · coautoria e autoria', () => {
  it('aceita commit do Victor sem trailer', () => {
    expect(checa(repo('feat: algo'))).toMatchObject({ code: 0, out: expect.stringMatching(/^OK: feat\/x /) })
  })
  it.each([
    ['trailer antes permitido', openbot],
    ['outro coautor', 'Co-authored-by: Fulano <fulano@example.com>'],
    ['OpenBot com outro e-mail', 'Co-authored-by: OpenBot <bot@example.com>'],
    ['caixa diferente', 'co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>'],
    ['nome com outra grafia', 'Co-authored-by: Openbot <335604065+openbotgit[bot]@users.noreply.github.com>'],
    ['recuado', `  ${openbot}`]
  ])('recusa %s', (_name, trailer) => {
    const result = checa(repo(`feat: algo\n\n${trailer}`))
    expect(result.code).toBe(1)
    expect(result.out).toMatch(/BARRADO: coautor não permitido/)
  })
  it('recusa OpenBot junto com outro coautor', () => {
    const result = checa(repo(`feat: algo\n\n${openbot}\nCo-authored-by: Fulano <fulano@example.com>`))
    expect(result.code).toBe(1)
    expect(result.out.match(/BARRADO: coautor não permitido/g)).toHaveLength(2)
  })
  it('recusa autor que não é o Victor, mesmo com o trailer certo', () => {
    const result = checa(repo(`feat: algo\n\n${openbot}`, { name: 'OpenBot', email: '335604065+openbotgit[bot]@users.noreply.github.com' }))
    expect(result.code).toBe(1)
    expect(result.out).toMatch(/BARRADO: autoria do commit/)
  })
  it('recusa committer que não é o Victor', () => {
    const result = checa(repo('feat: algo', victor, { name: 'Outro', email: 'outro@example.com' }))
    expect(result.code).toBe(1)
    expect(result.out).toMatch(/BARRADO: autoria do commit/)
  })
})
