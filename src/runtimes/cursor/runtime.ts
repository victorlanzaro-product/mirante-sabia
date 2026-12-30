import type { ExecutionUsage, Id } from '../../shared/domain'
import { CommonCliRuntime, extractErrorMessage, nonNegativeNumber, shellTarget, usageFromRecord, type CommonCliRuntimeOptions, type RunState } from '../cli-runtime'
import type { ParsedJsonlLine } from '../jsonl-parser'
import type { RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RunSpec } from '../domain'
import { CURSOR_WRITE_BLOCK_MESSAGE } from '../../shared/provider-capabilities'

export type { RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RuntimeUsage } from '../domain'
export type { RuntimeAdapter, RunSpec } from '../domain'
export type CursorRuntimeOptions = Omit<CommonCliRuntimeOptions, 'provider' | 'authArgs' | 'unavailableMessage' | 'command'> & { command?: string }

type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>
type ToolKind = 'shell' | 'edit' | 'read' | 'search' | 'web' | 'other'

/** Fonte única da linha de comando, detecção e formato de ajuda do Cursor CLI. */
export const CURSOR_COMMAND = 'agent'
export const CURSOR_AUTH_ARGS: readonly string[] = ['status']
export const CURSOR_HELP_ARGS: readonly string[] = ['--help']
/** O instalador unificado aceita `-p`/`--print` e `--trust`, mas o `--help` lista `-p`/`--single` e omite `--trust`. */
export const CURSOR_REQUIRED_FLAGS: readonly string[] = ['--output-format', '--model', '--resume', '--mode', '--sandbox']

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const textBlocks = (value: unknown): string => Array.isArray(value)
  ? value.map((part) => object(part)).filter((part) => part.type === 'text' && typeof part.text === 'string').map((part) => part.text as string).join('\n\n')
  : ''

function toolDetails(value: unknown): { kind: ToolKind; command?: string; target: string } {
  const call = object(value)
  const entry = Object.entries(call)[0]
  if (!entry) return { kind: 'other', target: 'ferramenta' }
  const [name, raw] = entry
  const record = object(raw)
  const args = object(record.args)
  const lower = name.toLowerCase()
  const kind: ToolKind = /shell|command|terminal/.test(lower) ? 'shell'
    : /write|edit|patch/.test(lower) ? 'edit'
      : /read/.test(lower) ? 'read'
        : /search|grep|glob/.test(lower) ? 'search'
          : /web|browser/.test(lower) ? 'web' : 'other'
  const command = kind === 'shell' && typeof args.command === 'string' ? args.command.trim() : undefined
  const target = command ? shellTarget(command) : String(args.path ?? args.file_path ?? args.query ?? args.pattern ?? args.url ?? name)
  return { kind, ...(command ? { command } : {}), target }
}

function cursorUsage(value: unknown): ProviderUsage | undefined {
  const raw = object(value)
  const parsed = usageFromRecord(raw)
  if (!parsed) return undefined
  const uncached = nonNegativeNumber(raw.inputTokens) ?? nonNegativeNumber(raw.input_tokens)
  const cacheRead = nonNegativeNumber(raw.cacheReadTokens) ?? nonNegativeNumber(raw.cache_read_input_tokens) ?? 0
  const cacheWrite = nonNegativeNumber(raw.cacheWriteTokens) ?? nonNegativeNumber(raw.cache_creation_input_tokens) ?? 0
  return {
    ...parsed,
    // Cursor reports uncached input separately; the shared field is total input.
    ...(uncached !== undefined ? { inputTokens: uncached + cacheRead + cacheWrite } : {}),
    ...(raw.cacheReadTokens !== undefined || raw.cache_read_input_tokens !== undefined ? { cachedInputTokens: cacheRead } : {})
  }
}

export class CursorAgentAdapter extends CommonCliRuntime {
  private readonly toolsByCallId = new Map<string, { kind: ToolKind; command?: string; target: string }>()

  constructor(options: CursorRuntimeOptions)
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(optionsOrCwd: CursorRuntimeOptions | string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void) {
    const options: CursorRuntimeOptions = typeof optionsOrCwd === 'string' ? { cwd: optionsOrCwd, onOutput, onExit } : optionsOrCwd
    super({ ...options, provider: 'cursor-agent', command: options.command ?? CURSOR_COMMAND, authArgs: [...CURSOR_AUTH_ARGS], unavailableMessage: 'Cursor CLI sem login ativo.' })
  }

  protected argsFor(spec: RunSpec): string[] {
    if (spec.mode !== 'read-only') throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)
    const args = ['-p', '--output-format', 'stream-json', '--sandbox', 'enabled', '--trust']
    args.push('--mode', 'ask')
    if (spec.model?.trim()) args.push('--model', spec.model.trim())
    if (spec.resumeSessionId?.trim()) args.push('--resume', spec.resumeSessionId.trim())
    args.push(`Pedido do Mirante:\n${spec.prompt}`)
    return args
  }

  protected translateLine(state: RunState, line: ParsedJsonlLine): void {
    if (!line.value || typeof line.value !== 'object') return
    const record = line.value as Record<string, unknown>
    if (record.type === 'system' && typeof record.session_id === 'string') state.providerThreadId = record.session_id

    if (record.type === 'assistant') {
      const message = object(record.message)
      const text = textBlocks(message.content)
      if (text) this.emitText(state, text, true)
    }

    if (record.type === 'tool_call') {
      const details = toolDetails(record.tool_call)
      const callId = typeof record.call_id === 'string' ? record.call_id : ''
      const started = record.subtype === 'started'
      const toolError = object(record.tool_call)
      const nested = Object.values(toolError).map(object)[0] ?? {}
      const exitCode = typeof nested.exit_code === 'number' ? nested.exit_code : typeof nested.exitCode === 'number' ? nested.exitCode : undefined
      const failed = nested.is_error === true || nested.isError === true || nested.status === 'failed' || (exitCode !== undefined && exitCode !== 0)
      if (started) {
        if (callId) this.toolsByCallId.set(`${state.run.id}:${callId}`, details)
        this.emitActivity(state, { kind: 'tool_started', tool: details.kind, target: details.target, ...(details.command ? { command: details.command } : {}) })
      } else if (record.subtype === 'completed') {
        const previous = this.toolsByCallId.get(`${state.run.id}:${callId}`) ?? details
        this.emitActivity(state, { kind: 'tool_finished', tool: previous.kind, target: previous.target, ...(previous.command ? { command: previous.command } : {}), ...(exitCode !== undefined ? { exitCode } : {}), status: failed ? 'error' : 'ok' })
        if (previous.command) record.mirante_commands = [{ command: previous.command, output: String(nested.output ?? nested.result ?? ''), isError: failed }]
        if (callId) this.toolsByCallId.delete(`${state.run.id}:${callId}`)
      }
    }

    if (record.type === 'result') {
      if (typeof record.result === 'string') state.finalMessage = record.result
      if (record.is_error === true || record.subtype === 'error') {
        state.providerError = extractErrorMessage(record.result) ?? extractErrorMessage(record.error) ?? extractErrorMessage(record.message) ?? 'Cursor CLI reportou erro sem mensagem.'
      }
    }

    const usage = cursorUsage(record.usage) ?? (record.type === 'usage' ? cursorUsage(record) : undefined)
    if (usage) state.usage = { ...state.usage, ...usage }
  }
}
