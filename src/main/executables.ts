import { spawn, spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { delimiter, join } from 'node:path'

/** Achar e consultar programas do computador, sem conhecer nenhuma ferramenta em particular. */
export const TOOL_KILL_GRACE_MS = 500
const MAX_BUFFER_BYTES = 1024 * 1024

export type ExecOutcome =
  | { kind: 'exit'; code: number; stdout: string; stderr: string }
  | { kind: 'not_found' }
  | { kind: 'timeout' }
  | { kind: 'error'; message: string }

export type ToolExec = (file: string, args: readonly string[], options: { timeoutMs: number }) => Promise<ExecOutcome>
export type ResolveExecutable = (command: string) => string | undefined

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
const LOGIN_PATH_ARGS = ['-lc', `printf '%s%s' '${LOGIN_PATH_MARKER}' "$PATH"`]

function parseLoginPath(stdout: string): string | undefined {
  const markerAt = stdout.lastIndexOf(LOGIN_PATH_MARKER)
  if (markerAt < 0) return undefined
  return stdout.slice(markerAt + LOGIN_PATH_MARKER.length).split(/\r?\n/, 1)[0] || undefined
}

function loginShell(env: NodeJS.ProcessEnv): string | undefined {
  if (env.SHELL) return env.SHELL
  try { return userInfo().shell || undefined } catch { return undefined }
}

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
    const result = run(shell, LOGIN_PATH_ARGS)
    return result.status === 0 ? parseLoginPath(result.stdout) : undefined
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
  loginPath: () => string | undefined = () => readLoginShellPath(loginShell(env))
): string {
  const current = (env.PATH ?? '').split(delimiter).filter(Boolean)
  const grokBin = join(home, '.grok', 'bin')
  if (platform === 'win32') {
    const paths = exists(grokBin) && !current.includes(grokBin) ? [grokBin, ...current] : current
    const merged = paths.join(delimiter)
    env.PATH = merged
    return merged
  }
  const fromLoginShell = platform === 'darwin' ? (loginPath() ?? '').split(delimiter).filter(Boolean) : []
  const extras = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    join(home, '.local', 'bin'),
    grokBin,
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

export interface RefreshPathOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
  exists?: (candidate: string) => boolean
  exec?: ToolExec
}

/** Inclui pastas de ferramentas criadas depois que o app abriu. Não abre shell: serve para cada uso. */
export const readdUserPath = ({ env = process.env, platform = process.platform, home = homedir(), exists = existsSync }: RefreshPathOptions = {}): string =>
  hydrateUserPath(env, platform, home, exists, () => undefined)

/** Relê o PATH como `hydrateUserPath`, sem travar o app enquanto o shell de login responde. */
export async function refreshUserPath(options: RefreshPathOptions = {}): Promise<string> {
  const { env = process.env, platform = process.platform, home = homedir(), exists = existsSync, exec = defaultExec } = options
  const shell = platform === 'darwin' ? loginShell(env) : undefined
  const read = shell ? await exec(shell, LOGIN_PATH_ARGS, { timeoutMs: LOGIN_PATH_TIMEOUT_MS }) : undefined
  const path = read?.kind === 'exit' && read.code === 0 ? parseLoginPath(read.stdout) : undefined
  return hydrateUserPath(env, platform, home, exists, () => path)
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
