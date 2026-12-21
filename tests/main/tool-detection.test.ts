import { describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TOOL_SPECS, defaultExec, detectTool, detectTools, hydrateUserPath, readLoginShellPath, registerToolDetectionIpc, type ExecOutcome, type ToolExec } from '../../src/main/tool-detection'
import { CLAUDE_REQUIRED_FLAGS } from '../../src/runtimes/claude/runtime'
import { CODEX_REQUIRED_FLAGS } from '../../src/runtimes/codex/runtime'
import { CURSOR_REQUIRED_FLAGS } from '../../src/runtimes/cursor/runtime'

// Executores falsos: nenhum teste chama `codex` nem `claude` de verdade.
const codex = TOOL_SPECS.find((s) => s.provider === 'codex-cli')!
const claude = TOOL_SPECS.find((s) => s.provider === 'claude-code')!
const cursor = TOOL_SPECS.find((s) => s.provider === 'cursor-agent')!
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
  it('Cursor usa o CLI agent, status de login sem expor sua saída e instrução de login', async () => {
    const ready = fake({}, cursor)
    expect(await detectTool(cursor, ready.options)).toMatchObject({ provider: 'cursor-agent', state: 'ready', executablePath: '/fake/bin/agent' })
    expect(ready.calls.map((call) => call.args)).toEqual([['--version'], ['--help'], ['status']])

    const signedOut = fake({ auth: { kind: 'exit', code: 1, stdout: 'Authentication required PRIVATE_CURSOR_ACCOUNT', stderr: '' } }, cursor)
    const result = await detectTool(cursor, signedOut.options)
    expect(result).toMatchObject({ provider: 'cursor-agent', state: 'signed_out', nextAction: expect.stringContaining('agent login') })
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CURSOR_ACCOUNT')
  })

  it('Cursor reconhece "Not logged in" mesmo quando status termina com código zero', async () => {
    const signedOut = fake({ auth: ok('Not logged in\nPRIVATE_CURSOR_ACCOUNT') }, cursor)
    const result = await detectTool(cursor, signedOut.options)
    expect(result).toMatchObject({ provider: 'cursor-agent', state: 'signed_out', nextAction: expect.stringContaining('agent login') })
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CURSOR_ACCOUNT')
  })

  it('Cursor não declara pronto sem uma resposta reconhecível de autenticação', async () => {
    const result = await detectTool(cursor, fake({ auth: ok('') }, cursor).options)
    expect(result).toMatchObject({ provider: 'cursor-agent', state: 'error', detail: 'Não foi possível confirmar o login ativo do Cursor CLI.' })
  })

  it('Cursor não confunde falha de diagnóstico com sessão encerrada', async () => {
    const result = await detectTool(cursor, fake({ auth: { kind: 'exit', code: 2, stdout: 'network failure', stderr: '' } }, cursor).options)
    expect(result.state).toBe('error')
    expect(result.detail).toBe('Não foi possível confirmar o login ativo do Cursor CLI.')
  })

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
    const allFlags = [...CODEX_REQUIRED_FLAGS, ...CLAUDE_REQUIRED_FLAGS, ...CURSOR_REQUIRED_FLAGS].join(' ')
    const exec: ToolExec = async (file, args) => { calls.push({ file, args: [...args] }); return ok(`1.0.0 ${allFlags}`) }
    await detectTools({ exec, now, resolveExecutable: (c) => `/fake/bin/${c}` })
    const f = { calls }
    const used = f.calls.map((c) => c.args.join(' ')).sort()
    expect(used).toEqual(['--help', '--help', '--version', '--version', '--version', 'auth status', 'exec --help', 'login status', 'status'])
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
    const exec: ToolExec = async (_f, args) => { if (args[0] === '--version') runs++; return ok('1.0.0 --json --skip-git-repo-check --sandbox --model --print --output-format --verbose --tools --allowedTools --setting-sources --strict-mcp-config --permission-mode --resume --include-partial-messages --settings') }
    registerToolDetectionIpc({ handle: (c, h) => void handlers.set(c, h) }, { exec, resolveExecutable: (c) => `/x/${c}`, now })
    await handlers.get('mirante:runtime:detect-tools')!()
    await handlers.get('mirante:runtime:detect-tools')!()
    expect(runs).toBe(3)
    await handlers.get('mirante:runtime:recheck-tools')!()
    expect(runs).toBe(6)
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
      // 1,5 s para o Node filho subir e registrar o handler antes do SIGTERM. Com 250 ms, numa máquina
      // ocupada o SIGTERM chegava antes do handler: o filho morria sem gravar o PID e o SIGKILL nem era testado.
      const outcome = await Promise.race([
        defaultExec(process.execPath, ['-e', script], { timeoutMs: 1_500 }),
        new Promise<ExecOutcome>((resolve) => setTimeout(() => resolve({ kind: 'error', message: 'TEST_DEADLINE_EXCEEDED' }), 6_000))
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
  }, 15_000)

  it('detectTools com CLIs fictícias locais: classifica estados sem enviar prompt nem ler credenciais', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mirante-fake-clis-'))
    const logFile = join(dir, 'invocations.log')
    const writeCli = (name: string, body: string) => {
      const file = join(dir, name)
      writeFileSync(file, `#!/bin/sh\nprintf '%s %s\\n' "${name}" "$*" >> ${JSON.stringify(logFile)}\n${body}\n`)
      chmodSync(file, 0o755)
      return file
    }
    try {
      const codexBin = writeCli('codex', `
if [ "$1" = "--version" ]; then echo "codex-fake 1.4.2"; exit 0; fi
if [ "$1" = "exec" ] && [ "$2" = "--help" ]; then echo "--json --skip-git-repo-check --sandbox --model"; exit 0; fi
if [ "$1" = "login" ] && [ "$2" = "status" ]; then echo "SECRET_TOKEN_SHOULD_NEVER_BE_READ"; exit 1; fi
exit 2`)
      const claudeBin = writeCli('claude', `
if [ "$1" = "--version" ]; then echo "claude-fake 2.1.0"; exit 0; fi
if [ "$1" = "--help" ]; then echo "--print --output-format --verbose --model --tools --allowedTools --setting-sources --strict-mcp-config --permission-mode --resume --include-partial-messages --settings"; exit 0; fi
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo "SECRET_CLAUDE_SESSION_IGNORED"; exit 0; fi
exit 2`)
      const cursorBin = writeCli('agent', `
if [ "$1" = "--version" ]; then echo "agent-fake 2026.12.1"; exit 0; fi
if [ "$1" = "--help" ]; then echo "--print --output-format --model --resume --mode --sandbox --force --trust"; exit 0; fi
if [ "$1" = "status" ]; then echo "Login successful SECRET_CURSOR_ACCOUNT_IGNORED"; exit 0; fi
exit 2`)

      const results = await detectTools({
        resolveExecutable: (cmd) => (cmd === 'codex' ? codexBin : cmd === 'claude' ? claudeBin : cmd === 'agent' ? cursorBin : undefined),
        timeoutMs: 10_000
      })

      const byProvider = Object.fromEntries(results.map((r) => [r.provider, r]))
      expect(byProvider['codex-cli']).toMatchObject({ state: 'signed_out', version: 'codex-fake 1.4.2' })
      expect(byProvider['claude-code']).toMatchObject({ state: 'ready', version: 'claude-fake 2.1.0' })
      expect(byProvider['cursor-agent']).toMatchObject({ state: 'ready', version: 'agent-fake 2026.12.1' })
      expect(JSON.stringify(results)).not.toContain('SECRET_')

      const logged = readFileSync(logFile, 'utf8').trim().split('\n').sort()
      expect(logged).toEqual([
        'agent --help',
        'agent --version',
        'agent status',
        'claude --help',
        'claude --version',
        'claude auth status',
        'codex --version',
        'codex exec --help',
        'codex login status'
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)

  it('hydrates standard macOS/POSIX user bin directories into a minimal GUI PATH without duplicates', () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin' }
    const existing = new Set(['/opt/homebrew/bin', '/Users/ficticio/.local/bin'])
    const merged = hydrateUserPath(env, 'darwin', '/Users/ficticio', (dir) => existing.has(dir), () => undefined)
    expect(merged).toBe('/usr/bin:/bin:/opt/homebrew/bin:/Users/ficticio/.local/bin')
    expect(env.PATH).toBe(merged)
    expect(hydrateUserPath(env, 'darwin', '/Users/ficticio', (dir) => existing.has(dir), () => undefined)).toBe(merged)
  })

  it('puts login-shell PATH entries first and deduplicates them for Finder launches', () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin' }
    const existing = new Set(['/Users/ficticio/.local/bin', '/opt/homebrew/bin'])
    const merged = hydrateUserPath(
      env,
      'darwin',
      '/Users/ficticio',
      (dir) => existing.has(dir),
      () => '/opt/homebrew/bin:/Users/ficticio/.local/bin:/usr/bin'
    )
    expect(merged).toBe('/opt/homebrew/bin:/Users/ficticio/.local/bin:/usr/bin:/bin')
    expect(env.PATH).toBe(merged)
  })

  it('reads only the marked PATH from a login shell and tolerates startup chatter', () => {
    const runner = vi.fn((_shell: string, _args: readonly string[]) => ({
      status: 0,
      stdout: 'mensagem do perfil\n__MIRANTE_LOGIN_PATH__/opt/homebrew/bin:/Users/ficticio/.local/bin\n'
    }))
    expect(readLoginShellPath('/bin/zsh', runner)).toBe('/opt/homebrew/bin:/Users/ficticio/.local/bin')
    expect(runner).toHaveBeenCalledWith('/bin/zsh', ['-lc', "printf '%s%s' '__MIRANTE_LOGIN_PATH__' \"$PATH\""])
  })

  it('preserves a custom final PATH entry when parsing output from a real shell', () => {
    const customPath = '/opt/ficticio/cli-final'
    let shellOutput = ''
    const runner = (_shell: string, args: readonly string[]) => {
      const result = spawnSync('/bin/bash', ['-c', args[1]], {
        encoding: 'utf8',
        env: { ...process.env, PATH: customPath }
      })
      shellOutput = result.stdout ?? ''
      return { status: result.status, stdout: result.stdout ?? '' }
    }
    expect(readLoginShellPath('/bin/bash', runner)).toBe(customPath)
    expect(shellOutput).toBe(`__MIRANTE_LOGIN_PATH__${customPath}`)
  })

  it('falls back when the login shell fails or does not print the marker', () => {
    expect(readLoginShellPath('/bin/zsh', () => ({ status: 1, stdout: '__MIRANTE_LOGIN_PATH__/should/not/use' }))).toBeUndefined()
    expect(readLoginShellPath('/bin/zsh', () => ({ status: 0, stdout: 'aviso do perfil, mas sem PATH marcado' }))).toBeUndefined()
    expect(readLoginShellPath(undefined, vi.fn())).toBeUndefined()
  })

  it('includes common version-manager bin directories only when they exist', () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin' }
    const existing = new Set(['/Users/ficticio/.volta/bin', '/Users/ficticio/.asdf/shims'])
    expect(hydrateUserPath(env, 'darwin', '/Users/ficticio', (dir) => existing.has(dir), () => undefined)).toBe('/usr/bin:/Users/ficticio/.volta/bin:/Users/ficticio/.asdf/shims')
  })
})
