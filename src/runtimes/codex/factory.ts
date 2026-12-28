import type { RuntimeAdapter, RuntimeAdapterFactory, RuntimeAdapterOptions } from '../domain'
import { RuntimeRegistry } from '../registry'
import { CodexCliAdapter } from './runtime'
import { ClaudeCodeAdapter } from '../claude/runtime'
import { CursorAgentAdapter } from '../cursor/runtime'
import { OpenAiCompatibleAdapter } from '../openai/runtime'
import { getApiKeyConfig } from '../../main/secret-store'

/**
 * Fabrica do adapter Codex. Mora em modulo proprio de proposito: os testes de
 * orquestracao substituem `./runtime` inteiro, entao a fabrica precisa estar
 * fora daquele modulo para continuar recebendo o duble.
 */
export const codexAdapterFactory: RuntimeAdapterFactory = {
  provider: 'codex-cli',
  create: (options: RuntimeAdapterOptions): RuntimeAdapter => new CodexCliAdapter(options)
}

export const claudeAdapterFactory: RuntimeAdapterFactory = {
  provider: 'claude-code',
  create: (options: RuntimeAdapterOptions): RuntimeAdapter => new ClaudeCodeAdapter(options)
}

export const cursorAdapterFactory: RuntimeAdapterFactory = {
  provider: 'cursor-agent',
  create: (options: RuntimeAdapterOptions): RuntimeAdapter => new CursorAgentAdapter(options)
}

export const openaiAdapterFactory: RuntimeAdapterFactory = {
  provider: 'openai-compatible',
  create: (options: RuntimeAdapterOptions): RuntimeAdapter => new OpenAiCompatibleAdapter({ ...options, getConfig: getApiKeyConfig })
}

/**
 * Registry padrao do Main. Novos providers entram aqui — e apenas aqui — sem que
 * a orquestracao precise saber que eles existem.
 */
export function createDefaultRuntimeRegistry(): RuntimeRegistry {
  return new RuntimeRegistry()
    .register(codexAdapterFactory)
    .register(claudeAdapterFactory)
    .register(cursorAdapterFactory)
    .register(openaiAdapterFactory)
}
