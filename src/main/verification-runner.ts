import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'
import { parseVerificationCommands } from '../shared/verification-command'

export interface VerificationResult {
  command: string
  status: 'ok' | 'error' | 'timed_out' | 'cancelled'
  exitCode?: number
  output: string
}

export interface VerificationInput {
  cwd: string
  commands: string
  timeoutMs: number
  signal?: AbortSignal
  env?: NodeJS.ProcessEnv
  killGraceMs?: number
}

const MAX_OUTPUT_CHARS = 16_000
const TRUNCATION_MARK = '[...saída cortada...]\n'
const DEFAULT_KILL_GRACE_MS = 2000
// Tempo para a saída restante ser lida depois que o processo principal sai.
const DRAIN_MS = 150
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|CREDENTIAL|ACCESS_?KEY|DATABASE_URL|CONNECTION_STRING|COOKIE|SSH_AUTH_SOCK)|(^|_)AUTH(_|$)/i
// URL com usuário e senha embutidos (https://usuario:senha@host).
const URL_WITH_PASSWORD = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i

const buildEnv = (base: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(base)) {
    if (value !== undefined && !SECRET_NAME.test(name) && !URL_WITH_PASSWORD.test(value)) env[name] = value
  }
  env.CI = '1'
  return env
}

/** Guarda só o fim da saída, com memória limitada. */
class TailBuffer {
  private text = ''
  private truncated = false

  append(chunk: string) {
    if (!chunk) return
    this.text += chunk
    if (this.text.length > MAX_OUTPUT_CHARS) {
      this.text = this.text.slice(-MAX_OUTPUT_CHARS)
      this.truncated = true
    }
  }

  toString() {
    if (!this.truncated) return this.text
    let tail = this.text.slice(-(MAX_OUTPUT_CHARS - TRUNCATION_MARK.length))
    // Não começar no meio de um par substituto.
    if (/^[\uDC00-\uDFFF]/.test(tail)) tail = tail.slice(1)
    return TRUNCATION_MARK + tail
  }
}

const killGroup = (pid: number | undefined, signal: NodeJS.Signals, fallback?: () => void) => {
  if (pid && process.platform !== 'win32') {
    try {
      process.kill(-pid, signal)
      return
    } catch {
      // O grupo já não existe (ou nunca foi criado): não é erro.
    }
  }
  try { fallback?.() } catch { /* processo já encerrado */ }
}

const runOne = (command: string, cwd: string, budgetMs: number, input: VerificationInput): Promise<VerificationResult> =>
  new Promise((resolve) => {
    const [file, ...args] = command.split(' ')
    const killGraceMs = input.killGraceMs ?? DEFAULT_KILL_GRACE_MS
    const output = new TailBuffer()
    let settled = false
    let stopReason: 'timed_out' | 'cancelled' | undefined
    let exited = false
    let exitCode: number | undefined
    let timeoutTimer: NodeJS.Timeout | undefined
    let forceKillTimer: NodeJS.Timeout | undefined
    let drainTimer: NodeJS.Timeout | undefined
    let hardTimer: NodeJS.Timeout | undefined

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(file, args, {
        cwd,
        env: buildEnv(input.env ?? process.env),
        shell: false,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolve({ command, status: 'error', output: `Não foi possível iniciar o comando: ${(error as Error).message}` })
      return
    }

    const onAbort = () => requestStop('cancelled')

    const finish = (result: Omit<VerificationResult, 'command'>) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      clearTimeout(forceKillTimer)
      clearTimeout(drainTimer)
      clearTimeout(hardTimer)
      input.signal?.removeEventListener('abort', onAbort)
      // O que sobrou do grupo (filhos em segundo plano) não deve continuar vivo.
      if (child.pid) killGroup(child.pid, 'SIGKILL')
      child.stdout?.destroy()
      child.stderr?.destroy()
      resolve({ command, ...result })
    }

    const finishFromExit = () => {
      if (stopReason) finish({ status: stopReason, exitCode, output: output.toString() })
      else if (exitCode === 0) finish({ status: 'ok', exitCode, output: output.toString() })
      else finish({ status: 'error', exitCode, output: output.toString() })
    }

    function requestStop(reason: 'timed_out' | 'cancelled') {
      // Se o processo principal já saiu, o resultado real dele vale mais que o aviso tardio.
      if (settled || stopReason || exited) return
      stopReason = reason
      killGroup(child.pid, 'SIGTERM', () => child.kill('SIGTERM'))
      forceKillTimer = setTimeout(() => {
        killGroup(child.pid, 'SIGKILL', () => child.kill('SIGKILL'))
        // Se nem o SIGKILL for notado, não deixa a verificação pendurada.
        hardTimer = setTimeout(() => finish({ status: reason, output: output.toString() }), 1000)
      }, killGraceMs)
    }

    for (const stream of [child.stdout, child.stderr]) {
      const decoder = new StringDecoder('utf8')
      stream?.on('data', (chunk: Buffer) => output.append(decoder.write(chunk)))
      stream?.on('end', () => output.append(decoder.end()))
      stream?.on('error', () => undefined)
    }

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        const message = existsSync(cwd)
          ? `Comando não foi encontrado: ${file}`
          : `A pasta do projeto não foi encontrada: ${cwd}`
        finish({ status: 'error', output: message })
      } else {
        finish({ status: 'error', output: `Não foi possível iniciar o comando: ${error.message}` })
      }
    })

    child.on('exit', (code) => {
      exited = true
      exitCode = code === null ? undefined : code
      // Um filho em segundo plano pode segurar a saída aberta: não espera para sempre.
      drainTimer = setTimeout(finishFromExit, DRAIN_MS)
    })
    child.on('close', () => {
      if (exited) finishFromExit()
    })

    timeoutTimer = setTimeout(() => requestStop('timed_out'), Math.max(0, budgetMs))
    if (input.signal) {
      if (input.signal.aborted) onAbort()
      else input.signal.addEventListener('abort', onAbort, { once: true })
    }
  })

export async function runVerification(input: VerificationInput): Promise<VerificationResult[]> {
  const commands = parseVerificationCommands(input.commands)
  const results: VerificationResult[] = []
  const deadline = Date.now() + input.timeoutMs
  for (const command of commands) {
    if (input.signal?.aborted) {
      results.push({ command, status: 'cancelled', output: '' })
      break
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      results.push({ command, status: 'timed_out', output: 'O tempo limite acabou antes deste comando começar.' })
      break
    }
    const result = await runOne(command, input.cwd, remaining, input)
    results.push(result)
    if (result.status !== 'ok') break
  }
  return results
}
