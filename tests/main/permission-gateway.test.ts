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
