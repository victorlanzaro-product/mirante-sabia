import { randomUUID } from 'node:crypto'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import type { ExecutionUsage, Id } from '../shared/domain'
import type {
  ProviderId,
  RuntimeAdapter,
  RuntimeAvailability,
  RuntimeExit,
  RuntimeLifecycleEvent,
  RuntimeOutput,
  RuntimeActivity,
  RuntimeRun,
  RuntimeText,
  RuntimeStatus,
  RunSpec
} from './domain'
import { JsonlParser, type ParsedJsonlLine } from './jsonl-parser'
import { detectUsageLimit } from './usage-limit'

export interface CommonCliRuntimeOptions {
  permissionHook?: import('./domain').RuntimeAdapterOptions['permissionHook']
  provider: ProviderId
  command?: string
  authArgs: string[]
  unavailableMessage: string
  cwd: string
  timeoutMs?: number
  killGraceMs?: number
  maxOutputBytes?: number
  maxJsonLineBytes?: number
  onOutput?: (output: RuntimeOutput) => void
  onExit?: (exit: RuntimeExit) => void
  onLifecycle?: (event: RuntimeLifecycleEvent) => void
  onActivity?: (activity: RuntimeActivity) => void
  onText?: (text: RuntimeText) => void
  /** Dependency injection keeps lifecycle tests independent of a CLI install. */
  spawnImpl?: typeof spawn
  spawnSyncImpl?: typeof spawnSync
  idFactory?: () => Id
  now?: () => Date
}

export interface RunState {
  run: RuntimeRun
  child?: ChildProcess
  parser: JsonlParser
  deadline?: number
  remaining?: number
  timeoutTimer?: NodeJS.Timeout
  forceKillTimer?: NodeJS.Timeout
  cancelRequested: boolean
  timeoutRequested: boolean
  finalized: boolean
  outputBytes: number
  outputLines: number
  truncationEmitted: boolean
  providerThreadId?: string
  finalMessage?: string
  usage: Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>
  providerError?: string
  /** Último rate_limit_info recusado entregue como evento JSON estruturado pelo Claude. */
  claudeRateLimitInfo?: unknown
  /** Erro não fatal (ex.: reconexão do provider); só vira mensagem se a execução falhar por outro motivo. */
  softError?: string
  stderrTail: string
  sequence: number
  /** O provider já entregou texto em pedaços (deltas); mensagens inteiras não repetem o texto. */
  textDeltas?: boolean
}

const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000
const DEFAULT_KILL_GRACE_MS = 2_000
const DEFAULT_MAX_OUTPUT_BYTES = 2 * 1024 * 1024
const STDERR_TAIL_LIMIT = 2_000
const AVAILABILITY_TIMEOUT_MS = 5_000

export function extractErrorMessage(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (value && typeof value === 'object') {
    const message = (value as Record<string, unknown>).message
    if (typeof message === 'string' && message.trim()) return message.trim()
  }
  return undefined
}

type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>
/** Alvo curto de um comando shell (primeira palavra); igual nos dois providers. */
export const shellTarget = (command: string): string => command.trim().split(/\s+/)[0] ?? ''
export const nonNegativeNumber = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
export const usageFromRecord = (value: unknown): ProviderUsage | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const read = (...keys: string[]) => keys.map((key) => nonNegativeNumber(record[key])).find((item): item is number => item !== undefined)
  const usage: ProviderUsage = {
    inputTokens: read('input_tokens', 'inputTokens', 'prompt_tokens', 'promptTokens'),
    cachedInputTokens: read('cached_input_tokens', 'cachedInputTokens', 'cache_read_input_tokens', 'cacheReadInputTokens'),
    outputTokens: read('output_tokens', 'outputTokens', 'completion_tokens', 'completionTokens'),
    estimatedCostUsd: read('estimated_cost_usd', 'estimatedCostUsd', 'cost_usd', 'costUsd', 'total_cost_usd', 'totalCostUsd')
  }
  return Object.values(usage).some((item) => item !== undefined) ? usage : undefined
}

/** Shared main-process CLI executor: argv spawning, JSONL, bounds, timeout and cancellation. */
export abstract class CommonCliRuntime implements RuntimeAdapter {
  readonly provider: ProviderId

  private readonly runs = new Map<Id, RunState>()
  private readonly cwd: string
  protected readonly command: string
  private readonly authArgs: string[]
  private readonly unavailableMessage: string
  private readonly timeoutMs: number
  private readonly killGraceMs: number
  private readonly maxOutputBytes: number
  private readonly maxJsonLineBytes: number
  private readonly onOutput?: (output: RuntimeOutput) => void
  private readonly onExit?: (exit: RuntimeExit) => void
  private readonly onLifecycle?: (event: RuntimeLifecycleEvent) => void
  private readonly onActivity?: (activity: RuntimeActivity) => void
  private readonly onText?: (text: RuntimeText) => void
  private readonly spawnImpl: typeof spawn
  private readonly spawnSyncImpl: typeof spawnSync
  private readonly idFactory: () => Id
  private readonly now: () => Date
  private shuttingDown = false

  private readonly permissionHook: CommonCliRuntimeOptions['permissionHook']
  constructor(options: CommonCliRuntimeOptions) {
    this.permissionHook = options.permissionHook
    this.provider = options.provider

    this.cwd = options.cwd
    this.command = options.command ?? 'cli'
    this.authArgs = options.authArgs
    this.unavailableMessage = options.unavailableMessage
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.killGraceMs = Math.max(0, options.killGraceMs ?? DEFAULT_KILL_GRACE_MS)
    this.maxOutputBytes = Math.max(1, options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES)
    this.maxJsonLineBytes = Math.max(1, options.maxJsonLineBytes ?? 1024 * 1024)
    this.onOutput = options.onOutput
    this.onExit = options.onExit
    this.onLifecycle = options.onLifecycle
    this.onActivity = options.onActivity
    this.onText = options.onText
    this.spawnImpl = options.spawnImpl ?? spawn
    this.spawnSyncImpl = options.spawnSyncImpl ?? spawnSync
    this.idFactory = options.idFactory ?? randomUUID
    this.now = options.now ?? (() => new Date())
  }

  /** Kept synchronous for compatibility with the existing IPC handler. */
  isAvailable(cwd = this.cwd): boolean {
    try {
      return this.spawnSyncImpl(this.command, ['--version'], { cwd, shell: false, windowsHide: true, timeout: AVAILABILITY_TIMEOUT_MS }).status === 0
        && this.spawnSyncImpl(this.command, this.authArgs, { cwd, shell: false, windowsHide: true, timeout: AVAILABILITY_TIMEOUT_MS }).status === 0
    } catch {
      return false
    }
  }

  async checkAvailability(cwd = this.cwd): Promise<RuntimeAvailability> {
    try {
      const result = this.spawnSyncImpl(this.command, ['--version'], {
        cwd,
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        timeout: AVAILABILITY_TIMEOUT_MS,
      })
      if (result.status === 0) {
        const output = `${result.stdout ?? ''}`.trim()
        const auth = this.spawnSyncImpl(this.command, this.authArgs, { cwd, shell: false, windowsHide: true, encoding: 'utf8', timeout: AVAILABILITY_TIMEOUT_MS })
        if (auth.status !== 0) return { available: false, version: output || undefined, error: this.unavailableMessage }
        return { available: true, version: output || undefined }
      }
      return { available: false, error: `${result.stderr ?? ''}`.trim() || `exit code ${result.status ?? 'unknown'}` }
    } catch (error) {
      return { available: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  protected emitActivity(state: RunState, activity: Omit<RuntimeActivity, 'runId' | 'sequence'>) {
    const event: RuntimeActivity = { ...activity, runId: state.run.id, sequence: ++state.sequence }
    try { this.onActivity?.(event) } catch { /* observers must not break process handling */ }
  }

  /** Texto da resposta; `replace` abre uma mensagem nova (ver `RuntimeText`). */
  protected emitText(state: RunState, text: string, replace = false) {
    if (!text && !replace) return
    const event: RuntimeText = { runId: state.run.id, text, ...(replace ? { replace: true } : {}), sequence: ++state.sequence }
    try { this.onText?.(event) } catch { /* observers must not break process handling */ }
  }

  /** Provider adapters supply argv; execution invariants remain here. */
  protected abstract argsFor(spec: RunSpec, hookUrl?: string): string[]
  protected abstract translateLine(state: RunState, line: ParsedJsonlLine): void

  async start(spec: RunSpec): Promise<RuntimeRun> {
    const { taskId, prompt } = spec
    if (this.shuttingDown) throw new Error(`${this.provider} runtime is shutting down`)
    if (!taskId.trim()) throw new Error('taskId is required')
    if (!prompt.trim()) throw new Error('prompt is required')

    const id = spec.runId || this.idFactory()
    if (this.runs.has(id)) throw new Error(`Runtime run already exists: ${id}`)

    const startedAt = this.isoNow()
    const state: RunState = {
      run: { id, taskId, provider: this.provider, status: 'starting', startedAt },
      parser: new JsonlParser({ maxLineBytes: this.maxJsonLineBytes }),
      cancelRequested: false,
      timeoutRequested: false,
      finalized: false,
      outputBytes: 0,
      outputLines: 0,
      truncationEmitted: false,
      stderrTail: '',
      sequence: 0,
      usage: {},
    }
    this.runs.set(id, state)
    this.emitLifecycle({ type: 'starting', run: this.snapshot(state.run) })

    try {
      // The operator explicitly selects the workspace in the trusted Main process.
      const hook = this.provider === 'claude-code' && spec.mode === 'workspace-write' ? this.permissionHook?.(id) : undefined
      const args = this.argsFor(spec, hook?.url)
      const child = this.spawnImpl(this.command, args, {
        ...(hook ? { env: { ...process.env, MIRANTE_HOOK_TOKEN: hook.token } } : {}),
        cwd: spec.cwd || this.cwd,
        shell: false,
        detached: process.platform !== 'win32',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      state.child = child
      state.run.pid = child.pid
      this.attachChild(state)

      if (state.finalized) return this.snapshot(state.run)
      state.run.status = 'running'
      this.emitLifecycle({ type: 'running', run: this.snapshot(state.run) })
      this.installTimeout(state, spec.timeoutMs ?? this.timeoutMs)
      return this.snapshot(state.run)
    } catch (error) {
      this.finalize(state, null, null, error instanceof Error ? error.message : String(error), 'failed')
      return this.snapshot(state.run)
    }
  }

  async cancel(runId: Id): Promise<void> {
    const state = this.runs.get(runId)
    if (!state || state.finalized) return
    if (state.cancelRequested || state.timeoutRequested) return

    state.cancelRequested = true
    this.terminate(state, 'SIGTERM')
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return
    this.shuttingDown = true

    const active = [...this.runs.values()].filter((state) => !state.finalized)
    await Promise.all(active.map((state) => this.cancel(state.run.id)))

    const deadline = Date.now() + this.killGraceMs + 100
    while (this.runs.size && Date.now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 10))
    }

    for (const state of [...this.runs.values()]) {
      if (!state.finalized) {
        this.terminate(state, 'SIGKILL')
        this.finalize(state, null, 'SIGKILL', 'Runtime shutdown', 'cancelled')
      }
    }
  }

  private attachChild(state: RunState) {
    const child = state.child
    if (!child) return

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (state.finalized) return
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (!this.reserveOutput(state, text)) return
      for (const line of state.parser.push(text)) this.emitParsedLine(state, line)
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (state.finalized) return
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      state.stderrTail = `${state.stderrTail}${text}`.slice(-STDERR_TAIL_LIMIT)
      if (!this.reserveOutput(state, text)) return
      this.emitOutput(state, { stream: 'stderr', text })
    })
    child.once('error', (error: Error) => {
      if (state.finalized) return
      for (const line of state.parser.flush()) this.emitParsedLine(state, line)
      const message = error.message
      this.emitOutput(state, { stream: 'stderr', text: message })
      state.providerError = message
      this.finalize(state, null, null, message, 'failed')
    })
    child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
      if (state.finalized) return
      for (const line of state.parser.flush()) this.emitParsedLine(state, line)
      const status = state.timeoutRequested
        ? 'timed_out'
        : state.cancelRequested
          ? 'cancelled'
          : code === 0 && !state.providerError
            ? 'succeeded'
            : 'failed'
      const errorMessage = state.providerError || (status === 'failed' ? state.softError || state.stderrTail.trim() || undefined : undefined)
      this.finalize(state, code, signal, errorMessage, status)
    })
  }

  private emitParsedLine(state: RunState, line: ParsedJsonlLine) {
    this.translateLine(state, line)
    this.emitOutput(state, { stream: 'stdout', text: line.raw, parsed: line.value, parseError: line.error })
  }

  private emitOutput(state: RunState, output: Omit<RuntimeOutput, 'runId' | 'sequence'>) {
    state.outputLines += Math.max(1, output.text.split(/\r?\n/).length - 1)
    const complete: RuntimeOutput = {
      runId: state.run.id,
      sequence: ++state.sequence,
      ...output,
    }
    try { this.onOutput?.(complete) } catch { /* observers must not break process handling */ }
    this.emitLifecycle({ type: 'output', output: complete })
  }

  private reserveOutput(state: RunState, text: string): boolean {
    const bytes = Buffer.byteLength(text, 'utf8')
    if (state.outputBytes + bytes <= this.maxOutputBytes) {
      state.outputBytes += bytes
      return true
    }
    if (!state.truncationEmitted) {
      state.truncationEmitted = true
      this.emitOutput(state, {
        stream: 'stderr',
        text: `[runtime output truncated after ${this.maxOutputBytes} bytes]`,
        truncated: true,
      })
    }
    return false
  }

  holdTimeout(runId: Id, held: boolean) {
    const state = this.runs.get(runId)
    if (!state || state.finalized || state.timeoutRequested || state.cancelRequested) return
    if (held && state.timeoutTimer && state.deadline !== undefined) {
      clearTimeout(state.timeoutTimer)
      state.timeoutTimer = undefined
      state.remaining = Math.max(1, state.deadline - Date.now())
    } else if (!held && state.remaining !== undefined) {
      this.installTimeout(state, state.remaining)
      state.remaining = undefined
    }
  }

  private installTimeout(state: RunState, timeoutMs: number | undefined) {
    if (state.finalized || !timeoutMs || timeoutMs <= 0 || !Number.isFinite(timeoutMs)) return
    state.deadline = Date.now() + timeoutMs
    state.timeoutTimer = setTimeout(() => {
      if (state.finalized) return
      state.timeoutRequested = true
      state.providerError = `Runtime timeout after ${timeoutMs} ms`
      this.terminate(state, 'SIGTERM')
    }, timeoutMs)
    state.timeoutTimer.unref?.()
  }

  private terminate(state: RunState, signal: NodeJS.Signals) {
    const child = state.child
    if (!child || state.finalized) return

    this.killProcess(child, signal)
    if (signal === 'SIGTERM' && !state.forceKillTimer) {
      state.forceKillTimer = setTimeout(() => {
        if (state.finalized) return
        this.terminate(state, 'SIGKILL')
        const status = state.timeoutRequested ? 'timed_out' : 'cancelled'
        this.finalize(state, null, 'SIGKILL', state.providerError, status)
      }, this.killGraceMs)
      state.forceKillTimer.unref?.()
    }
  }

  private killProcess(child: ChildProcess, signal: NodeJS.Signals) {
    if (child.pid && process.platform !== 'win32') {
      try {
        process.kill(-child.pid, signal)
        return
      } catch {
        // The process may not have created a group or may already be gone.
      }
    }
    try { child.kill(signal) } catch { /* process already exited */ }
  }

  private finalize(
    state: RunState,
    code: number | null,
    signal: NodeJS.Signals | null,
    error: string | undefined,
    status: Exclude<RuntimeStatus, 'queued' | 'starting' | 'running' | 'completed'>,
  ) {
    if (state.finalized) return
    state.finalized = true
    if (state.timeoutTimer) clearTimeout(state.timeoutTimer)
    if (state.forceKillTimer) clearTimeout(state.forceKillTimer)
    this.runs.delete(state.run.id)

    state.run.status = status
    state.run.finishedAt = this.isoNow()
    state.run.code = code
    state.run.signal = signal
    if (error) state.run.error = error

    const usageLimit = status !== 'succeeded' ? detectUsageLimit({
      provider: this.provider,
      providerError: error ?? state.providerError,
      stderrTail: state.stderrTail,
      exitCode: code,
      now: this.now(),
      claudeRateLimitInfo: state.claudeRateLimitInfo,
    }) : undefined

    const exit: RuntimeExit = {
      runId: state.run.id,
      taskId: state.run.taskId,
      code,
      signal,
      status,
      startedAt: state.run.startedAt,
      finishedAt: state.run.finishedAt,
      error,
      providerThreadId: state.providerThreadId,
      outputBytes: state.outputBytes,
      outputLines: state.outputLines,
      ...(Object.values(state.usage).some((value) => value !== undefined) ? { usage: state.usage } : {}),
      finalMessage: state.finalMessage,
      ...(usageLimit ? { usageLimit } : {}),
    }
    try { this.onExit?.(exit) } catch { /* observers must not break cleanup */ }
    this.emitLifecycle({ type: 'finished', result: exit })
  }

  private emitLifecycle(event: RuntimeLifecycleEvent) {
    try { this.onLifecycle?.(event) } catch { /* observers must not break process handling */ }
  }

  private snapshot(run: RuntimeRun): RuntimeRun {
    return { ...run }
  }

  private isoNow() {
    return this.now().toISOString()
  }
}
