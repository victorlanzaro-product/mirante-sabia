import { spawn, spawnSync } from 'node:child_process'
import type { ExecutionUsage, Id } from '../../shared/domain'
import type { RuntimeAdapter, RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RunSpec } from '../domain'
import { CommonCliRuntime, extractErrorMessage, nonNegativeNumber, shellTarget, usageFromRecord, type CommonCliRuntimeOptions, type RunState } from '../cli-runtime'
import type { ParsedJsonlLine } from '../jsonl-parser'

export type { RuntimeAvailability, RuntimeExit, RuntimeLifecycleEvent, RuntimeOutput, RuntimeRun, RuntimeStatus, RuntimeUsage } from '../domain'
export type { RunSpec, RuntimeAdapter } from '../domain'

export type CodexRuntimeOptions = Omit<CommonCliRuntimeOptions, 'provider' | 'authArgs' | 'unavailableMessage' | 'command'> & { command?: string }
type ProviderUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>

/** Fonte única do comando e das consultas de login; a detecção de ferramentas reaproveita estes valores. */
export const CODEX_COMMAND = 'codex'
export const CODEX_AUTH_ARGS: readonly string[] = ['login', 'status']
/** Flags que `argsFor` realmente passa a `codex exec`; sua ausência em `codex exec --help` indica CLI incompatível. */
export const CODEX_REQUIRED_FLAGS: readonly string[] = ['--json', '--skip-git-repo-check', '--sandbox', '--model']
export const CODEX_HELP_ARGS: readonly string[] = ['exec', '--help']

export class CodexCliAdapter extends CommonCliRuntime {
  constructor(options: CodexRuntimeOptions)
  constructor(cwd: string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void)
  constructor(optionsOrCwd: CodexRuntimeOptions | string, onOutput?: (output: RuntimeOutput) => void, onExit?: (exit: RuntimeExit) => void) {
    const options: CodexRuntimeOptions = typeof optionsOrCwd === 'string' ? { cwd: optionsOrCwd, onOutput, onExit } : optionsOrCwd
    super({ ...options, provider: 'codex-cli', command: options.command ?? CODEX_COMMAND, authArgs: [...CODEX_AUTH_ARGS], unavailableMessage: 'Codex CLI sem login ativo.' })
  }

  protected argsFor(spec: RunSpec): string[] {
    const model = spec.model?.trim()
    const modelArgs = model ? ['--model', model] : []
    const session = spec.resumeSessionId?.trim()
    // `exec resume` não aceita --sandbox: a conversa somente leitura fixa o sandbox pela configuração da execução.
    const resumeSandbox = spec.mode === 'read-only' ? ['-c', 'sandbox_mode="read-only"'] : []
    return session
      ? ['exec', 'resume', session, ...resumeSandbox, ...modelArgs, '--json', '--skip-git-repo-check', '--', spec.prompt]
      : ['exec', ...modelArgs, '--json', '--skip-git-repo-check', '--sandbox', spec.mode, '--', spec.prompt]
  }

  protected translateLine(state: RunState, line: ParsedJsonlLine): void {
    if (!line.value || typeof line.value !== 'object') return
    const record = line.value as Record<string, unknown>
    if (record.type === 'thread.started' && typeof record.thread_id === 'string') state.providerThreadId = record.thread_id
    if (record.type === 'error' || record.type === 'turn.failed') {
      const error = extractErrorMessage(record.message) ?? extractErrorMessage(record.error)
      // Só `turn.failed` é fatal: eventos `error` do Codex também sinalizam reconexões transitórias.
      if (record.type === 'turn.failed') state.providerError = error ?? 'Codex reportou turn.failed sem mensagem.'
      else if (error) state.softError = error
    }
    if (record.type === 'item.started' || record.type === 'item.completed') {
      const item = record.item && typeof record.item === 'object' ? record.item as Record<string, unknown> : {}
      const completed = record.type === 'item.completed'
      const itemType = String(item.type ?? '')
      const tool = itemType === 'command_execution' ? 'shell' : /file|edit|patch/i.test(itemType) ? 'edit' : /read/i.test(itemType) ? 'read' : /search/i.test(itemType) ? 'search' : 'other'
      if (itemType !== 'agent_message') {
        const command = itemType === 'command_execution' ? String(item.command ?? '').trim() : ''
        const rawTarget = itemType === 'command_execution' ? shellTarget(command) : String(item.path ?? item.query ?? item.file_path ?? '')
        this.emitActivity(state, { kind: completed ? 'tool_finished' : 'tool_started', tool, target: rawTarget || itemType, ...(command ? { command } : {}), ...(completed && typeof item.exit_code === 'number' ? { exitCode: item.exit_code } : {}), ...(completed ? { status: (typeof item.exit_code === 'number' && item.exit_code !== 0) || item.status === 'failed' ? 'error' as const : 'ok' as const } : {}) })
      }
      if (completed && itemType === 'agent_message') {
        const text = item.text
        if (typeof text === 'string') {
          state.finalMessage = text
          // O Codex entrega cada mensagem inteira; cada uma substitui a anterior na tela.
          this.emitText(state, text, true)
        }
      }
    }
    const usage = usageFromRecord(record.usage) ?? (record.type === 'usage' || record.type === 'turn.completed' ? usageFromRecord(record) : undefined)
    if (usage) state.usage = { ...state.usage, ...usage }
  }
}
