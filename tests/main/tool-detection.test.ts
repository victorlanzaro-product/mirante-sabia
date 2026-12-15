import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TOOL_SPECS, defaultExec, detectTool, detectTools, registerToolDetectionIpc, type ExecOutcome, type ToolExec } from '../../src/main/tool-detection'
import { CLAUDE_REQUIRED_FLAGS } from '../../src/runtimes/claude/runtime'
import { CODEX_REQUIRED_FLAGS } from '../../src/runtimes/codex/runtime'

// Executores falsos: nenhum teste chama `codex` nem `claude` de verdade.
const codex = TOOL_SPECS.find((s) => s.provider === 'codex-cli')!
const claude = TOOL_SPECS.find((s) => s.provider === 'claude-code')!
const ok = (stdout: string): ExecOutcome => ({ kind: 'exit', code: 0, stdout, stderr: '' })
const helpFor = (flags: readonly string[]) => flags.map((f) => `      ${f} <X>`).join('\n')
const now = () => new Date('2026-01-02T03:04:05.000Z')

function fake(answers: { version?: ExecOutcome; help?: ExecOutcome; auth?: ExecOutcome }, spec = codex) {
  const calls: Array<{ file: string; args: string[] }> = []
  const exec: ToolExec = async (file, args) => {
    calls.push({ file, args: [...args] })
    if (args[0] === '--version') return answers.version ?? ok('tool 1.2.3\n')
    if (args.join(' ') === spec.helpArgs.join(' ')) return answers.help ?? ok(helpFor(spec.requiredFlags))
    return answers.auth ?? ok('logged in')
  }
  return { exec, calls, options: { exec, now, resolveExecutable: (c: string) => `/fake/bin/${c}` } }
}

describe('detecção de ferramentas', () => {
  it('pronto: versão, ajuda compatível e login ok', async () => {
    const f = fake({})
    const r = await detectTool(codex, f.options)
    expect(r).toMatchObject({ provider: 'codex-cli', state: 'ready', executablePath: '/fake/bin/codex', version: 'tool 1.2.3', checkedAt: '2026-01-02T03:04:05.000Z' })
  })
  it('ausente: fora do PATH, sem executar nada', async () => {
    const f = fake({})
    const r = await detectTool(claude, { ...f.options, resolveExecutable: () => undefined })
    expect(r.state).toBe('missing')
    expect(r.nextAction).toBe('Instale o Claude Code, deixe-o no PATH e verifique de novo.')
    expect(f.calls).toEqual([])
  })
  it('ausente: ENOENT na execução', async () => {
    expect((await detectTool(codex, fake({ version: { kind: 'not_found' } }).options)).state).toBe('missing')
  })
  it('sem login: status de login com código diferente de zero', async () => {
    const r = await detectTool(claude, fake({ auth: { kind: 'exit', code: 1, stdout: '', stderr: 'x' } }, claude).options)
    expect(r.state).toBe('signed_out')
    expect(r.version).toBe('tool 1.2.3')
    expect(r.nextAction).toContain('claude auth login')
  })
  it('incompatível: ajuda sem flag que o adapter usa', async () => {
    const r = await detectTool(codex, fake({ help: ok(helpFor(CODEX_REQUIRED_FLAGS.filter((x) => x !== '--json'))) }).options)
    expect(r.state).toBe('incompatible')
    expect(r.detail).toContain('--json')
  })
  it('flag só como prefixo de outra não conta (--print vs --print-x)', async () => {
    const r = await detectTool(claude, fake({ help: ok(helpFor(CLAUDE_REQUIRED_FLAGS.map((x) => (x === '--print' ? '--print-x' : x)))) }, claude).options)
    expect(r.state).toBe('incompatible')
  })
  it('ajuda que falha não prova incompatibilidade', async () => {
    expect((await detectTool(codex, fake({ help: { kind: 'exit', code: 2, stdout: '', stderr: '' } }).options)).state).toBe('ready')
  })
  it('falha: timeout na versão, no login, código e saída inesperada', async () => {
    expect((await detectTool(codex, fake({ version: { kind: 'timeout' } }).options)).state).toBe('error')
    expect((await detectTool(codex, fake({ auth: { kind: 'timeout' } }).options)).state).toBe('error')
    expect((await detectTool(codex, fake({ version: { kind: 'exit', code: 1, stdout: '', stderr: '' } }).options)).state).toBe('error')
    const odd = await detectTool(codex, fake({ version: ok('<html>oops</html>') }).options)
    expect(odd.state).toBe('error')
    expect(odd.detail).toBe('Saída de versão inesperada.')
  })
  it('timeout curto é repassado a cada consulta', async () => {
    const seen: number[] = []
    const exec: ToolExec = async (_f, _a, o) => { seen.push(o.timeoutMs); return ok('1.0.0 --json --skip-git-repo-check --sandbox --model') }
    await detectTool(codex, { exec, resolveExecutable: () => '/x/codex', timeoutMs: 123 })
    expect(seen).toEqual([123, 123, 123])
  })
  it('nenhuma chamada envia prompt: só --version, ajuda e status de login, via argv', async () => {
    const calls: Array<{ file: string; args: string[] }> = []
    const allFlags = [...CODEX_REQUIRED_FLAGS, ...CLAUDE_REQUIRED_FLAGS].join(' ')
    const exec: ToolExec = async (file, args) => { calls.push({ file, args: [...args] }); return ok(`1.0.0 ${allFlags}`) }
    await detectTools({ exec, now, resolveExecutable: (c) => `/fake/bin/${c}` })
    const f = { calls }
    const used = f.calls.map((c) => c.args.join(' ')).sort()
    expect(used).toEqual(['--help', '--version', '--version', 'auth status', 'exec --help', 'login status'])
    for (const call of f.calls) {
      expect(call.args.some((a) => ['exec', '-p', '--print'].includes(a) && call.args.length > 2)).toBe(false)
      expect(call.args).not.toContain('--')
      expect(call.args.every((a) => /^[a-z-]+$/.test(a))).toBe(true)
    }
  })
})

describe('IPC de detecção', () => {
  it('detect usa o último resultado e recheck verifica de novo', async () => {
    const handlers = new Map<string, () => unknown>()
    let runs = 0
    const exec: ToolExec = async (_f, args) => { if (args[0] === '--version') runs++; return ok('1.0.0 --json --skip-git-repo-check --sandbox --model --print --output-format --verbose --tools --permission-mode --resume') }
    registerToolDetectionIpc({ handle: (c, h) => void handlers.set(c, h) }, { exec, resolveExecutable: (c) => `/x/${c}`, now })
    await handlers.get('mirante:runtime:detect-tools')!()
    await handlers.get('mirante:runtime:detect-tools')!()
    expect(runs).toBe(2)
    await handlers.get('mirante:runtime:recheck-tools')!()
    expect(runs).toBe(4)
  })
})

describe('defaultExec · timeout com escalonamento para SIGKILL', () => {
  it('escala SIGTERM para SIGKILL quando o processo filho ignora SIGTERM e sempre resolve', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-tool-detect-'))
    const pidFile = join(dir, 'child.pid')
    const script = `
      const fs = require('node:fs');
      process.on('SIGTERM', () => {});
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      setInterval(() => {}, 1000);
    `
    let childPid: number | undefined
    try {
      const outcome = await Promise.race([
        defaultExec(process.execPath, ['-e', script], { timeoutMs: 250 }),
        new Promise<ExecOutcome>((resolve) => setTimeout(() => resolve({ kind: 'error', message: 'TEST_DEADLINE_EXCEEDED' }), 2_500))
      ])
      try { childPid = Number(readFileSync(pidFile, 'utf8').trim()) } catch { /* não gravou pid */ }
      expect(outcome).toEqual({ kind: 'timeout' })
      expect(childPid).toBeGreaterThan(0)
      // Aguarda um instante para o SO colher o processo morto por SIGKILL
      await new Promise((r) => setTimeout(r, 100))
      let alive = false
      try {
        process.kill(childPid!, 0)
        alive = true
      } catch (err) {
        expect((err as NodeJS.ErrnoException).code).toBe('ESRCH')
      }
      expect(alive).toBe(false)
    } finally {
      try { childPid ??= Number(readFileSync(pidFile, 'utf8').trim()) } catch { /* ok */ }
      if (childPid && Number.isFinite(childPid)) {
        try { process.kill(childPid, 'SIGKILL') } catch { /* já encerrado */ }
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)
})
