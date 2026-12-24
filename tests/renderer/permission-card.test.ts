import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {it,expect} from 'vitest'
import {PermissionCard} from '../../src/renderer/src/PermissionCard'
import type {PermissionRequest} from '../../src/shared/domain'
const request:PermissionRequest={id:'r',projectId:'p',taskId:'t',agentId:'dev',executionId:'e',tool:'Bash',command:'npm test',description:'Explicação fictícia',canAlwaysAllow:true,status:'pending',requestedAt:'2026-01-01'}
const render=(r:PermissionRequest)=>renderToStaticMarkup(createElement(PermissionCard,{request:r,name:'Lia',decide:async()=>{}}))
it('mostra o pedido sem foco nem envio implícito',()=>{
  const html=render(request)
  for(const s of ['Lia quer rodar um comando','<code>npm test</code>','Explicação do agente','Permitir uma vez','Sempre neste projeto','Recusar']) expect(html).toContain(s)
  expect(html).not.toMatch(/autofocus|type="submit"/i)
  expect(html.match(/type="button"/g)).toHaveLength(3)
})
it('oculta liberação permanente e mostra o aviso',()=>{
  const html=render({...request,canAlwaysAllow:false,warning:'Texto cortado'})
  expect(html).not.toContain('Sempre neste projeto')
  expect(html).toContain('Texto cortado')
})
