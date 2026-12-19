import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {it,expect} from 'vitest'
import {TaskReviewDialog} from '../../src/renderer/src/TaskReviewDialog'
import {taskReview} from '../../src/renderer/src/task-review-model'

// Entrega fictícia.
const render=(opts:any={})=>{
  const review=taskReview({projectId:'p',task:{id:'t',title:'Fictícia',projectId:'p',executionIds:['e'],status:opts.approved?'completed':'awaiting_human'},executions:[{id:'e',taskId:'t',projectId:'p',status:'succeeded',kind:'implementation',isolation:'git_worktree',commitSha:'abc',pullRequest:opts.pr}],evidence:[{id:'evidence:e:git-diff',executionId:'e',taskId:'t',projectId:'p',content:'+linha',kind:'file'}],agents:[]} as any)!
  return renderToStaticMarkup(createElement(TaskReviewDialog,{review,onClose:()=>{},decision:opts.approved?undefined:{busy:false,onDecide:()=>{}},integration:opts.approved?{busy:false,onIntegrate:()=>{}}:undefined,publish:{opening:opts.opening,preview:{hasGitHub:true,available:true,repository:'ficticio/app',baseBranch:'main',...opts.preview}}}))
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
