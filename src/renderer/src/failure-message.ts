/**
 * Traduz mensagens técnicas em inglês que podem chegar ao operador (de serviços do Main
 * ou de eventos antigos no log) para português claro, preservando o restante do texto.
 */
const REPLACEMENTS: Array<[RegExp, string]> = [
  [/Reviewer has no approval route to the human operator\.?/gi, 'O Reviewer não tem rota de aprovação conectada a você.'],
  [/Task is not awaiting review\.?/gi, 'A tarefa não está aguardando revisão.'],
  [/Task is not awaiting human approval\.?/gi, 'A tarefa não está aguardando sua aprovação.'],
  [/Review execution has not succeeded\.?/gi, 'A execução de revisão não foi concluída com sucesso.'],
  [/Implementation execution has not succeeded\.?/gi, 'A execução de implementação não foi concluída com sucesso.'],
  [/Review does not target this implementation\.?/gi, 'A revisão não corresponde a esta implementação.'],
  [/Approval is not pending\.?/gi, 'Esta aprovação não está mais pendente.'],
  [/Task cannot start from status [a-z_]+\.?/gi, 'A tarefa não pode iniciar no status atual.'],
  [/Squad cannot be consulted from status [a-z_]+\.?/gi, 'O squad não pode ser consultado no status atual da tarefa.'],
  [/Task does not exist\.?/gi, 'A tarefa não foi encontrada.'],
  [/Project does not exist\.?/gi, 'O projeto não foi encontrado.'],
  [/Developer agent does not exist\.?/gi, 'O agente Dev responsável não foi encontrado.'],
  [/Recipient agent does not exist\.?/gi, 'O agente destinatário não foi encontrado.'],
  [/Workspace path must be absolute\.?/gi, 'O caminho do workspace precisa ser absoluto.'],
  [/Project folder must be an existing directory\.?/gi, 'A pasta do projeto precisa existir no computador.']
]

export function formatFailureReason(raw?: string): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  let result = trimmed.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
  for (const [pattern, translation] of REPLACEMENTS) result = result.replace(pattern, translation)
  return result
}
