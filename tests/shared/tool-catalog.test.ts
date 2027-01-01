import { describe, expect, it } from 'vitest'
import { CLAUDE_COMMAND } from '../../src/runtimes/claude/runtime'
import { CODEX_COMMAND } from '../../src/runtimes/codex/runtime'
import { createDefaultRuntimeRegistry } from '../../src/runtimes/codex/factory'
import { apiKeyCountsAsReadyTool, hasReadyImplementableTool, preferredImplementableProvider, preferredReadyTool, signInHint, TOOL_CATALOG, toolDescriptor } from '../../src/shared/tool-detection'
import { TOOL_SPECS } from '../../src/main/tool-detection'

describe('catálogo de ferramentas conectáveis', () => {
  it('lista Claude Code antes do Codex, que é a ordem de preferência do Mirante', () => {
    expect(TOOL_CATALOG.map((tool) => tool.provider)).toEqual(['claude-code', 'codex-cli', 'cursor-agent'])
  })

  it('toda ferramenta do catálogo tem adapter registrado e o mesmo executável do runtime', () => {
    const registry = createDefaultRuntimeRegistry()
    for (const tool of TOOL_CATALOG) expect(registry.has(tool.provider)).toBe(true)
    expect(toolDescriptor('claude-code').command).toBe(CLAUDE_COMMAND)
    expect(toolDescriptor('codex-cli').command).toBe(CODEX_COMMAND)
    expect(toolDescriptor('cursor-agent').command).toBe('agent')
  })

  it('toda ferramenta do catálogo é detectada, com o comando de login dela', () => {
    expect(TOOL_SPECS.map((spec) => spec.provider).sort()).toEqual(TOOL_CATALOG.map((tool) => tool.provider).sort())
    for (const spec of TOOL_SPECS) expect(spec.signInHint).toContain(toolDescriptor(spec.provider).loginCommand)
  })

  it('mantém as frases de login que a tela já mostrava', () => {
    expect(signInHint('codex-cli')).toBe('Entre pelo Codex no terminal (codex login) e verifique de novo.')
    expect(signInHint('claude-code')).toBe('Entre pelo Claude Code no terminal (claude auth login) e verifique de novo.')
    expect(signInHint('cursor-agent')).toBe('Entre pelo Cursor no terminal (agent login) e verifique de novo.')
  })

  it('escolhe a primeira ferramenta pronta na ordem do catálogo', () => {
    expect(preferredReadyTool([])).toBeUndefined()
    expect(preferredReadyTool([{ provider: 'codex-cli', state: 'ready' }, { provider: 'claude-code', state: 'signed_out' }])).toBe('codex-cli')
    expect(preferredReadyTool([{ provider: 'codex-cli', state: 'ready' }, { provider: 'claude-code', state: 'ready' }])).toBe('claude-code')
    expect(preferredReadyTool([{ provider: 'codex-cli', state: 'missing' }, { provider: 'claude-code', state: 'error' }])).toBeUndefined()
  })

  it('chave de API salva conta como ferramenta pronta para quem não tem CLI', () => {
    const missing = [{ provider: 'claude-code' as const, state: 'missing' as const }, { provider: 'codex-cli' as const, state: 'missing' as const }]
    expect(hasReadyImplementableTool(missing, false)).toBe(false)
    expect(hasReadyImplementableTool(missing, true)).toBe(true)
    expect(hasReadyImplementableTool([], true)).toBe(true)
    expect(hasReadyImplementableTool([{ provider: 'cursor-agent', state: 'ready' }], false)).toBe(false)
    expect(preferredImplementableProvider(missing, true)).toBe('openai-compatible')
    expect(preferredImplementableProvider([{ provider: 'claude-code', state: 'ready' }], true)).toBe('claude-code')
    expect(apiKeyCountsAsReadyTool({ configured: true, tested: false })).toBe(false)
    expect(apiKeyCountsAsReadyTool({ configured: true, tested: true })).toBe(true)
    expect(hasReadyImplementableTool(missing, apiKeyCountsAsReadyTool({ configured: true, tested: false }))).toBe(false)
  })

  it('o Mirante só pode usar ferramentas com modo somente leitura', () => {
    for (const tool of TOOL_CATALOG) expect(tool.capabilities.readOnlyMode).toBe(true)
  })
})
