import type { Task } from '../../shared/domain'

export function buildTaskPrompt(task: Task): string {
  const criteria = task.acceptanceCriteria.map((item) => `- ${item}`).join('\n')
  return [
    `Tarefa: ${task.title}`,
    `Objetivo: ${task.objective}`,
    task.scope ? `Escopo: ${task.scope}` : undefined,
    `Critérios de aceite:\n${criteria}`,
    'Implemente a tarefa neste workspace, valide o resultado e descreva claramente o que foi entregue, os arquivos alterados e os testes executados.'
  ].filter(Boolean).join('\n\n')
}

export async function runWithCodex(task: Task) {
  if (!window.maestri) throw new Error('A execução com Codex requer o app Electron.')
  return window.maestri.codex.start(task.id, buildTaskPrompt(task))
}
