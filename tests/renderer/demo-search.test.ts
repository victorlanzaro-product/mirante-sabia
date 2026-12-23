import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createIpeEvents } from '../../src/renderer/src/demo-ipe'
import { initialDemoSelection, isDemoSearch, resolveDemoMode } from '../../src/renderer/src/events'

// Sem isto, no Electron o Event Log local (vazio) sobrescreve a demo de 12 agentes.
describe('modo demo não é sobrescrito pelo Event Log', () => {
  it('reconhece só ?demo=6, ?demo=12 e ?demo=ipe', () => {
    expect(isDemoSearch('?demo=12')).toBe(true)
    expect(isDemoSearch('?demo=6')).toBe(true)
    expect(isDemoSearch('?demo=ipe')).toBe(true)
    expect(isDemoSearch('')).toBe(false)
    expect(isDemoSearch('?demo=3')).toBe(false)
  })
})

describe('resolveDemoMode', () => {
  it('abre a demonstração ipe por padrão no navegador sem bridge Electron', () => {
    expect(resolveDemoMode('', false)).toBe('ipe')
    expect(resolveDemoMode('?pause=limit', false)).toBe('ipe')
  })

  it('preserva ?demo explícito no navegador sem bridge', () => {
    expect(resolveDemoMode('?demo=6', false)).toBe('6')
    expect(resolveDemoMode('?demo=12', false)).toBe('12')
    expect(resolveDemoMode('?demo=ipe', false)).toBe('ipe')
    expect(resolveDemoMode('?demo=ocioso', false)).toBe('ocioso')
    expect(resolveDemoMode('?demo=outro', false)).toBe('')
  })

  it('mantém o comportamento do Electron intacto quando há bridge', () => {
    expect(resolveDemoMode('', true)).toBe('')
    expect(resolveDemoMode('?demo=ipe', true)).toBe('ipe')
    expect(resolveDemoMode('?demo=6', true)).toBe('6')
    expect(resolveDemoMode('?demo=12', true)).toBe('12')
    expect(resolveDemoMode('?demo=outro', true)).toBe('')
  })
})

describe('initialDemoSelection', () => {
  it('seleciona a Capivara e a entrega ipe-delivery na carga inicial da demo ipe', () => {
    const selection = initialDemoSelection('ipe')
    expect(selection).toEqual({ agentId: 'ipe-agent-1', taskId: 'ipe-delivery' })

    const projected = projectEvents(createIpeEvents())
    const agent = projected.agents[selection.agentId!]
    const task = projected.tasks[selection.taskId!]
    expect(agent?.name).toBe('Capivara')
    expect(task?.assigneeId).toBe(selection.agentId)
  })

  it('preserva a seleção inicial dos demais modos de demonstração', () => {
    expect(initialDemoSelection('integracao')).toEqual({ agentId: 'ipe-agent-2', taskId: 'ipe-done-0' })
    expect(initialDemoSelection('t9-proposta')).toEqual({ agentId: 'maestro' })
    expect(initialDemoSelection('primeiro-uso')).toEqual({ agentId: '', taskId: '' })
    expect(initialDemoSelection('6')).toEqual({ taskId: 'demo-task-1' })
    expect(initialDemoSelection('12')).toEqual({ taskId: 'demo-task-1' })
    expect(initialDemoSelection('ocioso')).toEqual({})
  })
})
