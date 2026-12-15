import type { Execution } from '../../shared/domain'

const normalize = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')

/**
 * Converte o alvo absoluto de uma atividade (normalmente dentro do worktree) em caminho
 * relativo à pasta da execução. Dados antigos ou alvos fora da pasta continuam legíveis.
 */
export function relativeActivityTarget(target: string, workspacePath?: string, baseWorkspacePath?: string): string {
  if (!target) return target
  const normalizedTarget = target.replace(/\\/g, '/')
  for (const root of [workspacePath, baseWorkspacePath]) {
    if (!root) continue
    const prefix = normalize(root)
    if (!prefix) continue
    if (normalizedTarget === prefix) return '.'
    if (normalizedTarget.startsWith(`${prefix}/`)) return normalizedTarget.slice(prefix.length + 1)
  }
  return target
}

export function relativeTargetForExecution(target: string, execution?: Pick<Execution, 'workspacePath' | 'baseWorkspacePath'>): string {
  return execution ? relativeActivityTarget(target, execution.workspacePath, execution.baseWorkspacePath) : target
}
