import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { claudeStatusSettings, signalFromClaudeHook } from '../../src/main/terminal/claude-status-hooks'

const fixture = readFileSync(new URL('../fixtures/terminal-status/claude-hooks.jsonl', import.meta.url), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
const sessionId = '4a2b73f2-cd31-47da-9c0c-f5e33029e196'

describe('hooks de estado simulados do Claude', () => {
  it('monta configuração por sessão sem colocar o segredo na URL ou no JSON', () => {
    const settings = JSON.parse(claudeStatusSettings('http://127.0.0.1:4321/s/' + sessionId))
    expect(settings.hooks.PermissionRequest[0].hooks[0]).toMatchObject({ type: 'http', url: 'http://127.0.0.1:4321/s/' + sessionId, timeout: 5 })
    expect(settings.hooks.PermissionRequest[0].hooks[0].headers.Authorization).toContain('$MIRANTE_HOOK_TOKEN')
    expect(JSON.stringify(settings)).not.toContain('mirante_hook_')
    expect(Object.keys(settings.hooks).sort()).toEqual(['Interrupt', 'Notification', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'StopFailure', 'UserPromptSubmit'])
    expect(JSON.stringify(settings)).not.toContain('SessionStart')
  })

  it('mapeia apenas estado e tipo de espera; ignora o conteúdo privado', () => {
    const got = fixture.map((event) => signalFromClaudeHook(event, () => '2026-12-21T12:00:00.000Z'))
    expect(got.map((item) => item && [item.state, item.kind])).toEqual([
      ['working', undefined], ['waiting', 'permission'], ['working', undefined], ['waiting', 'permission'], ['working', undefined],
      ['waiting', 'question'], ['working', undefined], ['turn_done', undefined], ['turn_done', undefined], ['turn_done', undefined]
    ])
    expect(JSON.stringify(got)).not.toMatch(/prompt secreto|segredo fictício|conteúdo privado/)
  })

  it('não pede atenção em avisos que só informam', () => {
    for (const notification_type of ['auth_success', 'auth_storage_failure', 'idle_prompt', 'agent_completed', 'toString', undefined]) {
      expect(signalFromClaudeHook({ hook_event_name: 'Notification', notification_type, session_id: sessionId }, () => '2026-12-21T12:00:00.000Z')).toBeUndefined()
    }
  })

  it('ignora evento desconhecido, sessão inválida e evento sem sessão', () => {
    expect(signalFromClaudeHook({ hook_event_name: 'Other', session_id: sessionId }, () => '2026-12-21T12:00:00.000Z')).toBeUndefined()
    expect(signalFromClaudeHook({ hook_event_name: 'Stop', session_id: 'wrong' }, () => '2026-12-21T12:00:00.000Z')).toBeUndefined()
    expect(signalFromClaudeHook({ hook_event_name: 'Stop' }, () => '2026-12-21T12:00:00.000Z')).toBeUndefined()
  })
})
