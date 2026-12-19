import type { AgentSessionItem } from '../../shared/domain'
import type { KnownWorktree } from './terminal-controller'

export interface SessionRow { id: string; title: string; detail: string; action: 'Abrir' | 'Retomar'; disabled?: string }

function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

function openedAtLabel(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Data desconhecida' : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export function sessionRows(items: AgentSessionItem[]): SessionRow[] {
  return items.map((item) => ({
    id: item.sessionId,
    title: `${item.agent === 'claude-code' ? 'Claude Code' : 'Codex'} · ${folderName(item.folder)}`,
    detail: item.agent === 'codex-cli' ? 'Escolha a conversa na lista do Codex' : openedAtLabel(item.openedAt),
    action: item.state === 'running' ? 'Abrir' : 'Retomar',
    ...(!item.canResume && item.state === 'closed' && item.blockReason ? { disabled: item.blockReason } : {})
  }))
}

export function defaultSessionWorktreeId(worktrees: KnownWorktree[], projectPath?: string, fallbackId?: string): string {
  return worktrees.find((item) => item.path === projectPath)?.id
    ?? worktrees.find((item) => item.id === fallbackId)?.id
    ?? worktrees[0]?.id
    ?? ''
}

export function lastSessionAgent(storage?: Pick<Storage, 'getItem'>): 'claude-code' | 'codex-cli' {
  try {
    const store = storage ?? (typeof sessionStorage === 'undefined' ? undefined : sessionStorage)
    const value = store?.getItem('mirante:terminal:last-agent')
    return value === 'codex-cli' ? 'codex-cli' : 'claude-code'
  } catch { return 'claude-code' }
}

export function rememberSessionAgent(agent: 'claude-code' | 'codex-cli', storage?: Pick<Storage, 'setItem'>): void {
  try { (storage ?? (typeof sessionStorage === 'undefined' ? undefined : sessionStorage))?.setItem('mirante:terminal:last-agent', agent) } catch { /* armazenamento da aba indisponível */ }
}

export function sessionTabIndex(key: string, index: number, count: number): number | undefined {
  if (count < 1) return undefined
  if (key === 'ArrowRight') return (index + 1) % count
  if (key === 'ArrowLeft') return (index + count - 1) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}
