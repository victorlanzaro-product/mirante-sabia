import {act,createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import type {Root} from 'react-dom/client'
import {afterEach,beforeEach,it,expect,vi} from 'vitest'
import {TaskReviewDialog} from '../../src/renderer/src/TaskReviewDialog'
import {pullRequestCiLabel,taskReview} from '../../src/renderer/src/task-review-model'
import {MiniDocument,MiniEvent,type MiniElement} from './support/mini-dom'

// Entrega fictícia.
const render=(opts:any={})=>{
  const review=taskReview({projectId:'p',task:{id:'t',title:'Fictícia',projectId:'p',executionIds:['e'],status:opts.approved?'completed':'awaiting_human'},executions:[{id:'e',taskId:'t',projectId:'p',status:'succeeded',kind:'implementation',isolation:'git_worktree',commitSha:'abc',pullRequest:opts.pr}],evidence:[{id:'evidence:e:git-diff',executionId:'e',taskId:'t',projectId:'p',content:'+linha',kind:'file'}],agents:[]} as any)!
  return renderToStaticMarkup(createElement(TaskReviewDialog,{review,onClose:()=>{},decision:opts.approved?undefined:{busy:false,onDecide:()=>{}},integration:opts.approved?{busy:false,onIntegrate:()=>{}}:undefined,ciFix:opts.ciFix?{onStart:async()=>{}}:undefined,publish:{opening:opts.opening,preview:{hasGitHub:true,available:true,repository:'ficticio/app',baseBranch:'main',...opts.preview}}}))
}
it('oferece envio antes das outras ações e mostra destino',()=>{
  const html=render()
  expect(html).toContain('Vai para ficticio/app, branch main. O merge continua com você.')
  expect(html).toMatch(/Aprovar e abrir PR.*Só aprovar.*Pedir ajustes/s)
  const local=render({preview:{hasGitHub:false}})
  expect(local).toContain('Aprovar entrega')
  expect(local).not.toContain('abrir PR')
})
it('bloqueio, segredo e envio pendente',()=>{
  const blocked=render({preview:{available:false,blockReason:'Sem login'}})
  expect(blocked).toContain('Sem login')
  expect(blocked).toMatch(/disabled="">Aprovar e abrir PR/)
  expect(blocked).toMatch(/<button type="button">Só aprovar/)
  const secret=render({preview:{possibleSecret:true}})
  expect(secret).toContain('O diff parece conter uma senha ou chave.')
  expect(secret).toContain('Conferi e quero publicar mesmo assim')
  expect(secret).toMatch(/disabled="">Aprovar e abrir PR/)
  expect(render({opening:true})).toContain('Abrindo PR…')
})
it('entrega aprovada e PR aberto',()=>{
  expect(render({approved:true})).toMatch(/Abrir PR.*Outras opções.*Integrar entrega aprovada/s)
  const html=render({approved:true,pr:{number:12,state:'open'}})
  for(const label of ['PR #12 aberto','Abrir no GitHub','Conferir se já foi mergeado']) expect(html).toContain(label)
  expect(html).not.toContain('Integrar entrega aprovada')
})
it('mostra o estado do CI em texto para cada estado do PR',()=>{
  expect(pullRequestCiLabel({number:12,checks:{sha:'a',state:'pending',failed:[],checkedAt:'2026-01-01T00:00:00Z'}} as any)).toBe('PR #12 · CI rodando')
  expect(pullRequestCiLabel({number:12,checks:{sha:'a',state:'passed',failed:[],checkedAt:'2026-01-01T00:00:00Z'}} as any)).toBe('PR #12 · CI passou')
  expect(pullRequestCiLabel({number:12,checks:{sha:'a',state:'failed',failed:[],checkedAt:'2026-01-01T00:00:00Z'}} as any)).toBe('PR #12 · CI falhou')
  expect(pullRequestCiLabel({number:12,checks:{sha:'a',state:'none',failed:[],checkedAt:'2026-01-01T00:00:00Z'}} as any)).toBe('PR #12')
})
it('pedido de correção mostra checks, abre o GitHub e informa o custo de IA',()=>{
  const html=render({pr:{number:12,state:'open',checks:{sha:'a',state:'failed',failed:[{name:'npm test'},{name:'typecheck'}],checkedAt:'2026-01-01T00:00:00Z'}},ciFix:true})
  for(const label of ['CI falhou','npm test','typecheck','Ver no GitHub','Pedir correção ao Dev','Usa uma rodada de IA.']) expect(html).toContain(label)
})
it('prévia de correção nomeia o PR que será atualizado',()=>{
  expect(render({preview:{updates:{number:12,url:'https://github.com/ficticio/app/pull/12'}}})).toContain('Aprovar e atualizar PR #12')
})

let doc:MiniDocument
let container:MiniElement
let root:Root
beforeEach(async()=>{
  doc=new MiniDocument()
  const view={document:doc,HTMLIFrameElement:class{},event:undefined,addEventListener:()=>{},removeEventListener:()=>{}}
  doc.defaultView=view
  vi.stubGlobal('window',view)
  vi.stubGlobal('document',doc)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  const {createRoot}=await import('react-dom/client')
  container=doc.createElement('div');doc.body.appendChild(container);root=createRoot(container as unknown as Element)
})
afterEach(()=>{act(()=>root.unmount());vi.unstubAllGlobals()})
const dialogButton=(label:string)=>container.querySelectorAll('button').find((item)=>item.textContent===label)!
const mountedDialog=(onStart:()=>Promise<void>)=>{
  const review=taskReview({projectId:'p',task:{id:'t',title:'Entrega fictícia',projectId:'p',executionIds:['e'],status:'awaiting_human'},executions:[{id:'e',taskId:'t',projectId:'p',status:'succeeded',kind:'implementation',isolation:'git_worktree',commitSha:'abc',pullRequest:{number:12,url:'https://github.com/ficticio/app/pull/12',branch:'mirante/entrega',baseBranch:'main',state:'open',openedAt:'2026-01-01T00:00:00Z',checks:{sha:'abc',state:'failed',failed:[{name:'npm test'}],checkedAt:'2026-01-01T00:00:00Z'}}}],evidence:[{id:'evidence:e:git-diff',executionId:'e',taskId:'t',projectId:'p',content:'+linha',kind:'file'}],agents:[]} as any)!
  act(()=>root.render(createElement(TaskReviewDialog,{review,onClose:()=>{},ciFix:{onStart},publish:{busy:false,opening:false,visit:()=>{},refresh:()=>{},open:()=>{}}})))
}
it('trava enquanto pede correção e mostra a falha no próprio diálogo',async()=>{
  let finish!:()=>void
  mountedDialog(()=>new Promise<void>(resolve=>{finish=resolve}))
  act(()=>dialogButton('Pedir correção ao Dev').dispatchEvent(new MiniEvent('click',{button:0})))
  expect(dialogButton('Pedindo correção…').disabled).toBe(true)
  await act(async()=>{finish();await Promise.resolve()})
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0)

  mountedDialog(async()=>{throw new Error('Não foi possível iniciar.')})
  await act(async()=>{dialogButton('Pedir correção ao Dev').dispatchEvent(new MiniEvent('click',{button:0}));await Promise.resolve();await Promise.resolve()})
  expect(container.querySelector('[role="alert"]')?.textContent).toBe('Não foi possível iniciar.')
})
