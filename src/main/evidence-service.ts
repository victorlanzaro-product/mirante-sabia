import { randomUUID } from 'node:crypto'
import type { Evidence } from '../shared/domain'
import type { RuntimeOutput } from '../runtimes/domain'
import { record, redactBounded, text } from './redaction'

/** Comandos que contam como verificacao, e nao como log qualquer. */
const TEST_COMMAND = /(^|\s)(test|vitest|jest|pytest|cargo test|go test|npm test|pnpm test|yarn test|npm run (test|typecheck|lint)|tsc|git diff --check)(\s|$)/i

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
 * Retorna lista vazia quando o output nao descreve um comando concluido.
 */
export function commandEvidencesFrom(output: RuntimeOutput, context: EvidenceContext): Evidence[] {
  const sequence = output.sequence ?? randomUUID()
  return commandRunsFrom(output).map((run, index) => evidenceOf(run, `evidence:${output.runId}:command:${sequence}${index ? `:${index}` : ''}`, output.runId, context))
}

function evidenceOf(run: CommandRun, id: string, executionId: string, context: EvidenceContext): Evidence {
  const command = redactBounded(run.command, COMMAND_LIMIT)
  return {
    id,
    projectId: context.projectId,
    taskId: context.taskId,
    executionId,
    kind: TEST_COMMAND.test(command) ? 'test' : 'log',
    label: 'Comando executado',
    command,
    content: redactBounded(run.output, 32_000),
    status: run.status,
    ...(run.exitCode !== undefined ? { exitCode: run.exitCode } : {}),
    createdAt: new Date().toISOString()
  }
}

export const COMMAND_LIMIT = 2_000

interface CommandRun { command: string; output: string; status: 'ok' | 'error'; exitCode?: number }

/**
 * Formato unico para os dois providers. Codex traz o comando em `item.completed`;
 * o adapter Claude anota `mirante_commands` ao casar tool_use com tool_result.
 */
function commandRunsFrom(output: RuntimeOutput): CommandRun[] {
  const parsed = record(output.parsed)
  const item = record(parsed.item)
  if (parsed.type === 'item.completed' && item.type === 'command_execution') {
    const exitCode = typeof item.exit_code === 'number' && Number.isInteger(item.exit_code) ? item.exit_code : undefined
    const failed = (exitCode !== undefined && exitCode !== 0) || item.status === 'failed'
    return [{ command: text(item.command, 'comando não informado'), output: text(item.aggregated_output, output.text), status: failed ? 'error' : 'ok', ...(exitCode !== undefined ? { exitCode } : {}) }]
  }
  if (!Array.isArray(parsed.mirante_commands)) return []
  return parsed.mirante_commands.map(record).flatMap((claude): CommandRun[] => typeof claude.command === 'string' && claude.command
    ? [{ command: claude.command, output: text(claude.output), status: claude.isError === true ? 'error' : 'ok' }]
    : [])
}
