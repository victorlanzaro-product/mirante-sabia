import { describe, expect, it, vi } from 'vitest'

// Simula falha de ABI/rebuild do módulo nativo: o carregamento sob demanda deve virar erro de terminal, não derrubar o app.
vi.mock('node:module', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:module')>()
  return { ...original, createRequire: () => (() => { throw new Error('NODE_MODULE_VERSION mismatch (fictício)') }) as never }
})

describe('ptyShellFactory · carregamento sob demanda do node-pty', () => {
  it('importar o módulo não carrega o node-pty; a falha aparece só ao abrir o shell, como erro de terminal', async () => {
    const { ptyShellFactory } = await import('../../src/main/terminal/pty-shell')
    const { TerminalRequestError } = await import('../../src/main/terminal/terminal-sessions')
    let error: unknown
    try { ptyShellFactory({ command: process.execPath, args: [], cwd: process.cwd(), env: {}, cols: 80, rows: 24 }) } catch (caught) { error = caught }
    expect(error).toBeInstanceOf(TerminalRequestError)
    expect((error as Error).message).toMatch(/node-pty.*indisponível.*NODE_MODULE_VERSION/)
  })
})
