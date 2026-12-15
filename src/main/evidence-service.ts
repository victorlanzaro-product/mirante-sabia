import { randomUUID } from 'node:crypto'
import type { Evidence } from '../shared/domain'
import type { RuntimeOutput } from '../runtimes/domain'
import { bounded, record, redact, text } from './redaction'

/** Comandos que contam como verificacao, e nao como log qualquer. */
const TEST_COMMAND = /(^|\s)(test|vitest|jest|pytest|cargo test|go test|npm test|pnpm test|yarn test)(\s|$)/i

export interface EvidenceContext {
  projectId: string
  taskId: string
}

/**
 * Extrai evidencia verificavel de um comando executado pelo agente.
 *
 * O contrato do produto e que nenhuma entrega vale porque o agente disse que
 * funciona: o comando e sua saida ficam registrados para o operador conferir.
 * Comando e saida passam por redacao antes de virar evento, e a saida e limitada
 * para nao inflar o event log.
 *
 * Retorna `undefined` quando o output nao descreve um comando concluido.
 */
export function commandEvidenceFrom(output: RuntimeOutput, context: EvidenceContext): Evidence | undefined {
  const run = commandRunFrom(output)
  if (!run) return undefined

  const command = bounded(redact(run.command), COMMAND_LIMIT)
  return {
    id: `evidence:${output.runId}:command:${output.sequence ?? randomUUID()}`,
    projectId: context.projectId,
    taskId: context.taskId,
    executionId: output.runId,
    kind: TEST_COMMAND.test(command) ? 'test' : 'log',
    label: 'Comando executado',
    command,
    content: redact(bounded(run.output, 32_000)),
    status: run.status,
    ...(run.exitCode !== undefined ? { exitCode: run.exitCode } : {}),
    createdAt: new Date().toISOString()
  }
}

export const COMMAND_LIMIT = 2_000

interface CommandRun { command: string; output: string; status: 'ok' | 'error'; exitCode?: number }

/**
 * Formato unico para os dois providers. Codex traz o comando em `item.completed`;
 * o adapter Claude anota `mirante_command` ao casar tool_use com tool_result.
 */
function commandRunFrom(output: RuntimeOutput): CommandRun | undefined {
  const parsed = record(output.parsed)
  const item = record(parsed.item)
  if (parsed.type === 'item.completed' && item.type === 'command_execution') {
    const exitCode = typeof item.exit_code === 'number' && Number.isInteger(item.exit_code) ? item.exit_code : undefined
    const failed = (exitCode !== undefined && exitCode !== 0) || item.status === 'failed'
    return { command: text(item.command, 'comando não informado'), output: text(item.aggregated_output, output.text), status: failed ? 'error' : 'ok', ...(exitCode !== undefined ? { exitCode } : {}) }
  }
  const claude = record(parsed.mirante_command)
  if (typeof claude.command === 'string' && claude.command) {
    return { command: claude.command, output: text(claude.output), status: claude.isError === true ? 'error' : 'ok' }
  }
  return undefined
}
