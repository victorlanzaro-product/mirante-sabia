import { redactBounded } from './redaction'

export interface ReviewDecision {
  approved: boolean
  notes: string
}

/**
 * Le a decisao estruturada que o revisor devolve no fim da execucao.
 *
 * REGRA DE SEGURANCA: ausencia de decisao e reprovacao. Output malformado,
 * JSON quebrado, `approved` nao booleano ou notas vazias reprovam a entrega —
 * nunca aprovam. Uma entrega so avanca quando o revisor disse `true` de forma
 * inequivoca, porque o custo de aprovar por engano e integrar codigo nao revisado.
 */
export function parseReviewDecision(message: string, fallback: string): ReviewDecision {
  try {
    const match = message.match(/\{[\s\S]*\}/)
    const parsed = match ? JSON.parse(match[0]) as Record<string, unknown> : undefined
    if (parsed && typeof parsed.approved === 'boolean' && typeof parsed.notes === 'string' && parsed.notes.trim()) {
      return { approved: parsed.approved, notes: redactBounded(parsed.notes.trim()) }
    }
  } catch { /* saida malformada do revisor e reprovacao, nunca aprovacao */ }
  return { approved: false, notes: `Revisão sem decisão estruturada: ${fallback}` }
}
