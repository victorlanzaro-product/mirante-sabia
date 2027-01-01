import { describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultExec, hydrateUserPath, readLoginShellPath, refreshUserPath, type ExecOutcome, type ToolExec } from '../../src/main/executables'
import { resolveInstalledTool, updateCommandFor, TOOL_SPECS, detectTool, detectTools, registerToolDetectionIpc } from '../../src/main/tool-detection'
import { CLAUDE_REQUIRED_FLAGS } from '../../src/runtimes/claude/runtime'
import { CODEX_REQUIRED_FLAGS } from '../../src/runtimes/codex/runtime'
import { CURSOR_REQUIRED_FLAGS } from '../../src/runtimes/cursor/runtime'

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { registerTerminalService } from '../../src/main/terminal/terminal-service'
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
    expect(r.nextAction).toBe('Instale o Claude Code pelo terminal (curl -fsSL https://claude.ai/install.sh | bash) e clique em Conferir de novo.')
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

describe('atualizar a cópia em uso', () => {
  const home = '/Users/ficticio'
  it.each([
    ['instalador oficial', 'claude-code', `${home}/.local/bin/claude`, `${home}/.local/share/claude/versions/2.1.0`, 'curl -fsSL https://claude.ai/install.sh | bash'],
    ['npm', 'claude-code', '/usr/local/bin/claude', '/usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js', 'npm install -g @anthropic-ai/claude-code@latest'],
    ['npm no Node do Homebrew', 'codex-cli', '/opt/homebrew/bin/codex', '/opt/homebrew/Cellar/node@22/22.1.0/lib/node_modules/@openai/codex/bin/codex.js', 'npm install -g @openai/codex@latest'],
    ['Homebrew', 'codex-cli', '/opt/homebrew/bin/codex', '/opt/homebrew/Caskroom/codex/1.0.0/codex', 'brew upgrade codex'],
    ['Homebrew, canal latest', 'claude-code', '/opt/homebrew/bin/claude', '/opt/homebrew/Caskroom/claude-code@latest/2.1.0/claude', 'brew upgrade claude-code@latest'],
    ['Bun', 'codex-cli', `${home}/.bun/bin/codex`, `${home}/.bun/install/global/node_modules/@openai/codex/bin/codex.js`, 'bun add -g @openai/codex@latest'],
    ['pnpm', 'codex-cli', `${home}/Library/pnpm/codex`, `${home}/Library/pnpm/codex`, 'pnpm add -g @openai/codex@latest'],
    ['Volta do Homebrew', 'codex-cli', `${home}/.volta/bin/codex`, '/opt/homebrew/Cellar/volta/2.0.2/bin/volta-shim', 'npm install -g @openai/codex@latest'],
    ['mise do Homebrew', 'codex-cli', `${home}/.local/share/mise/shims/codex`, '/opt/homebrew/Cellar/mise/2026.1.0/bin/mise', 'npm install -g @openai/codex@latest'],
    ['Cursor', 'cursor-agent', `${home}/.local/bin/agent`, `${home}/.local/share/cursor-agent/versions/1/cursor-agent`, 'curl -fsSL https://x.ai/cli/unified/install.sh | bash']
  ] as const)('%s', (_name, provider, path, real, command) => {
    expect(updateCommandFor(provider, path, () => real)).toBe(command)
  })

  it('versão antiga leva o comando e diz qual cópia está em uso', async () => {
    const r = await detectTool(codex, fake({ help: ok('--json') }).options)
    expect(r).toMatchObject({ state: 'incompatible', executablePath: '/fake/bin/codex', updateCommand: codexInstall })
    expect(r.nextAction).toContain(codexInstall)
  })
})
const codexInstall = 'curl -fsSL https://chatgpt.com/codex/install.sh | sh'

describe('ferramenta instalada com o app aberto', () => {
  it('Conferir de novo acha a ferramenta, sem travar o app, e o terminal abre com ela', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mirante-casa-'))
    const home = join(root, 'casa')
    const bin = join(root, 'bin')
    const repo = join(root, 'projeto')
    for (const dir of [home, bin, repo]) mkdirSync(dir)
    symlinkSync(spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim(), join(bin, 'git'))
    for (const args of [['init', '-q'], ['-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'init']]) spawnSync('git', args, { cwd: repo })
    // Shell de login lento, como um perfil carregado: enquanto ele responde, o app tem de continuar vivo.
    const shell = join(root, 'shell')
    writeFileSync(shell, `#!/bin/sh\n/bin/sleep 0.4\nprintf '%s%s' '__MIRANTE_LOGIN_PATH__' "$PATH"\n`, { mode: 0o755 })
    vi.stubEnv('HOME', home)
    vi.stubEnv('PATH', bin)
    vi.stubEnv('SHELL', shell)
    const path = { platform: 'darwin' as const, home, exists: (dir: string) => dir.startsWith(home) && existsSync(dir) }
    try {
      const handlers = new Map<string, (...args: any[]) => any>()
      const ipc = { handle: (channel: string, handler: (...args: any[]) => any) => void handlers.set(channel, handler) }
      registerToolDetectionIpc(ipc, { refreshPath: () => refreshUserPath(path) })
      const spawned: Array<{ command: string; env: Record<string, string> }> = []
      registerTerminalService({
        bus: new EventBus(new MemoryEventRepository()), projectId: 'ficticio', workspace: async () => repo, ipc: ipc as never,
        spawn: (options) => { spawned.push(options); return { pid: 0, onData: () => {}, onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {} } as never },
        resolveAgentExecutable: (agent) => resolveInstalledTool(agent, path)
      })
      const claudeState = async (channel: string) => ((await handlers.get(channel)!()) as Array<{ provider: string }>).find((item) => item.provider === 'claude-code')
      const [worktree] = await handlers.get('mirante:terminal:worktrees')!({})
      const open = () => handlers.get('mirante:terminal:open')!({}, { worktreeId: worktree.id, agent: 'claude-code' })

      expect(await claudeState('mirante:runtime:detect-tools')).toMatchObject({ state: 'missing' })
      await Promise.resolve(open()).catch(() => undefined)
      expect(spawned).toEqual([])

      const local = join(home, '.local', 'bin')
      mkdirSync(local, { recursive: true })
      writeFileSync(join(local, 'claude'), `#!/bin/sh
case "$1" in --version) echo 2.1.0;; --help) echo "${CLAUDE_REQUIRED_FLAGS.join(' ')}";; auth) exit 1;; esac`, { mode: 0o755 })

      let ticks = 0
      const heart = setInterval(() => { ticks++ }, 20)
      const found = await claudeState('mirante:runtime:recheck-tools')
      clearInterval(heart)
      expect(found).toMatchObject({ state: 'signed_out', executablePath: join(local, 'claude'), loginCommand: '~/.local/bin/claude auth login' })
      expect(ticks).toBeGreaterThan(5)

      await open()
      expect(spawned).toHaveLength(1)
      expect(spawned[0]).toMatchObject({ command: join(local, 'claude') })
      expect(spawned[0].env.PATH.split(':')).toContain(local)
    } finally {
      vi.unstubAllEnvs()
      rmSync(root, { recursive: true, force: true })
    }
  }, 15_000)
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

  it('inclui ~/.grok/bin quando o instalador unificado gravou o Cursor CLI ali', () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin' }
    const existing = new Set(['/Users/ficticio/.grok/bin', '/Users/ficticio/.local/bin'])
    const merged = hydrateUserPath(env, 'darwin', '/Users/ficticio', (dir) => existing.has(dir), () => undefined)
    expect(merged.split(':')).toContain('/Users/ficticio/.grok/bin')
  })

  it('no Windows inclui %USERPROFILE%\\.grok\\bin quando essa pasta existe', () => {
    const home = 'C:\\Users\\ficticio'
    const grokBin = join(home, '.grok', 'bin')
    const env: NodeJS.ProcessEnv = { PATH: 'C:\\Windows\\System32' }
    const merged = hydrateUserPath(env, 'win32', home, (dir) => dir === grokBin, () => undefined)
    expect(merged.startsWith(grokBin)).toBe(true)
    expect(merged).toContain('C:\\Windows\\System32')
  })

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
