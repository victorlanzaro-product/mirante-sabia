import { spawn, spawnSync } from 'node:child_process'
import type { ExecutionUsage, Id } from '../../shared/domain'
import type { RuntimeAdapter, RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RunSpec } from '../domain'
import { CommonCliRuntime, usageFromRecord, type CommonCliRuntimeOptions, type RunState } from '../cli-runtime'
import type { ParsedJsonlLine } from '../jsonl-parser'

export type { RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RuntimeUsage } from '../domain'
export type { RunSpec, RuntimeAdapter } from '../domain'

export type ClaudeRuntimeOptions = Omit<CommonCliRuntimeOptions, 'provider' | 'authArgs' | 'unavailableMessage' | 'command'> & { command?: string }
type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>
const optionalUsage = (value: unknown): ProviderUsage | undefined => {
  const parsed = usageFromRecord(value)
  if (!parsed) return undefined
  return Object.fromEntries(Object.entries(parsed).filter(([, metric]) => metric !== undefined)) as ProviderUsage
}

/** Lista positiva do modo read-only: nenhuma ferramenta de escrita ou execução (Edit, Write, Bash, NotebookEdit...). */
export const CLAUDE_READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob'] as const

/** Fonte única do comando e das consultas de login; a detecção de ferramentas reaproveita estes valores. */
export const CLAUDE_COMMAND = 'claude'
export const CLAUDE_AUTH_ARGS: readonly string[] = ['auth', 'status']
/** Flags que `argsFor` realmente passa ao `claude`; sua ausência em `claude --help` indica CLI incompatível. */
export const CLAUDE_REQUIRED_FLAGS: readonly string[] = ['--print', '--output-format', '--verbose', '--model', '--tools', '--permission-mode', '--resume']
export const CLAUDE_HELP_ARGS: readonly string[] = ['--help']

export class ClaudeCodeAdapter extends CommonCliRuntime {
  private readonly toolByUseId = new Map<string, { tool: 'shell' | 'edit' | 'read' | 'search' | 'web' | 'other'; target: string }>()
  constructor(options: ClaudeRuntimeOptions)
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(optionsOrCwd: ClaudeRuntimeOptions | string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void) {
    const options: ClaudeRuntimeOptions = typeof optionsOrCwd === 'string' ? { cwd: optionsOrCwd, onOutput, onExit } : optionsOrCwd
    super({ ...options, provider: 'claude-code', command: options.command ?? CLAUDE_COMMAND, authArgs: [...CLAUDE_AUTH_ARGS], unavailableMessage: 'Claude Code sem login ativo.' })
  }

  protected argsFor(spec: RunSpec): string[] {
    const model = spec.model?.trim()
    const modelArgs = model ? ['--model', model] : []
    const session = spec.resumeSessionId?.trim()
    const access = spec.mode === 'read-only'
      ? ['--tools', CLAUDE_READ_ONLY_TOOLS.join(','), '--permission-mode', 'plan']
      : ['--permission-mode', 'acceptEdits']
    // '--tools' é variadico no CLI; '--' garante que o prompt nunca seja lido como nome de ferramenta ou flag.
    return session
      ? ['-p', '--output-format', 'stream-json', '--verbose', ...modelArgs, ...access, '--resume', session, '--', spec.prompt]
      : ['-p', '--output-format', 'stream-json', '--verbose', ...modelArgs, ...access, '--', spec.prompt]
  }

  protected translateLine(state: RunState, line: ParsedJsonlLine): void {
    if (!line.value || typeof line.value !== 'object') return
    const record = line.value as Record<string, unknown>
    if (record.type === 'assistant' || record.type === 'user') {
      const message = record.message && typeof record.message === 'object' ? record.message as Record<string, unknown> : record
      const content = Array.isArray(message.content) ? message.content : []
      for (const blockValue of content) {
        if (!blockValue || typeof blockValue !== 'object') continue
        const block = blockValue as Record<string, unknown>
        if (block.type === 'tool_use') {
          const name = String(block.name ?? '')
          const input = block.input && typeof block.input === 'object' ? block.input as Record<string, unknown> : {}
          const tool = /bash|shell/i.test(name) ? 'shell' : /edit|write/i.test(name) ? 'edit' : /read/i.test(name) ? 'read' : /search|grep|glob/i.test(name) ? 'search' : /web|browser/i.test(name) ? 'web' : 'other'
          const target = String(input.file_path ?? input.path ?? input.pattern ?? input.query ?? name)
          const useId = String(block.id ?? '')
          if (useId) this.toolByUseId.set(`${state.run.id}:${useId}`, { tool, target })
          this.emitActivity(state, { kind: 'tool_started', tool, target })
        } else if (block.type === 'tool_result') {
          const isError = block.is_error === true
          const useId = String(block.tool_use_id ?? '')
          const prior = this.toolByUseId.get(`${state.run.id}:${useId}`)
          this.emitActivity(state, { kind: 'tool_finished', tool: prior?.tool ?? 'other', target: prior?.target ?? 'resultado da ferramenta', status: isError ? 'error' : 'ok' })
          if (useId) this.toolByUseId.delete(`${state.run.id}:${useId}`)
        }
      }
    }
    if (record.type === 'system' && typeof record.session_id === 'string') state.providerThreadId = record.session_id
    if (record.type === 'error' || (record.type === 'result' && record.is_error === true)) {
      const error = record.message ?? record.error ?? record.result
      if (typeof error === 'string') state.providerError = error
    }
    if (record.type === 'result' && typeof record.result === 'string') state.finalMessage = record.result
    const usage = optionalUsage(record.usage) ?? (record.type === 'result' || record.type === 'usage' ? optionalUsage(record) : undefined)
    if (usage) state.usage = { ...state.usage, ...usage }
  }
}
