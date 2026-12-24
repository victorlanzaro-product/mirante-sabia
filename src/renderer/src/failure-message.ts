/**
 * Traduz mensagens técnicas em inglês que podem chegar ao operador (de serviços do Main
 * ou de eventos antigos no log) para português claro, preservando o restante do texto.
 */
const REPLACEMENTS: Array<[RegExp, string]> = [
  [/Reviewer has no approval route to the human operator\.?/gi, 'O Revisor não tem rota de aprovação conectada a você.'],
  [/There's an issue with the selected model \(([^)]+)\)\. It may not exist or you may not have access to it\.(?: Run \S+ to pick a different model\.)?/gi, 'O modelo “$1” não existe ou a sua conta não tem acesso a ele.'],
  [/Task is not awaiting review\.?/gi, 'A tarefa não está aguardando revisão.'],
  [/Task is not awaiting human approval\.?/gi, 'A tarefa não está aguardando sua aprovação.'],
  [/Review execution has not succeeded\.?/gi, 'A execução de revisão não foi concluída com sucesso.'],
  [/Implementation execution has not succeeded\.?/gi, 'A execução de implementação não foi concluída com sucesso.'],
  [/Review does not target this implementation\.?/gi, 'A revisão não corresponde a esta implementação.'],
  [/Approval is not pending\.?/gi, 'Esta aprovação não está mais pendente.'],
  [/Task cannot start from status [a-z_]+\.?/gi, 'A tarefa não pode iniciar no status atual.'],
  [/Squad cannot be consulted from status [a-z_]+\.?/gi, 'O time não pode ser consultado no status atual da tarefa.'],
  [/Task does not exist\.?/gi, 'A tarefa não foi encontrada.'],
  [/Project does not exist\.?/gi, 'O projeto não foi encontrado.'],
  [/Developer agent does not exist\.?/gi, 'O agente Dev responsável não foi encontrado.'],
  [/Recipient agent does not exist\.?/gi, 'O agente destinatário não foi encontrado.'],
  [/Workspace path must be absolute\.?/gi, 'O caminho da pasta precisa ser absoluto.'],
  [/Project folder must be an existing directory\.?/gi, 'A pasta do projeto precisa existir no computador.'],
  // Termos internos que ainda chegam nos erros do Main: a tela fala em pasta e ferramenta.
  [/Escolha um workspace antes de/g, 'Escolha uma pasta antes de'],
  [/O workspace selecionado não é/g, 'A pasta escolhida não é'],
  [/O workspace (?:de destino|principal) possui/g, 'A pasta do projeto possui'],
  [/Este workspace não é Git\./g, 'Esta pasta não é Git.'],
  [/usar worktrees paralelos/g, 'usar pastas de trabalho em paralelo'],
  [/(^|[^\p{L}])o worktree de origem foi preservado/gu, '$1a pasta de trabalho de origem foi preservada'],
  [/O worktree de origem mudou/g, 'A pasta de trabalho de origem mudou'],
  [/O SHA de origem do worktree mudou/g, 'O SHA de origem da pasta de trabalho mudou'],
  [/em worktree Git/g, 'em pasta de trabalho Git'],
  [/Circuit breaker (?:aberto|open)/gi, 'Pausado após falhas seguidas'],
  [/(^|[^\p{L}])Reviewer(?![\p{L}])/gu, '$1Revisor'],
  [/(^|[^\p{L}])Dispatch em lote(?![\p{L}])/gu, '$1Começar várias tarefas'],
  [/O provider encerrou/gu, 'A ferramenta encerrou'],
  [/(^|[^\p{L}])squad(?![\p{L}])/gu, '$1time'],
  [/ is required\.?$/g, ' precisa ser preenchido.'],
  [/Provider não registrado/g, 'Ferramenta não registrada'],
  [/Provider desconhecido/g, 'Ferramenta desconhecida'],
  [/Provider (\S+ )?indisponível/g, 'Ferramenta $1indisponível']
]

export function formatFailureReason(raw?: string): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  let result = trimmed.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
  for (const [pattern, translation] of REPLACEMENTS) result = result.replace(pattern, translation)
  return result
}
