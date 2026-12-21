import { describe, expect, it } from 'vitest'
import { CURSOR_WRITE_BLOCK_MESSAGE, providerCanImplement } from '../../src/shared/provider-capabilities'

describe('provider capabilities', () => {
  it('keeps Cursor read-only and preserves implementation with Claude and Codex', () => {
    expect(providerCanImplement('cursor-agent')).toBe(false)
    expect(providerCanImplement('claude-code')).toBe(true)
    expect(providerCanImplement('codex-cli')).toBe(true)
    expect(CURSOR_WRITE_BLOCK_MESSAGE).toBe('Por enquanto, o Cursor só conversa e lê. Para editar, use Claude ou Codex.')
  })
})
