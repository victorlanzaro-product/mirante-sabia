// Canais IPC do terminal, registrados pelo terminal-service no Main.
import { TerminalRequestError, type TerminalSessions } from './terminal-sessions'

export const TERMINAL_CHANNELS = {
  open: 'mirante:terminal:open', input: 'mirante:terminal:input', resize: 'mirante:terminal:resize',
  close: 'mirante:terminal:close', subscribe: 'mirante:terminal:subscribe', worktrees: 'mirante:terminal:worktrees', data: 'mirante:terminal:data', status: 'mirante:terminal:status'
} as const

export interface IpcLike { handle(channel: string, handler: (event: { sender: SenderLike }, ...args: unknown[]) => unknown): void }
interface SenderLike { id: number; send(channel: string, ...args: unknown[]): void; once?(event: 'destroyed', listener: () => void): void }

const isString = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length < 200

export function registerTerminalIpc(ipc: IpcLike, sessions: TerminalSessions) {
  // Uma assinatura por janela e sessão: assinar de novo (trocar de agente e voltar) troca a anterior e não duplica a saída.
  const subscriptions = new Map<string, () => void>()
  const guard = <T>(work: () => T): T | { error: string } => {
    try { return work() } catch (error) { if (error instanceof TerminalRequestError) return { error: error.message }; throw error }
  }
  ipc.handle(TERMINAL_CHANNELS.open, (_event, request) => guard(() => sessions.open(request)))
  ipc.handle(TERMINAL_CHANNELS.input, (_event, request) => guard(() => sessions.input(request)))
  ipc.handle(TERMINAL_CHANNELS.resize, (_event, sessionId, cols, rows) => guard(() => { if (!isString(sessionId)) throw new TerminalRequestError('sessão inválida'); sessions.resize(sessionId, cols as number, rows as number) }))
  ipc.handle(TERMINAL_CHANNELS.close, (_event, sessionId) => guard(() => { if (!isString(sessionId)) throw new TerminalRequestError('sessão inválida'); sessions.close(sessionId) }))
  ipc.handle(TERMINAL_CHANNELS.status, (_event, sessionId) => guard(() => { if (!isString(sessionId)) throw new TerminalRequestError('sessão inválida'); return sessions.status(sessionId) ?? null }))
  ipc.handle(TERMINAL_CHANNELS.subscribe, (event, sessionId) => guard(() => {
    if (!isString(sessionId)) throw new TerminalRequestError('sessão inválida')
    const key = `${event.sender.id}:${sessionId}`
    subscriptions.get(key)?.()
    const off = sessions.subscribe(sessionId, (data) => event.sender.send(TERMINAL_CHANNELS.data, sessionId, data))
    const release = () => { off(); if (subscriptions.get(key) === release) subscriptions.delete(key) }
    subscriptions.set(key, release)
    event.sender.once?.('destroyed', release)
    return true
  }))
}
