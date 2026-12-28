import { describe, expect, it } from 'vitest'
import { formatCostUsd, formatExecutionProfile, formatExecutionUsage, formatTokenCount } from '../../src/renderer/src/usage-format'

// Fixtures fictícias: números e perfis inventados só para os testes.
describe('formatExecutionProfile', () => {
  it('reconhece os perfis conhecidos', () => {
    expect(formatExecutionProfile('codex-personal')).toBe('perfil pessoal Codex')
    expect(formatExecutionProfile('claude-personal')).toBe('perfil pessoal Claude')
    expect(formatExecutionProfile('cursor-personal')).toBe('perfil pessoal Cursor')
    expect(formatExecutionProfile('openai-api-key')).toBe('API Key (OpenAI compatível)')
  })

  it('distingue evento legado sem perfil de perfil desconhecido', () => {
    expect(formatExecutionProfile(undefined)).toBe('perfil não informado')
    expect(formatExecutionProfile('perfil-ficticio-corporativo')).toBe('perfil desconhecido')
    expect(formatExecutionProfile(undefined)).not.toBe(formatExecutionProfile('perfil-ficticio-corporativo'))
  })
})

describe('formatTokenCount e formatCostUsd', () => {
  it('mantém zero reportado e marca ausência como não informado', () => {
    expect(formatTokenCount(0)).toBe('0')
    expect(formatTokenCount(undefined)).toBe('não informado')
    expect(formatTokenCount(1200)).toBe('1.200')
  })

  it('mantém custo zero reportado e não estima custo ausente', () => {
    expect(formatCostUsd(0)).toBe('US$ 0.0000')
    expect(formatCostUsd(0.0125)).toBe('US$ 0.0125')
    expect(formatCostUsd(undefined)).toBe('custo não informado')
  })
})

describe('formatExecutionUsage', () => {
  const bytes = { outputBytes: 2048, outputLines: 4 }

  it('não mostra linha de tokens quando o provider não informou métrica alguma', () => {
    expect(formatExecutionUsage(undefined)).toBeUndefined()
    expect(formatExecutionUsage(bytes)).toBeUndefined()
  })

  it('mostra tokens sem custo', () => {
    expect(formatExecutionUsage({ ...bytes, inputTokens: 100, cachedInputTokens: 20, outputTokens: 50 })).toBe('in 100 · out 50 · cache 20 · custo não informado')
  })

  it('mostra custo sem tokens sem transformar tokens em zero', () => {
    expect(formatExecutionUsage({ ...bytes, estimatedCostUsd: 0.0125 })).toBe('in não informado · out não informado · cache não informado · US$ 0.0125')
  })

  it('separa zero reportado de métrica ausente em métricas parciais', () => {
    expect(formatExecutionUsage({ ...bytes, inputTokens: 0 })).toBe('in 0 · out não informado · cache não informado · custo não informado')
    expect(formatExecutionUsage({ ...bytes, outputTokens: 30 })).toBe('in não informado · out 30 · cache não informado · custo não informado')
    expect(formatExecutionUsage({ ...bytes, cachedInputTokens: 0 })).toBe('in não informado · out não informado · cache 0 · custo não informado')
    expect(formatExecutionUsage({ ...bytes, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, estimatedCostUsd: 0 })).toBe('in 0 · out 0 · cache 0 · US$ 0.0000')
  })
})
