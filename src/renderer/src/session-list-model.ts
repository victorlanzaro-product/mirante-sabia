import type { AgentSessionItem, DomainEvent, SessionActivity, SessionAgent, WaitingKind } from '../../shared/domain'
import type { KnownWorktree } from './terminal-controller'

export interface SessionRow { id: string; title: string; detail: string; action: 'Abrir' | 'Retomar'; disabled?: string }

function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

function openedAtLabel(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Data desconhecida' : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

function sessionStateLabel(item: AgentSessionItem): string {
  if (item.state === 'closed' || item.activity === 'closed') return 'Encerrada'
  if (item.activity === 'working') return 'Trabalhando'
  if (item.activity === 'waiting') return 'Esperando você'
  if (item.activity === 'turn_done') return 'Terminou a vez'
  return 'Sessão aberta'
}

function stateAge(value: string, now: number): string {
  const at = Date.parse(value)
  if (Number.isNaN(at)) return 'horário desconhecido'
  const minutes = Math.max(0, Math.floor((now - at) / 60_000))
  if (minutes < 1) return 'há menos de 1 min'
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  return `há ${days} dia${days === 1 ? '' : 's'}`
}

export function sessionRows(items: AgentSessionItem[], now = Date.now()): SessionRow[] {
  return items.map((item) => ({
    id: item.sessionId,
    title: `${sessionStateLabel(item)} · ${item.agent === 'claude-code' ? 'Claude Code' : item.agent === 'cursor-agent' ? 'Cursor CLI' : 'Codex'} · ${folderName(item.folder)}`,
    detail: item.activitySince ? stateAge(item.activitySince, now) : item.agent === 'codex-cli' ? 'Escolha a conversa na lista do Codex' : openedAtLabel(item.openedAt),
    action: item.state === 'running' ? 'Abrir' : 'Retomar',
    ...(!item.canResume && item.state === 'closed' && item.blockReason ? { disabled: item.blockReason } : {})
  }))
}

/** Atualiza a lista aberta sem consultar o Main de novo a cada sinal do terminal. */
export function applySessionActivity(items: AgentSessionItem[], event: DomainEvent): AgentSessionItem[] {
  if (event.type !== 'terminal.activity.changed' && event.type !== 'terminal.closed') return items
  const payload = event.payload as { sessionId?: unknown; state?: unknown; kind?: unknown; at?: unknown; closedAt?: unknown }
  if (typeof payload.sessionId !== 'string') return items
  const activity: SessionActivity | undefined = event.type === 'terminal.closed' ? 'closed' :
    payload.state === 'working' || payload.state === 'waiting' || payload.state === 'turn_done' || payload.state === 'closed' ? payload.state : undefined
  if (!activity) return items
  const since = event.type === 'terminal.closed'
    ? typeof payload.closedAt === 'string' ? payload.closedAt : event.occurredAt
    : typeof payload.at === 'string' ? payload.at : event.occurredAt
  return items.map((item) => {
    if (item.sessionId !== payload.sessionId || (item.activitySince && Date.parse(since) < Date.parse(item.activitySince))) return item
    const waitingKind: WaitingKind | undefined = activity === 'waiting' && (payload.kind === 'permission' || payload.kind === 'question' || payload.kind === 'auth') ? payload.kind : undefined
    return { ...item, ...(activity === 'closed' ? { state: 'closed' as const } : {}), activity, ...(waitingKind ? { waitingKind } : { waitingKind: undefined }), activitySince: since }
  })
}

export function defaultSessionWorktreeId(worktrees: KnownWorktree[], projectPath?: string, fallbackId?: string): string {
  return worktrees.find((item) => item.path === projectPath)?.id
    ?? worktrees.find((item) => item.id === fallbackId)?.id
    ?? worktrees[0]?.id
    ?? ''
}

export function lastSessionAgent(storage?: Pick<Storage, 'getItem'>): SessionAgent {
  try {
    const store = storage ?? (typeof sessionStorage === 'undefined' ? undefined : sessionStorage)
    const value = store?.getItem('mirante:terminal:last-agent')
    return value === 'codex-cli' || value === 'cursor-agent' || value === 'claude-code' ? value : 'claude-code'
  } catch { return 'claude-code' }
}

export function rememberSessionAgent(agent: SessionAgent, storage?: Pick<Storage, 'setItem'>): void {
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
