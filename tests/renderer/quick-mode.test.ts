import { it, expect, vi } from 'vitest'
import { quickToggle, sendQuick } from '../../src/renderer/src/quick-mode-model'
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
  expect(await sendQuick(async()=>({taskId:'ficticia',started:true}),reset)).toBe('Tarefa criada. O Dev já começou.')
  expect(await sendQuick(async()=>({taskId:'ficticia',started:false,reason:'ocupado'}),reset)).toBe('Tarefa criada, mas o Dev ainda não começou: ocupado')
  expect(reset).toHaveBeenCalledTimes(2)
})
