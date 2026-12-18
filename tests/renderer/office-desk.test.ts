import { describe, expect, it } from 'vitest'
import { collaborationVisits, deskLine, deskScreen, oneLine, screenName, visibleBubble } from '../../src/renderer/src/cerrado/office-desk'
import { projectOfficeScene } from '../../src/renderer/src/office-scene-model'
import type { Agent, Execution, Task } from '../../src/shared/domain'

const agent = (id: string, role: Agent['role'] = 'developer', status: Agent['status'] = 'idle'): Agent => ({
  id, projectId: 'project-calculator', name: id.toUpperCase(), role, runtime: 'codex-cli', status
})

const task = (id: string, assigneeId: string, status: Task['status'] = 'in_progress'): Task => ({
  id, projectId: 'project-calculator', title: `Tarefa ${id}`, objective: 'Entregar', acceptanceCriteria: ['Passa'], dependencyIds: [],
  assigneeId, status, artifactIds: [], executionIds: [`run-${id}`], currentExecutionId: `run-${id}`,
  createdAt: '2026-08-27T10:00:00Z', updatedAt: '2026-08-27T10:01:00Z'
})

const execution = (id: string, taskId: string, agentId: string, kind: Execution['kind'], status: Execution['status'] = 'running'): Execution => ({
  id, projectId: 'project-calculator', taskId, agentId, kind, provider: 'codex-cli', status, attempt: 1
})

describe('frase e monitor da mesa', () => {
  it('troca o balão genérico pela frase do evento e corta o que não cabe', () => {
    expect(deskLine({ state: 'no_signal', reason: 'sem sinal do provider há 4 min' })).toBe('Sem sinal')
    expect(deskLine({ state: 'failed', reason: 'execução falhou', detail: 'npm test não passou' })).toBe('npm test não passou')
    expect(deskLine({ state: 'blocked', reason: 'bloqueado sem motivo registrado' })).toBe('bloqueado sem motivo registrado')
    expect(deskLine({ state: 'delivery_ready', reason: 'entrega pronta para sua aprovação' })).toBe('entrega pronta para sua aprovação')
    expect(deskLine({ state: 'needs_you', reason: 'entrega pronta', instruction: 'Priorize o caminho crítico.' })).toBe('Priorize o caminho crítico.')
    expect(deskLine({ state: 'running', instruction: 'Priorize o caminho crítico.' })).toBe('Priorize o caminho crítico.')
    expect(deskLine({ state: 'running' })).toBeUndefined()
    expect(deskLine({ state: 'idle', reason: 'ocioso' })).toBeUndefined()
    expect(oneLine('um texto longo demais para o balão da mesa do cerrado', 18)).toBe('um texto longo…')
  })

  it('põe no monitor só o nome do arquivo, e só enquanto há trabalho', () => {
    expect(screenName('/tmp/mirante/src/demo/calculadora.ts')).toBe('calculadora.ts')
    expect(screenName('npm test')).toBe('npm test')
    expect(screenName('   ')).toBeUndefined()
    expect(deskScreen('running', 'src/components/ListaEntregas.tsx')).toBe('ListaEntregas…')
    expect(deskScreen('reviewing', 'src/app.ts')).toBe('app.ts')
    expect(deskScreen('idle', 'src/app.ts')).toBeUndefined()
    expect(deskScreen('no_signal', 'src/app.ts')).toBeUndefined()
    expect(deskScreen('running')).toBeUndefined()
  })

  it('esconde o balão da mesa vazia quando o anfitrião está na mesma sala', () => {
    expect(visibleBubble('olhando o diff', true, true)).toBeUndefined()
    expect(visibleBubble('olhando o diff', true, false)).toBe('olhando o diff')
    expect(visibleBubble('Sem sinal', false, false)).toBe('Sem sinal')
  })
})

describe('visita na consulta e na revisão', () => {
  it('manda o revisor para a mesa do responsável só enquanto a revisão roda', () => {
    const dev = agent('dev', 'developer', 'waiting')
    const reviewer = agent('reviewer', 'reviewer', 'reviewing')
    const reviewTask = task('review', dev.id, 'in_review')
    const assignees = new Map([[reviewTask.id, dev.id]])
    const idle = projectOfficeScene({ agents: [dev, reviewer], tasks: [reviewTask], executions: [] })
    expect(collaborationVisits(idle, assignees)).toEqual([])

    const live = projectOfficeScene({ agents: [dev, reviewer], tasks: [reviewTask], executions: [execution('run-review', reviewTask.id, reviewer.id, 'review')] })
    expect(collaborationVisits(live, assignees)).toEqual([{ guestId: 'reviewer', hostId: 'dev', kind: 'review' }])
  })

  it('não visita a própria mesa', () => {
    const dev = agent('dev', 'developer', 'reviewing')
    const own = task('own', dev.id, 'in_review')
    const scene = projectOfficeScene({ agents: [dev], tasks: [own], executions: [execution('run-own', own.id, dev.id, 'review')] })
    expect(collaborationVisits(scene, new Map([[own.id, dev.id]]))).toEqual([])
  })
})
