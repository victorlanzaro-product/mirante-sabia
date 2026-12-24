import { it, expect, vi } from 'vitest'
import { quickToggle, noticeText, sendQuick } from '../../src/renderer/src/quick-mode-model'
import { readFileSync } from 'node:fs'

it('só oferece nos dois envios do Mirante com Dev fora da demo',()=>{
  const yes={hasDeveloper:true,demo:false,miranteSelected:true}
  expect(quickToggle(yes).visible).toBe(true)
  for(const change of [{demo:true},{hasDeveloper:false},{miranteSelected:false}]) expect(quickToggle({...yes,...change}).visible).toBe(false)
  const source=readFileSync('src/renderer/src/cerrado/Workspace.tsx','utf8')
  expect(source.match(/quick=\{/g)).toHaveLength(2)
  expect(source).toContain('Vira tarefa na hora: o Dev faz, o app testa e você aprova.')
  expect(readFileSync('src/renderer/src/KanbanBoard.tsx','utf8')).toContain('Rápido')
})
it('só limpa e desliga após sucesso',async()=>{
  const reset=vi.fn()
  await expect(sendQuick(async()=>{throw Error('erro')},reset)).rejects.toThrow()
  expect(reset).not.toHaveBeenCalled()
  expect(await sendQuick(async()=>({taskId:'ficticia',started:true}),reset)).toMatchObject({ text: 'Tarefa criada. O Desenvolvedor já começou.' })
  expect(await sendQuick(async()=>({taskId:'ficticia',started:false,reason:'ocupado'}),reset)).toMatchObject({ text: 'Tarefa criada, mas o Desenvolvedor ainda não começou: ocupado' })
  expect(reset).toHaveBeenCalledTimes(2)
})

it('o aviso some quando deixa de ser verdade', () => {
  const notice = { text: 'O Desenvolvedor já começou.', taskId: 't', while: ['queued', 'in_progress'] as const }
  expect(noticeText(notice, [])).toBe(notice.text)
  expect(noticeText(notice, [{ id: 't', status: 'in_progress' }])).toBe(notice.text)
  expect(noticeText(notice, [{ id: 't', status: 'in_review' }])).toBe('')
  expect(noticeText(null, [])).toBe('')
})
