import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectUsageLimit } from '../../src/runtimes/usage-limit'

// Synthetic shape based on stablyai/orca's MIT source at 61fb7ff; its rate_limit_event resetsAt is Unix seconds.
const claudeRejected = JSON.parse(readFileSync(new URL('../fixtures/usage-limit/claude-rejected.json', import.meta.url), 'utf8')) as Record<string, unknown>
// These plan-listed prose examples are explicitly unproven against a CLI here, so they must not trigger a pause.
const unproven = JSON.parse(readFileSync(new URL('../fixtures/usage-limit/unproven-cli-messages.json', import.meta.url), 'utf8')) as Record<string, string[]>
const now = new Date('2029-12-31T23:00:00.000Z')
const rateInfo = (value: Record<string, unknown>) => ({ ...claudeRejected.rate_limit_info as Record<string, unknown>, ...value })

describe('detectUsageLimit', () => {
  it('detecta limite Claude estruturado e converte o reset Unix em segundos para ISO', () => {
    expect(detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({}), exitCode: 1, now })).toEqual({
      provider: 'claude-code', resetsAt: '2030-01-01T00:00:00.000Z', message: 'O Claude Code atingiu um limite de uso.'
    })
  })

  it('não pausa por aviso permitido, sobreuso permitido ou execução bem sucedida', () => {
    for (const info of [rateInfo({ status: 'allowed' }), rateInfo({ status: 'allowed_warning' }), rateInfo({ overageStatus: 'allowed' }), rateInfo({ isUsingOverage: true })]) {
      expect(detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: info, exitCode: 1, now })).toBeUndefined()
    }
    expect(detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({}), exitCode: 0, now })).toBeUndefined()
  })

  it('reconhece sinal recusado sem hora, mas ignora reset passado ou inválido', () => {
    expect(detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({ resetsAt: undefined }), exitCode: 1, now })).toMatchObject({ provider: 'claude-code' })
    expect(detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({ resetsAt: 1893452399 }), exitCode: 1, now })).not.toHaveProperty('resetsAt')
    expect(detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({ resetsAt: '1893456000' }), exitCode: 1, now })).not.toHaveProperty('resetsAt')
  })

  it('mantém frases de CLI sem prova fora do detector, para Claude e Codex', () => {
    for (const message of unproven['claude-code']) expect(detectUsageLimit({ provider: 'claude-code', providerError: message, exitCode: 1, now })).toBeUndefined()
    for (const message of unproven['codex-cli']) expect(detectUsageLimit({ provider: 'codex-cli', providerError: message, stderrTail: message, exitCode: 1, now })).toBeUndefined()
  })

  it('429 e overloaded continuam sendo falhas normais', () => {
    for (const message of ['429', 'overloaded', 'rate_limit']) {
      expect(detectUsageLimit({ provider: 'claude-code', providerError: message, exitCode: 1, now })).toBeUndefined()
    }
  })

  it('não analisa texto de resposta nem saída de ferramenta', () => {
    expect(detectUsageLimit({ provider: 'codex-cli', providerError: 'erro comum', stderrTail: '', exitCode: 1, now })).toBeUndefined()
  })

  it('o reset estruturado representa o mesmo instante em qualquer fuso', () => {
    const utc = detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({}), exitCode: 1, now, timeZone: 'UTC' })
    const brasil = detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({}), exitCode: 1, now, timeZone: 'America/Sao_Paulo' })
    expect(utc?.resetsAt).toBe(brasil?.resetsAt)
  })

  it('a mensagem é curta, genérica e não devolve chaves ou segredos do erro', () => {
    const result = detectUsageLimit({ provider: 'claude-code', claudeRateLimitInfo: rateInfo({}), providerError: 'API_KEY=sk-abcdefghijklmnop', exitCode: 1, now })
    expect(result?.message.length).toBeLessThanOrEqual(200)
    expect(result?.message).not.toContain('sk-abcdefghijklmnop')
  })
})
