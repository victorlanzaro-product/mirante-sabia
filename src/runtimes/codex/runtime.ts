import { spawn, spawnSync } from 'node:child_process'
import type { ExecutionUsage, Id } from '../../shared/domain'
import type { RuntimeAdapter, RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RunSpec } from '../domain'
import { CommonCliRuntime, nonNegativeNumber, usageFromRecord, type CommonCliRuntimeOptions, type RunState } from '../cli-runtime'
import type { ParsedJsonlLine } from '../jsonl-parser'

export type { RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RuntimeUsage } from '../domain'
export type { RunSpec, RuntimeAdapter } from '../domain'

export type CodexRuntimeOptions = Omit<CommonCliRuntimeOptions, 'provider' | 'authArgs' | 'unavailableMessage' | 'command'> & { command?: string }
type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>

export class CodexCliAdapter extends CommonCliRuntime {
  constructor(options: CodexRuntimeOptions)
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(optionsOrCwd: CodexRuntimeOptions | string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void) {
    const options: CodexRuntimeOptions = typeof optionsOrCwd === 'string' ? { cwd: optionsOrCwd, onOutput, onExit } : optionsOrCwd
    super({ ...options, provider: 'codex-cli', command: options.command ?? 'codex', authArgs: ['login', 'status'], unavailableMessage: 'Codex CLI sem login ativo.' })
  }

  protected argsFor(spec: RunSpec): string[] {
    const model = spec.model?.trim()
    const modelArgs = model ? ['--model', model] : []
    const session = spec.resumeSessionId?.trim()
    return session
      ? ['exec', 'resume', session, ...modelArgs, '--json', '--skip-git-repo-check', '--', spec.prompt]
      : ['exec', ...modelArgs, '--json', '--skip-git-repo-check', '--sandbox', spec.mode, '--', spec.prompt]
  }

  protected translateLine(state: RunState, line: ParsedJsonlLine): void {
    if (!line.value || typeof line.value !== 'object') return
    const record = line.value as Record<string, unknown>
    if (record.type === 'thread.started' && typeof record.thread_id === 'string') state.providerThreadId = record.thread_id
    if (record.type === 'error' || record.type === 'turn.failed') {
      const error = record.message ?? record.error
      if (typeof error === 'string') state.providerError = error
    }
    if (record.type === 'item.completed') {
      const item = record.item
      if (item && typeof item === 'object' && (item as Record<string, unknown>).type === 'agent_message') {
        const text = (item as Record<string, unknown>).text
        if (typeof text === 'string') state.finalMessage = text
      }
    }
    const usage = usageFromRecord(record.usage) ?? (record.type === 'usage' || record.type === 'turn.completed' ? usageFromRecord(record) : undefined)
    if (usage) state.usage = { ...state.usage, ...usage }
  }
}
