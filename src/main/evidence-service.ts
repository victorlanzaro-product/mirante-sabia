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
  const parsed = record(output.parsed)
  const item = record(parsed.item)
  if (parsed.type !== 'item.completed' || item.type !== 'command_execution') return undefined

  const command = redact(text(item.command, 'comando não informado'))
  return {
    id: `evidence:${output.runId}:command:${output.sequence ?? randomUUID()}`,
    projectId: context.projectId,
    taskId: context.taskId,
    executionId: output.runId,
    kind: TEST_COMMAND.test(command) ? 'test' : 'log',
    label: 'Comando executado',
    command,
    content: redact(bounded(text(item.aggregated_output, output.text), 32_000)),
    createdAt: new Date().toISOString()
  }
}
