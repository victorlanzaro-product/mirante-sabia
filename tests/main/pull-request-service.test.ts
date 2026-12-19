import {it,expect,vi} from 'vitest'
import {EventBus,MemoryEventRepository} from '../../src/core/event-bus'
import {projectEvents} from '../../src/core/projector'
import {bootstrapProject,createTask} from '../../src/main/command-service'
import {configurePolicy} from '../../src/main/policy-service'
import {createPullRequestService,branchName} from '../../src/main/pull-request-service'
import {pendingIntegrations} from '../../src/renderer/src/operational-projection'
import type {EventType} from '../../src/shared/domain'
vi.mock('electron',()=>({ipcMain:{handle:vi.fn()}}))

// Projeto, repositório, PR e conteúdo fictícios.
const projectId='project-calculator', executionId='abcdef12-1234', commitSha='a'.repeat(40)
const input={projectId,executionId,commitSha,baseBranch:'main',approvalId:'ok',humanConfirmed:true as const}
const pr={number:12,url:'https://github.com/ficticio/app/pull/12'}
async function setup(){
  const bus=new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus,{squad:'example'})
  const {taskId}=await createTask(bus,{title:'Ação!',objective:'Ajustar botão',acceptanceCriteria:['ok']})
  const emit=(type:EventType,payload:Record<string,unknown>)=>bus.publish({type,id:type+Math.random(),projectId,actorId:'system',correlationId:executionId,occurredAt:new Date().toISOString(),payload})
  await emit('execution.created',{execution:{id:executionId,taskId,agentId:'dev',status:'succeeded',isolation:'git_worktree',baseWorkspacePath:'/ficticio',isolationBaseSha:'b'.repeat(40),commitSha,result:{summary:'Olá @nome fecha #12'}}})
  await emit('task.started',{taskId})
  await emit('task.completed',{taskId})
  for(const suffix of ['git-diff','verification:1']) await emit('evidence.recorded',{evidence:{id:'evidence:'+executionId+':'+suffix,taskId,executionId,kind:'file',status:'ok',content:'teste passou',label:'teste'}})
  await emit('approval.requested',{approval:{id:'ok',executionId,taskId,projectId,status:'pending',requestedBy:'maestro'}})
  const order:string[]=[]
  bus.subscribe(e=>order.push(e.type))
  const api={
    checkBranch:vi.fn(async()=>false), repository:vi.fn(async()=> 'ficticio/app'),auth:vi.fn(async()=>{}),base:vi.fn(async()=> 'main'),
    diff:vi.fn(async()=>({patch:'diff',files:'a.txt'})),push:vi.fn(async()=>{order.push('push')}),
    find:vi.fn(async()=>undefined),create:vi.fn(async()=>{order.push('create');return pr}),
    view:vi.fn(async()=>({state:'open'})),status:vi.fn(async()=>({state:'open' as const,headSha:commitSha,checks:{sha:commitSha,state:'pending' as const,failed:[]}})),contains:vi.fn(async()=>false)
  }
  const service=createPullRequestService(bus,api)
  const state=async()=>projectEvents(await bus.list(projectId))
  return {...service,api,order,state,bus,taskId}
}
it('nome de branch',()=>{
  expect(branchName('Áção / ótima!',executionId)).toBe('mirante/acao-otima-abcdef12')
  expect(branchName('!?',executionId)).toBe('mirante/tarefa-abcdef12')
  expect(branchName('a'.repeat(80),executionId)).toBe('mirante/'+'a'.repeat(40)+'-abcdef12')
})
it('confere pendente e serializa cliques',async()=>{
  const t=await setup()
  expect(await t.previewPullRequest(input)).toMatchObject({available:true,baseBranch:'main'})
  expect(t.order).toEqual([])
  await Promise.all([t.openPullRequest(input),t.openPullRequest(input)])
  expect(t.order.filter(x=>!x.startsWith('agent.')&&!x.startsWith('policy.'))).toEqual(['approval.granted','push','create','execution.pull_request.opened'])
  const body=t.api.create.mock.calls[0][5]
  for(const s of ['Ajustar botão','@\u200bnome','#\u200b12','teste passou','a.txt']) expect(body).toContain(s)
  expect(body.length).toBeLessThanOrEqual(20000)
  expect((await t.state()).tasks[t.taskId].status).toBe('completed')
  expect(pendingIntegrations(await t.state())).toHaveLength(0)
  const n=t.order.length
  await t.refreshPullRequest(input)
  expect(t.order).toHaveLength(n)
  t.api.view.mockResolvedValue({state:'closed'})
  await t.refreshPullRequest(input)
  expect(pendingIntegrations(await t.state())).toHaveLength(1)
})
it.each(['push','create'] as const)('falha em %s preserva aprovação e permite tentar de novo',async step=>{
  const t=await setup()
  t.api[step].mockRejectedValueOnce(Error('token=ficticio'))
  await expect(t.openPullRequest(input)).rejects.toThrow()
  const state=await t.state()
  expect(state.approvals.ok.status).toBe('granted')
  expect(state.executions[executionId].lastPullRequestError!.reason).not.toContain('ficticio')
  expect(pendingIntegrations(state)).toHaveLength(1)
  await t.openPullRequest({...input,approvalId:undefined})
  expect(pendingIntegrations(await t.state())).toHaveLength(0)
})
it('recusa divergências, segredo, política e falta de confirmação antes de aprovar',async()=>{
  const t=await setup()
  for(const change of [{baseBranch:'outra'},{commitSha:'errado'},{humanConfirmed:false}]){
    await expect(t.openPullRequest({...input,...change})).rejects.toThrow()
  }
  t.api.diff.mockResolvedValue({patch:'token=ficticio',files:'a'})
  expect((await t.previewPullRequest(input)).possibleSecret).toBe(true)
  await expect(t.openPullRequest(input)).rejects.toThrow()
  await configurePolicy(t.bus,{integration:'deny'})
  await expect(t.openPullRequest({...input,secretConfirmed:true})).rejects.toThrow()
  expect(t.api.push).not.toHaveBeenCalled()
  expect(t.order).not.toContain('approval.granted')
})
it('não grava bloqueios da conferência',async()=>{
  const t=await setup()
  t.api.repository.mockResolvedValueOnce(undefined)
  expect((await t.previewPullRequest(input)).hasGitHub).toBe(false)
  for(const reason of ['Instale o GitHub CLI (gh) para abrir o PR.','Entre no GitHub com "gh auth login".']){
    t.api.auth.mockRejectedValueOnce(Error(reason))
    expect((await t.previewPullRequest(input)).blockReason).toBe(reason)
  }
  t.api.base.mockRejectedValueOnce(Error('Há commits locais'))
  await expect(t.openPullRequest(input)).rejects.toThrow('Há commits locais')
  expect(t.order).toEqual([])
})
it('reaproveita PR e só integra com merge presente',async()=>{
  const t=await setup()
  const child=await createTask(t.bus,{title:'Dependente',objective:'Teste',acceptanceCriteria:['ok'],dependencyIds:[t.taskId]})
  t.api.find.mockResolvedValue(pr)
  await t.openPullRequest(input)
  expect(t.api.create).not.toHaveBeenCalled()
  t.api.view.mockResolvedValue({state:'merged',mergeSha:'c'.repeat(40)})
  expect(await t.refreshPullRequest(input)).toBe('PR mergeado. Atualize a pasta do projeto com git pull para liberar as próximas tarefas.')
  expect(t.order).not.toContain('execution.integrated')
  expect(pendingIntegrations(await t.state())).toHaveLength(1)
  expect((await t.state()).tasks[child.taskId].status).toBe('draft')
  t.api.contains.mockResolvedValue(true)
  await t.refreshPullRequest(input)
  expect(t.order).toContain('execution.integrated')
  expect(pendingIntegrations(await t.state())).toHaveLength(0)
  expect((await t.state()).tasks[child.taskId].status).toBe('queued')
})

it('acompanha checks sem duplicar eventos, preserva último resultado em erro e integra merge pelo snapshot',async()=>{
  const t=await setup()
  await t.openPullRequest(input)
  const initialChecks={sha:commitSha,state:'failed' as const,failed:[{name:'testes',url:'https://github.com/ficticio/app/actions/runs/1/job/2'}]}
  t.api.status.mockResolvedValue({state:'open',headSha:commitSha,checks:initialChecks})
  expect(await t.checkPullRequest({projectId,executionId})).toBe('settled')
  const checked=()=>t.bus.list(projectId).then(events=>events.filter(event=>event.type==='execution.pull_request.checked'))
  expect(await checked()).toHaveLength(1)
  expect((await t.state()).executions[executionId].pullRequest).toMatchObject({headSha:commitSha,checks:{state:'failed',failed:[{name:'testes'}]}})
  await t.checkPullRequest({projectId,executionId})
  expect(await checked()).toHaveLength(1)

  t.api.status.mockRejectedValueOnce(new Error('gh indisponível'))
  await expect(t.checkPullRequest({projectId,executionId})).rejects.toThrow('gh indisponível')
  expect(await checked()).toHaveLength(1)
  expect((await t.state()).executions[executionId].pullRequest?.checks).toMatchObject({state:'failed'})

  t.api.status.mockResolvedValue({state:'merged',headSha:commitSha,mergeSha:'c'.repeat(40),checks:initialChecks})
  t.api.contains.mockResolvedValue(true)
  expect(await t.checkPullRequest({projectId,executionId})).toBe('done')
  expect(t.api.view).not.toHaveBeenCalled()
  expect((await t.state()).executions[executionId].integratedAt).toBeTruthy()
  expect(t.order).toContain('execution.integrated')
})
