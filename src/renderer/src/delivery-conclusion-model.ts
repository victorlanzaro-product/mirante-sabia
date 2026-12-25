import { isToolProvider } from '../../shared/mirante-chat'
import { modelLabel } from './onboarding-model'
import { shortSha, type TaskReview } from './task-review-model'

export interface DeliveryConclusion { title: string; facts: Array<{ label: string; value: string }>; /** Explicação completa do agente, quando ela passa do primeiro parágrafo. */ full?: string }

/** O primeiro parágrafo conta o resultado; o texto inteiro só existe quando passa dele. */
export function summaryParts(summary?: string): { lead?: string; full?: string } {
  const text = summary?.trim()
  if (!text) return {}
  const lead = text.split(/\n\s*\n|\n(?=#|\s*[-*] |\*\*)/)[0].trim()
  return lead === text ? { lead } : { lead, full: text }
}

/** Resumo de uma entrega que terminou: integrada, ou aprovada em projeto sem Git. Senão, nada. */
export function deliveryConclusion(review: TaskReview): DeliveryConclusion | undefined {
  const execution = review.execution
  if (!execution || review.taskStatus !== 'completed') return undefined
  if (!execution.integratedAt && execution.isolation !== 'shared') return undefined
  const files = review.state.kind === 'diff' ? review.state.lines.filter((line) => line.text.startsWith('diff --git ')).length : 0
  const tests = review.verifications.filter((item) => item.source === 'app')
  const facts: DeliveryConclusion['facts'] = []
  const summary = execution.result?.summary?.trim()
  const { lead, full } = summaryParts(summary)
  if (lead) facts.push({ label: 'O que mudou', value: lead })
  if (files) facts.push({ label: 'Arquivos', value: `${files} ${files === 1 ? 'arquivo alterado' : 'arquivos alterados'}` })
  if (tests.length) facts.push({ label: 'Teste', value: tests.every((item) => item.status === 'ok') ? 'Passou' : tests.some((item) => item.status === 'error') ? 'Falhou' : 'Rodou, sem resultado registrado' })
  else if (review.verificationNotRun || review.noTest) facts.push({ label: 'Teste', value: 'O app não rodou teste nesta entrega' })
  if (review.reviewerVerdict) facts.push({ label: 'Revisor', value: review.reviewerVerdict.approved ? 'Aprovou' : 'Pediu ajustes' })
  if (execution.integratedBranch) facts.push({ label: 'Branch', value: execution.integratedBranch })
  if (execution.integratedHeadSha) facts.push({ label: 'Commit', value: shortSha(execution.integratedHeadSha) })
  facts.push({ label: 'Quem fez', value: `${review.agentName ?? 'Agente'}${isToolProvider(execution.provider) ? ` · ${modelLabel(execution.provider, execution.model)}` : ''}` })
  if (review.costLabel) facts.push({ label: 'Custo', value: review.costLabel })
  return {
    title: execution.integratedAt ? `Entrega integrada${execution.integratedBranch ? ` em ${execution.integratedBranch}` : ''}` : 'Entrega concluída',
    facts,
    ...(full ? { full } : {})
  }
}
