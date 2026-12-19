import {it,expect,vi} from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import {projectEvents} from '../../src/core/projector'
import {bootstrapProject,setProjectModels} from '../../src/main/command-service'
vi.mock('electron',()=>({ipcMain:{handle:vi.fn()}}))

it('projeto fictício antigo, validação e remoção',async()=>{
  const bus=new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus,{squad:'example'})
  const list=()=>bus.list('project-calculator')
  const read=async()=>projectEvents(await list()).projects['project-calculator'].models
  const save=(model:string)=>setProjectModels(bus,{models:{quick:{provider:'codex-cli',model}}})
  expect(await read()).toBeUndefined()
  const before=await list()
  await expect(save('com espaço')).rejects.toThrow()
  expect(await list()).toEqual(before)
  await save('ficticio')
  expect((await read())?.quick?.model).toBe('ficticio')
  await save('')
  expect(await read()).toEqual({})
})
