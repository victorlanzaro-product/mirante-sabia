import { randomUUID } from 'node:crypto'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import type { ExecutionUsage, Id } from '../../shared/domain'
import type {
  ProviderId,
  RuntimeAdapter,
  RuntimeAvailability,
  RuntimeExit,
  RuntimeLifecycleEvent,
  RuntimeOutput,
  RuntimeRun,
  RuntimeStatus,
  RunSpec
} from '../domain'
import { JsonlParser, type ParsedJsonlLine } from '../codex/jsonl-parser'

// Os contratos abaixo passaram a viver em `src/runtimes/domain.ts`. Reexportamos
// daqui para nao quebrar importadores existentes enquanto o Marco 2 nao move o
// comportamento especifico do Codex para dentro de um adapter proprio.
export type {
  ProviderId,
  RuntimeAvailability,
  RuntimeExit,
  RuntimeLifecycleEvent,
  RuntimeOutput,
  RuntimeRun,
  RuntimeStatus,
  RuntimeUsage
} from '../domain'
export type { RunSpec, RuntimeAdapter } from '../domain'

export interface ClaudeRuntimeOptions {
  cwd: string
  command?: string
  timeoutMs?: number
  killGraceMs?: number
  maxOutputBytes?: number
  maxJsonLineBytes?: number
  onOutput?: (output: RuntimeOutput) => void
  onExit?: (exit: RuntimeExit) => void
  onLifecycle?: (event: RuntimeLifecycleEvent) => void
  /** Dependency injection keeps lifecycle tests independent of a Codex install. */
  spawnImpl?: typeof spawn
  spawnSyncImpl?: typeof spawnSync
  idFactory?: () => Id
  now?: () => Date
}

interface RunState {
  run: RuntimeRun
  child?: ChildProcess
  parser: JsonlParser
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
  sequence: number
}

const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000
const DEFAULT_KILL_GRACE_MS = 2_000
const DEFAULT_MAX_OUTPUT_BYTES = 2 * 1024 * 1024

type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>
const nonNegativeNumber = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
const usageFromRecord = (value: unknown): ProviderUsage | undefined => {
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

/**
 * Main-process-only Codex adapter.
 *
 * It deliberately uses argv (never a shell), keeps ownership of child
 * processes for the lifetime of this instance, parses stdout as incremental
 * JSONL, and emits exactly one terminal callback per run.
 */
export class ClaudeCodeAdapter implements RuntimeAdapter {
  readonly provider: ProviderId = 'claude-code'

  private readonly runs = new Map<Id, RunState>()
  private readonly cwd: string
  private readonly command: string
  private readonly timeoutMs: number
  private readonly killGraceMs: number
  private readonly maxOutputBytes: number
  private readonly maxJsonLineBytes: number
  private readonly onOutput?: (output: RuntimeOutput) => void
  private readonly onExit?: (exit: RuntimeExit) => void
  private readonly onLifecycle?: (event: RuntimeLifecycleEvent) => void
  private readonly spawnImpl: typeof spawn
  private readonly spawnSyncImpl: typeof spawnSync
  private readonly idFactory: () => Id
  private readonly now: () => Date
  private shuttingDown = false

  constructor(options: ClaudeRuntimeOptions)
  /** Compatibility constructor used by the current Main service. */
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(
    optionsOrCwd: ClaudeRuntimeOptions | string,
    compatibilityOnOutput?: (output: RuntimeOutput) => void,
    compatibilityOnExit?: (exit: RuntimeExit) => void,
  ) {
    const options: ClaudeRuntimeOptions = typeof optionsOrCwd === 'string'
      ? { cwd: optionsOrCwd, onOutput: compatibilityOnOutput, onExit: compatibilityOnExit }
      : optionsOrCwd

    this.cwd = options.cwd
    this.command = options.command ?? 'claude'
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.killGraceMs = Math.max(0, options.killGraceMs ?? DEFAULT_KILL_GRACE_MS)
    this.maxOutputBytes = Math.max(1, options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES)
    this.maxJsonLineBytes = Math.max(1, options.maxJsonLineBytes ?? 1024 * 1024)
    this.onOutput = options.onOutput
    this.onExit = options.onExit
    this.onLifecycle = options.onLifecycle
    this.spawnImpl = options.spawnImpl ?? spawn
    this.spawnSyncImpl = options.spawnSyncImpl ?? spawnSync
    this.idFactory = options.idFactory ?? randomUUID
    this.now = options.now ?? (() => new Date())
  }

  /** Kept synchronous for compatibility with the existing IPC handler. */
  isAvailable(cwd = this.cwd): boolean {
    try {
      return this.spawnSyncImpl(this.command, ['--version'], { cwd, shell: false, windowsHide: true }).status === 0
        && this.spawnSyncImpl(this.command, ['auth', 'status'], { cwd, shell: false, windowsHide: true }).status === 0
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
      })
      if (result.status === 0) {
        const output = `${result.stdout ?? ''}`.trim()
        const auth = this.spawnSyncImpl(this.command, ['auth', 'status'], { cwd, shell: false, windowsHide: true, encoding: 'utf8' })
        if (auth.status !== 0) return { available: false, version: output || undefined, error: 'Claude Code sem login ativo.' }
        return { available: true, version: output || undefined }
      }
      return { available: false, error: `${result.stderr ?? ''}`.trim() || `exit code ${result.status ?? 'unknown'}` }
    } catch (error) {
      return { available: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /**
   * Unico ponto do sistema que conhece a linha de comando do Codex. Nenhum
   * argumento vem de string concatenada e nenhum shell e usado: cada item do
   * argv e um elemento separado, entao prompt e modelo nunca viram comando.
   */
  private argsFor(spec: RunSpec): string[] {
    const model = spec.model?.trim()
    const modelArgs = model ? ['--model', model] : []
    const session = spec.resumeSessionId?.trim()
    const access = spec.mode === 'read-only' ? ['--permission-mode', 'plan'] : ['--permission-mode', 'acceptEdits']
    return session
      ? ['-p', '--output-format', 'stream-json', '--verbose', ...modelArgs, ...access, '--resume', session, spec.prompt]
      : ['-p', '--output-format', 'stream-json', '--verbose', ...modelArgs, ...access, spec.prompt]
  }

  async start(spec: RunSpec): Promise<RuntimeRun> {
    const { taskId, prompt } = spec
    if (this.shuttingDown) throw new Error('Codex runtime is shutting down')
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
      sequence: 0,
      usage: {},
    }
    this.runs.set(id, state)
    this.emitLifecycle({ type: 'starting', run: this.snapshot(state.run) })

    try {
      // The operator explicitly selects the workspace in the trusted Main
      // process. Claude Code runs in the explicitly selected workspace.
      const args = this.argsFor(spec)
      const child = this.spawnImpl(this.command, args, {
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
          : code === 0
            ? 'succeeded'
            : 'failed'
      this.finalize(state, code, signal, state.providerError, status)
    })
  }

  private emitParsedLine(state: RunState, line: ParsedJsonlLine) {
    if (line.value && typeof line.value === 'object') {
      const record = line.value as Record<string, unknown>
      if (record.type === 'system' && typeof record.session_id === 'string') state.providerThreadId = record.session_id
      if (record.type === 'error' || record.type === 'result' && record.is_error === true) {
        const error = record.message ?? record.error
        if (typeof error === 'string') state.providerError = error
      }
      if (record.type === 'result' && typeof record.result === 'string') state.finalMessage = record.result
      const providerUsage = usageFromRecord(record.usage) ?? (record.type === 'result' || record.type === 'usage' ? usageFromRecord(record) : undefined)
      if (providerUsage) state.usage = { ...state.usage, ...providerUsage }
    }
    this.emitOutput(state, {
      stream: 'stdout',
      text: line.raw,
      parsed: line.value,
      parseError: line.error,
    })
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

  private installTimeout(state: RunState, timeoutMs: number | undefined) {
    if (state.finalized || !timeoutMs || timeoutMs <= 0 || !Number.isFinite(timeoutMs)) return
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
