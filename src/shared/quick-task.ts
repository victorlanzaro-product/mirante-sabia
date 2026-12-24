/** Limite do texto do Modo Rápido: acima disso o pedido deixa de ser "pequeno" e precisa de plano. */
export const QUICK_TASK_MAX_LENGTH = 8_000
const QUICK_TITLE_MAX_LENGTH = 80

/** Transforma o texto da pessoa em tarefa por regra fixa: nenhuma IA entra aqui. */
export function quickTaskFromText(body: string, hasTest: boolean): { title: string; objective: string; acceptanceCriteria: string[] } {
  const objective = typeof body === 'string' ? body.trim() : ''
  if (!objective) throw new Error('Escreva o que você precisa.')
  if (objective.length > QUICK_TASK_MAX_LENGTH) throw new Error('O pedido é longo demais para o Modo Rápido.')
  const firstLine = objective.split(/\r?\n/).find((line) => line.trim()) ?? objective
  const collapsed = firstLine.trim().replace(/\s+/g, ' ')
  const cut = collapsed.slice(0, QUICK_TITLE_MAX_LENGTH - 1)
  // Corta entre palavras; só uma palavra enorme é partida ao meio.
  const lastSpace = cut.lastIndexOf(' ')
  const title = collapsed.length > QUICK_TITLE_MAX_LENGTH ? `${lastSpace > QUICK_TITLE_MAX_LENGTH / 2 ? cut.slice(0, lastSpace) : cut}…` : collapsed
  return { title, objective, acceptanceCriteria: hasTest ? ['O pedido foi atendido.', 'O teste do projeto passa.'] : ['O pedido foi atendido.'] }
}
