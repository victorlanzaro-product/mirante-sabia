import {it,expect,vi,afterEach} from 'vitest'
import {EventBus,MemoryEventRepository} from '../../src/core/event-bus'
import {projectEvents} from '../../src/core/projector'
import {createPermissionRequests} from '../../src/main/permission-requests'

// Execução fictícia, sem processos.
const projectId='projeto'
async function setup(){
  const bus=new EventBus(new MemoryEventRepository())
  await bus.publish({id:'p',type:'project.created',actorId:'human',correlationId:'p',projectId,occurredAt:new Date().toISOString(),payload:{project:{id:projectId,name:'Fictício',goal:'Teste'}}})
  const manager=createPermissionRequests(bus)
  const hold=vi.fn()
  manager.register('run',{projectId,taskId:'t',agentId:'dev',hold})
  const state=async()=>projectEvents(await bus.list(projectId))
  const requests=async()=>Object.values((await state()).permissions)
  const ask=(command='npm test',tool='Bash',signal=new AbortController().signal)=>manager.ask({runId:'run',tool,input:{command,file_path:'a.txt'}},signal)
  const decide=(requestId:string,decision:'allow_once'|'allow_always'|'deny')=>manager.decide({projectId,requestId,decision})
  return {manager,hold,state,requests,ask,decide,bus}
}
afterEach(()=>{vi.useRealTimers()})
it('só libera comando idêntico e aceita uma decisão',async()=>{
  const t=await setup()
  const answer=t.ask('npm test *')
  await vi.waitFor(async()=>expect(await t.requests()).toHaveLength(1))
  const [r]=await t.requests()
  expect(r.status).toBe('pending')
  expect(t.hold).toHaveBeenCalledWith(true)
  const first=t.decide(r.id,'allow_always')
  await expect(t.decide(r.id,'deny')).rejects.toThrow('Este pedido não está mais aberto.')
  await first
  expect(await answer).toEqual({behavior:'allow'})
  expect(t.hold).toHaveBeenLastCalledWith(false)
  expect(await t.ask('npm test *')).toEqual({behavior:'allow'})
  const other=t.ask('npm test --x')
  await vi.waitFor(async()=>expect(await t.requests()).toHaveLength(2))
  t.manager.close('run')
  expect((await other).behavior).toBe('deny')
  const second=(await t.requests())[1]
  expect(second.status).toBe('expired')
  await expect(t.decide(second.id,'allow_once')).rejects.toThrow('Este pedido não está mais aberto.')
  await t.manager.remove({projectId,command:'npm test *'})
  expect((await t.state()).projects[projectId].allowedCommands).toEqual([])
})
it.each(['a'.repeat(4001),'token=ficticio','ls\u202e','ls\u0001','ls\u2069','Read'])('impede gravação insegura %#',async value=>{
  const t=await setup()
  const answer=t.ask(value,value==='Read'?'Read':'Bash')
  await vi.waitFor(async()=>expect(await t.requests()).toHaveLength(1))
  const [r]=await t.requests()
  expect(r.warning).toBeTruthy()
  expect(r.canAlwaysAllow).toBe(false)
  if(value==='Read') expect(r.target).toBe('a.txt')
  if(value.endsWith('\u202e')) expect(r.command).toContain('\\u202e')
  expect(JSON.stringify(r)).not.toContain('ficticio')
  await expect(t.decide(r.id,'allow_always')).rejects.toThrow()
  await t.decide(r.id,'deny')
  expect((await answer).behavior).toBe('deny')
})
it('limita a vinte e expira em uma hora',async()=>{
  vi.useFakeTimers()
  const t=await setup()
  const answers=Array.from({length:20},()=>t.ask())
  expect((await t.ask()).behavior).toBe('deny')
  await vi.advanceTimersByTimeAsync(3600001)
  expect((await Promise.all(answers))[0]).toEqual({behavior:'deny',message:'Ninguém respondeu a tempo.'})
  expect(await t.requests()).toHaveLength(20)
  expect((await t.requests()).every(r=>r.status==='expired')).toBe(true)
})

it('replay expira pedido pendente de execução encerrada',async()=>{
  const t=await setup()
  const base={actorId:'dev',projectId,correlationId:'run',occurredAt:new Date().toISOString()}
  await t.bus.publish({...base,id:'created',type:'execution.created',payload:{execution:{id:'run',taskId:'t',agentId:'dev',status:'running'}}})
  const response=t.ask()
  await vi.waitFor(async()=>expect(await t.requests()).toHaveLength(1))
  await t.bus.publish({...base,id:'end',type:'execution.failed',payload:{executionId:'run',taskId:'t'}})
  expect((await t.requests())[0].status).toBe('expired')
  t.manager.close('run')
  await response
})
