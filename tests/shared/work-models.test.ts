import {it,expect} from 'vitest'
import {workKindFor,modelForWork} from '../../src/shared/work-models'
it('escolhe o tipo e respeita a ferramenta',()=>{
  expect(workKindFor('implementation','quick')).toBe('quick')
  expect(workKindFor('implementation')).toBe('standard')
  expect(workKindFor('review','quick')).toBe('review')
  for(const kind of ['planning','conversation','consultation'] as const) expect(workKindFor(kind)).toBeUndefined()
  const models={quick:{provider:'claude-code' as const,model:'ficticio'}}
  const agent={runtime:'claude-code',model:'padrao'}
  expect(modelForWork({models,agent,work:'quick'})).toBe('ficticio')
  expect(modelForWork({models,agent:{...agent,runtime:'codex-cli'},work:'quick'})).toBe('padrao')
  models.quick.model=''
  expect(modelForWork({models,agent,work:'quick'})).toBe('padrao')
  expect(modelForWork({agent:{runtime:'codex-cli'}})).toBeUndefined()
})
