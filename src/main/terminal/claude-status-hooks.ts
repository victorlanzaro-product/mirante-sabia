import type { WaitingKind } from '../../shared/domain'

// Eventos e tipos conferidos em https://code.claude.com/docs/en/hooks (21/12/2026). SessionStart fica
// fora porque não aceita hook HTTP. Interrupt exige Claude Code 2.1.335 ou mais novo; versões antigas
// podem avisar que o evento é desconhecido. Falta confirmar tudo com o Claude real no Mac.
const EVENTS = ['UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'Notification', 'Stop', 'StopFailure', 'Interrupt'] as const
const NOTIFICATIONS: Record<string, Pick<ClaudeHookSignal, 'state' | 'kind'> | undefined> = {
  permission_prompt: { state: 'waiting', kind: 'permission' },
  elicitation_dialog: { state: 'waiting', kind: 'question' },
  elicitation_url_dialog: { state: 'waiting', kind: 'question' },
  elicitation_complete: { state: 'working' },
  elicitation_response: { state: 'working' }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface ClaudeHookSignal { sessionId: string; state: 'working' | 'waiting' | 'turn_done'; kind?: WaitingKind; at: string }

export function claudeStatusSettings(url: string): string {
  const hook = { type: 'http', url, timeout: 5, headers: { Authorization: 'Bearer $MIRANTE_HOOK_TOKEN' }, allowedEnvVars: ['MIRANTE_HOOK_TOKEN'] }
  const hooks = Object.fromEntries(EVENTS.map((event) => [event, [{ hooks: [hook] }]]))
  return JSON.stringify({ hooks })
}

export function signalFromClaudeHook(body: unknown, now: () => string): ClaudeHookSignal | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined
  const item = body as Record<string, unknown>
  if (typeof item.session_id !== 'string' || !UUID.test(item.session_id) || typeof item.hook_event_name !== 'string') return undefined
  const event = item.hook_event_name
  const signal = stateFor(event, item.notification_type)
  return signal && { sessionId: item.session_id, ...signal, at: now() }
}

function stateFor(event: string, notification: unknown): Pick<ClaudeHookSignal, 'state' | 'kind'> | undefined {
  switch (event) {
    case 'UserPromptSubmit': case 'PostToolUse': case 'PostToolUseFailure': return { state: 'working' }
    case 'PermissionRequest': return { state: 'waiting', kind: 'permission' }
    case 'Notification': return typeof notification === 'string' && Object.hasOwn(NOTIFICATIONS, notification) ? NOTIFICATIONS[notification] : undefined
    case 'Stop': case 'StopFailure': case 'Interrupt': return { state: 'turn_done' }
    default: return undefined
  }
}
