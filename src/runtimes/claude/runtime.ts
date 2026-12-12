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

export class ClaudeCodeAdapter extends CommonCliRuntime {
  constructor(options: ClaudeRuntimeOptions)
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(optionsOrCwd: ClaudeRuntimeOptions | string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void) {
    const options: ClaudeRuntimeOptions = typeof optionsOrCwd === 'string' ? { cwd: optionsOrCwd, onOutput, onExit } : optionsOrCwd
    super({ ...options, provider: 'claude-code', command: options.command ?? 'claude', authArgs: ['auth', 'status'], unavailableMessage: 'Claude Code sem login ativo.' })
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
