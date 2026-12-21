import { redact } from "../../src/main/redaction"
import { it, expect, vi } from 'vitest'
import { createPermissionGateway } from '../../src/main/permission-gateway'

// Execuções e comandos fictícios.
it('autentica por execução e limita o corpo antes de perguntar',async()=>{
  const ask=vi.fn(async()=>({behavior:'allow' as const}))
  const g=createPermissionGateway({ask})
  await g.ready
  try {
    const a=g.open('a'), b=g.open('b')
    expect(new URL(a.url).hostname).toBe('127.0.0.1')
    expect(a.token.length).toBeGreaterThanOrEqual(43)
    expect(redact(a.token)).not.toContain(a.token)
    const post=(token=a.token,body='{"tool_name":"Bash","tool_input":{"command":"teste"}}')=>fetch(a.url,{method:'POST',headers:{Authorization:'Bearer '+token},body})
    expect((await fetch(a.url)).status).toBe(405)
    expect((await post('')).status).toBe(403)
    expect((await post(b.token)).status).toBe(403)
    expect((await post(a.token,'{')).status).toBe(400)
    expect((await post(a.token,'x'.repeat(262145))).status).toBe(413)
    expect(ask).not.toHaveBeenCalled()
    expect(await (await post()).json()).toEqual({hookSpecificOutput:{hookEventName:'PermissionRequest',decision:{behavior:'allow'}}})
    ask.mockRejectedValueOnce(Error('falha'))
    expect(await (await post()).json()).toMatchObject({hookSpecificOutput:{decision:{behavior:'deny',message:expect.any(String)}}})
    g.close('a')
    expect((await post()).status).toBe(403)
  } finally {await g.shutdown()}
})
it.each(['close','shutdown','disconnect'])('aborta ao ocorrer %s',async action=>{
  let seen:AbortSignal|undefined
  const g=createPermissionGateway({ask:async(_,signal)=>{seen=signal;return new Promise(()=>{})}})
  await g.ready
  const a=g.open('a'), controller=new AbortController()
  const response=fetch(a.url,{signal:controller.signal,method:'POST',headers:{Authorization:'Bearer '+a.token},body:'{"tool_name":"Read","tool_input":{}}'}).catch(()=>null)
  await vi.waitFor(()=>expect(seen).toBeDefined())
  if(action==='close') g.close('a')
  else if(action==='shutdown') await g.shutdown()
  else controller.abort()
  await vi.waitFor(()=>expect(seen?.aborted).toBe(true))
  await g.shutdown()
  await response
})

it('abre endpoint de status separado, autentica por sessão e descarta os campos privados antes do callback', async () => {
  const received: unknown[] = []
  let releaseCallback: (() => void) | undefined
  let callbackFinished = false
  const g = createPermissionGateway({ ask: async () => ({ behavior: 'allow' }), onStatus: async (_id, body) => {
    received.push(body)
    await new Promise<void>((resolve) => { releaseCallback = resolve })
    callbackFinished = true
  } })
  await g.ready
  try {
    const a = g.openStatus('4a2b73f2-cd31-47da-9c0c-f5e33029e196')
    const post = (token = a.token, body = '{"hook_event_name":"UserPromptSubmit","session_id":"4a2b73f2-cd31-47da-9c0c-f5e33029e196","prompt":"segredo fictício"}') => fetch(a.url, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body })
    const other = g.openStatus('5b3c84a3-de42-48eb-8d1d-06f4413af2a7')
    expect(a.url).toMatch(/\/s\/4a2b73f2-/)
    expect((await post('errado')).status).toBe(403)
    expect((await fetch(other.url, { method: 'POST', headers: { Authorization: 'Bearer ' + a.token }, body: '{}' })).status).toBe(403)
    expect((await fetch(a.url + '/extra', { method: 'POST', headers: { Authorization: 'Bearer ' + a.token }, body: '{}' })).status).toBe(404)
    expect((await fetch(a.url.replace('4a2b73f2-cd31-47da-9c0c-f5e33029e196', '6c4d95b4-ef53-49ba-8e2e-17f5525b3003'), { method: 'POST', headers: { Authorization: 'Bearer ' + a.token }, body: '{}' })).status).toBe(404)
    expect((await post(a.token, '{')).status).toBe(400)
    expect((await post(a.token, 'x'.repeat(8 * 1024 * 1024 + 1))).status).toBe(413)
    const big = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: '4a2b73f2-cd31-47da-9c0c-f5e33029e196', tool_response: 'segredo fictício'.repeat(30_000) })
    expect(await (await post(a.token, big)).json()).toEqual({})
    await vi.waitFor(() => expect(received).toHaveLength(1))
    expect(received[0]).toEqual({ hook_event_name: 'UserPromptSubmit', session_id: '4a2b73f2-cd31-47da-9c0c-f5e33029e196' })
    expect(callbackFinished).toBe(false)
    releaseCallback?.()
    await vi.waitFor(() => expect(callbackFinished).toBe(true))
    expect(JSON.stringify(received)).not.toContain('segredo fictício')
    g.closeStatus('4a2b73f2-cd31-47da-9c0c-f5e33029e196')
    expect((await post()).status).toBe(404)
  } finally { await g.shutdown() }
})
