import type { ProviderId } from './domain'

export const CURSOR_WRITE_BLOCK_MESSAGE = 'Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.'

export function providerCanImplement(provider: ProviderId | string): boolean {
  return provider !== 'cursor-agent'
}
