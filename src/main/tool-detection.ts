import { spawn, spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { delimiter, join } from 'node:path'
import { signInHint, toolDescriptor, type ToolDetection, type ToolProvider, type ToolState } from '../shared/tool-detection'
import { CLAUDE_AUTH_ARGS, CLAUDE_COMMAND, CLAUDE_HELP_ARGS, CLAUDE_REQUIRED_FLAGS } from '../runtimes/claude/runtime'
import { CODEX_AUTH_ARGS, CODEX_COMMAND, CODEX_HELP_ARGS, CODEX_REQUIRED_FLAGS } from '../runtimes/codex/runtime'
import { CURSOR_AUTH_ARGS, CURSOR_COMMAND, CURSOR_HELP_ARGS, CURSOR_REQUIRED_FLAGS } from '../runtimes/cursor/runtime'

/**
 * Detecção de ferramentas (Main). Só consulta: `--version`, ajuda e status de login.
 * Nenhuma chamada envia prompt, lê credenciais ou faz login; a saída do status de
 * login nunca é lida, só o código de saída.
 */
export const TOOL_PROBE_TIMEOUT_MS = 5_000
export const TOOL_KILL_GRACE_MS = 500
const MAX_BUFFER_BYTES = 1024 * 1024

export type ExecOutcome =
  | { kind: 'exit'; code: number; stdout: string; stderr: string }
  | { kind: 'not_found' }
  | { kind: 'timeout' }
  | { kind: 'error'; message: string }

export type ToolExec = (file: string, args: readonly string[], options: { timeoutMs: number }) => Promise<ExecOutcome>
export type ResolveExecutable = (command: string) => string | undefined

interface ToolSpec {
  provider: ToolProvider
  label: string
  command: string
  authArgs: readonly string[]
  helpArgs: readonly string[]
  requiredFlags: readonly string[]
  /** Como entrar, só com comandos que as CLIs documentam (`codex login`, `claude auth login`). */
  signInHint: string
}

export const TOOL_SPECS: readonly ToolSpec[] = [
  { provider: 'codex-cli', label: toolDescriptor('codex-cli').label, command: CODEX_COMMAND, authArgs: CODEX_AUTH_ARGS, helpArgs: CODEX_HELP_ARGS, requiredFlags: CODEX_REQUIRED_FLAGS, signInHint: signInHint('codex-cli') },
  { provider: 'claude-code', label: toolDescriptor('claude-code').label, command: CLAUDE_COMMAND, authArgs: CLAUDE_AUTH_ARGS, helpArgs: CLAUDE_HELP_ARGS, requiredFlags: CLAUDE_REQUIRED_FLAGS, signInHint: signInHint('claude-code') },
  { provider: 'cursor-agent', label: toolDescriptor('cursor-agent').label, command: CURSOR_COMMAND, authArgs: CURSOR_AUTH_ARGS, helpArgs: CURSOR_HELP_ARGS, requiredFlags: CURSOR_REQUIRED_FLAGS, signInHint: signInHint('cursor-agent') }
]

export const defaultExec: ToolExec = (file, args, { timeoutMs }) => new Promise((resolve) => {
  let settled = false
  let timedOut = false
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined
  let killTimer: ReturnType<typeof setTimeout> | undefined
  let finalTimer: ReturnType<typeof setTimeout> | undefined

  const clearTimers = () => {
    if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = undefined }
    if (killTimer) { clearTimeout(killTimer); killTimer = undefined }
    if (finalTimer) { clearTimeout(finalTimer); finalTimer = undefined }
  }

  const finish = (outcome: ExecOutcome) => {
    if (settled) return
    settled = true
    clearTimers()
    resolve(outcome)
  }

  let child
  try {
    child = spawn(file, [...args], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    return finish({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }

  let stdout = ''
  let stderr = ''
  let stdoutBytes = 0
  let stderrBytes = 0

  child.stdout?.on('data', (chunk: Buffer) => {
    if (stdoutBytes >= MAX_BUFFER_BYTES) return
    stdoutBytes += chunk.length
    stdout += chunk.toString('utf8')
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    if (stderrBytes >= MAX_BUFFER_BYTES) return
    stderrBytes += chunk.length
    stderr += chunk.toString('utf8')
  })

  const killSafe = (signal: NodeJS.Signals) => {
    try { child.kill(signal) } catch { /* processo já encerrado */ }
  }

  timeoutTimer = setTimeout(() => {
    timedOut = true
    killSafe('SIGTERM')
    killTimer = setTimeout(() => {
      killSafe('SIGKILL')
      child.stdout?.destroy()
      child.stderr?.destroy()
      finalTimer = setTimeout(() => finish({ kind: 'timeout' }), 200)
    }, TOOL_KILL_GRACE_MS)
  }, timeoutMs)

  child.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return finish({ kind: 'not_found' })
    finish({ kind: 'error', message: error.message })
  })

  child.on('exit', () => {
    if (!timedOut) return
    child.stdout?.destroy()
    child.stderr?.destroy()
    finish({ kind: 'timeout' })
  })

  child.on('close', (code, signal) => {
    if (timedOut) return finish({ kind: 'timeout' })
    if (typeof code === 'number') return finish({ kind: 'exit', code, stdout, stderr })
    finish({ kind: 'error', message: signal ? `Processo encerrado por sinal ${signal}.` : 'Processo encerrado sem código.' })
  })
})

export type LoginShellRunner = (shell: string, args: readonly string[]) => { status: number | null; stdout: string }

const LOGIN_PATH_MARKER = '__MIRANTE_LOGIN_PATH__'
const LOGIN_PATH_TIMEOUT_MS = 3_000

/** Lê o PATH inicializado pelo shell de login, sem executar comandos fornecidos pelo usuário. */
export function readLoginShellPath(
  shell: string | undefined,
  run: LoginShellRunner = (file, args) => {
    const result = spawnSync(file, [...args], {
      encoding: 'utf8',
      timeout: LOGIN_PATH_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
      windowsHide: true
    })
    return { status: result.status, stdout: result.stdout ?? '' }
  }
): string | undefined {
  if (!shell) return undefined
  try {
    const result = run(shell, ['-lc', `printf '%s%s' '${LOGIN_PATH_MARKER}' "$PATH"`])
    if (result.status !== 0) return undefined
    const markerAt = result.stdout.lastIndexOf(LOGIN_PATH_MARKER)
    if (markerAt < 0) return undefined
    const path = result.stdout.slice(markerAt + LOGIN_PATH_MARKER.length).split(/\r?\n/, 1)[0] ?? ''
    return path || undefined
  } catch {
    return undefined
  }
}

/**
 * Apps GUI no macOS podem iniciar com PATH mínimo, escondendo CLIs instaladas
 * pelo usuário. Prioriza o PATH do shell de login e mantém o PATH já herdado.
 */
export function hydrateUserPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
  exists: (candidate: string) => boolean = existsSync,
  loginPath: () => string | undefined = () => {
    let shell = env.SHELL
    if (!shell) {
      try {
        const userShell = userInfo().shell
        if (userShell) shell = userShell
      } catch { /* o PATH herdado continua disponível */ }
    }
    return readLoginShellPath(shell)
  }
): string {
  const current = (env.PATH ?? '').split(delimiter).filter(Boolean)
  if (platform === 'win32') return current.join(delimiter)
  const fromLoginShell = platform === 'darwin' ? (loginPath() ?? '').split(delimiter).filter(Boolean) : []
  const extras = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    join(home, '.local', 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.volta', 'bin'),
    join(home, '.asdf', 'shims'),
    join(home, '.bun', 'bin'),
    join(home, '.cargo', 'bin')
  ]
  const paths: string[] = []
  const seen = new Set<string>()
  const add = (dir: string, mustExist = false) => {
    if (!dir || seen.has(dir) || (mustExist && !exists(dir))) return
    paths.push(dir)
    seen.add(dir)
  }
  for (const dir of fromLoginShell) add(dir)
  for (const dir of current) add(dir)
  for (const dir of extras) {
    add(dir, true)
  }
  const merged = paths.join(delimiter)
  env.PATH = merged
  return merged
}

/** Procura o executável no PATH sem shell. */
export const defaultResolveExecutable: ResolveExecutable = (command) => {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const names = process.platform === 'win32' ? [command, ...(process.env.PATHEXT ?? '.EXE;.CMD').split(';').map((ext) => command + ext)] : [command]
  for (const dir of dirs) for (const name of names) {
    const candidate = join(dir, name)
    try { accessSync(candidate, constants.X_OK); return candidate } catch { /* próximo */ }
  }
  return undefined
}

const hasFlag = (help: string, flag: string) => new RegExp(`(?<![\\w-])${flag.replace(/[-]/g, '\\-')}(?![\\w-])`).test(help)
const VERSION_PATTERN = /\d+\.\d+(\.\d+)?/

const actionFor = (spec: ToolSpec, state: ToolState): string => ({
  missing: `Instale o ${spec.label}, deixe-o no PATH e verifique de novo.`,
  signed_out: spec.signInHint,
  incompatible: `Atualize o ${spec.label} para uma versão mais recente e verifique de novo.`,
  error: `Verifique de novo. Se persistir, abra o ${spec.label} no terminal para ver o que acontece.`,
  ready: 'Nada a fazer: pronto para usar.'
})[state]

export interface DetectOptions {
  exec?: ToolExec
  resolveExecutable?: ResolveExecutable
  now?: () => Date
  timeoutMs?: number
}

export async function detectTool(spec: ToolSpec, options: DetectOptions = {}): Promise<ToolDetection> {
  const exec = options.exec ?? defaultExec
  const resolve = options.resolveExecutable ?? defaultResolveExecutable
  const timeoutMs = options.timeoutMs ?? TOOL_PROBE_TIMEOUT_MS
  const checkedAt = (options.now?.() ?? new Date()).toISOString()
  const done = (state: ToolState, extra: { executablePath?: string; version?: string; detail?: string } = {}): ToolDetection =>
    ({ provider: spec.provider, state, checkedAt, nextAction: actionFor(spec, state), ...extra })

  const executablePath = resolve(spec.command)
  if (!executablePath) return done('missing', { detail: `${spec.command} não foi encontrado no PATH.` })

  const version = await exec(executablePath, ['--version'], { timeoutMs })
  if (version.kind === 'not_found') return done('missing', { detail: `${spec.command} não foi encontrado no PATH.` })
  if (version.kind === 'timeout') return done('error', { executablePath, detail: 'A consulta de versão excedeu o tempo limite.' })
  if (version.kind === 'error') return done('error', { executablePath, detail: version.message })
  if (version.code !== 0) return done('error', { executablePath, detail: `--version terminou com código ${version.code}.` })
  const versionText = version.stdout.trim().split('\n')[0]?.trim() ?? ''
  if (!VERSION_PATTERN.test(versionText)) return done('error', { executablePath, detail: 'Saída de versão inesperada.' })

  // Critério verificável de incompatibilidade: flag que o adapter passa e a ajuda da CLI não lista.
  const help = await exec(executablePath, spec.helpArgs, { timeoutMs })
  if (help.kind === 'exit' && help.code === 0) {
    const text = `${help.stdout}\n${help.stderr}`
    const absent = spec.requiredFlags.filter((flag) => !hasFlag(text, flag))
    if (absent.length > 0) return done('incompatible', { executablePath, version: versionText, detail: `Faltam opções exigidas pelo Mirante: ${absent.join(', ')}.` })
  }
  // Ajuda que falha ou expira não prova incompatibilidade; segue para o login.

  const auth = await exec(executablePath, spec.authArgs, { timeoutMs })
  if (auth.kind === 'timeout') return done('error', { executablePath, version: versionText, detail: 'A consulta de login excedeu o tempo limite.' })
  if (auth.kind === 'error') return done('error', { executablePath, version: versionText, detail: auth.message })
  if (auth.kind === 'not_found') return done('missing', { detail: `${spec.command} não foi encontrado no PATH.` })
  if (spec.provider === 'cursor-agent' && auth.kind === 'exit') {
    // `agent status` may exit 0 while printing "Not logged in". Inspect only
    // fixed status phrases; never retain or return the account-bearing output.
    const status = `${auth.stdout}\n${auth.stderr}`.replace(/\u001b\[[0-9;]*m/g, '').toLocaleLowerCase('en-US')
    if (/\bnot\s+(?:logged|signed)\s+in\b|\bunauthenticated\b|\bnot authenticated\b|\bno login\b|\blogin required\b|\bauthentication required\b/.test(status)) {
      return done('signed_out', { executablePath, version: versionText, detail: 'A CLI informa que não há login ativo.' })
    }
    if (auth.code === 0 && /\blogin successful\b|\blogged in\b|\bsigned in\b|\bauthenticated\b/.test(status)) {
      return done('ready', { executablePath, version: versionText })
    }
    return done('error', { executablePath, version: versionText, detail: 'Não foi possível confirmar o login ativo do Cursor CLI.' })
  }
  if (auth.code !== 0) return done('signed_out', { executablePath, version: versionText, detail: 'A CLI informa que não há login ativo.' })
  return done('ready', { executablePath, version: versionText })
}

export const detectTools = (options: DetectOptions = {}): Promise<ToolDetection[]> =>
  Promise.all(TOOL_SPECS.map((spec) => detectTool(spec, options)))

export interface IpcHandleLike { handle(channel: string, handler: () => unknown): void }
export const TOOL_DETECTION_CHANNELS = { detect: 'mirante:runtime:detect-tools', recheck: 'mirante:runtime:recheck-tools' } as const

/** `detect` devolve o último resultado (ou verifica na primeira vez); `recheck` sempre verifica de novo. */
export function registerToolDetectionIpc(ipc: IpcHandleLike, options: DetectOptions = {}) {
  let last: ToolDetection[] | undefined
  let inflight: Promise<ToolDetection[]> | undefined
  const run = () => {
    inflight ??= detectTools(options).then((result) => { last = result; return result }).finally(() => { inflight = undefined })
    return inflight
  }
  ipc.handle(TOOL_DETECTION_CHANNELS.detect, () => last ?? run())
  ipc.handle(TOOL_DETECTION_CHANNELS.recheck, () => run())
}
