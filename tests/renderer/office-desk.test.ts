import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Workspace } from '../../src/renderer/src/cerrado/Workspace'
import { spriteForPose } from '../../src/renderer/src/cerrado/cast'
import { FATIGUE_SLUMPED_MS, FATIGUE_TIRING_MS, collaborationVisits, deskFatigue, deskLine, requestBubbleText, deskScreen, forwardDesk, miranteWatch, oneLine, screenName, visibleBubble } from '../../src/renderer/src/cerrado/office-desk'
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

  it('mostra no balão o texto curto do tipo real do pedido, sem cortar frase', () => {
    expect(deskLine({ state: 'delivery_ready', reason: 'entrega pronta para sua aprovação', requestKind: 'delivery_approval' })).toBe('Revisar entrega')
    expect(deskLine({ state: 'delivery_ready', reason: 'entrega aprovada aguardando integração', requestKind: 'delivery_integration' })).toBe('Integrar entrega')
    expect(deskLine({ state: 'plan_pending', reason: 'plano proposto aguardando decisão', requestKind: 'plan' })).toBe('Revisar plano')
    // Sem o tipo, ou com um tipo que não combina com o estado, o balão segue com o motivo.
    expect(deskLine({ state: 'delivery_ready', reason: 'entrega pronta para sua aprovação' })).toBe('entrega pronta para sua aprovação')
    expect(deskLine({ state: 'plan_pending', reason: 'plano proposto', requestKind: 'delivery_approval' })).toBe('plano proposto')
    // Erros e bloqueios não ganham texto de revisão.
    expect(deskLine({ state: 'failed', reason: 'execução falhou', detail: 'npm test não passou', requestKind: 'failure' })).toBe('npm test não passou')
    expect(deskLine({ state: 'blocked', reason: 'sem login', requestKind: 'block' })).toBe('sem login')
    expect(deskLine({ state: 'no_signal', requestKind: 'plan' })).toBe('Sem sinal')
    expect(requestBubbleText('running', 'plan')).toBeUndefined()
    expect(requestBubbleText('failed', 'failure')).toBeUndefined()
    expect(requestBubbleText('plan_pending', undefined)).toBeUndefined()
    for (const text of ['Revisar entrega', 'Integrar entrega', 'Revisar plano']) expect(text.length).toBeLessThanOrEqual(16)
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

describe('cansaço, vigília e mesa da frente', () => {
  const at = (ms: number) => new Date(ms).toISOString()

  it('desacelera e depois verga antes dos dois minutos, e não cansa quem não está trabalhando', () => {
    const start = at(0)
    expect(deskFatigue({ state: 'running', lastSignalAt: start, now: FATIGUE_TIRING_MS - 1 })).toBeUndefined()
    expect(deskFatigue({ state: 'running', lastSignalAt: start, now: FATIGUE_TIRING_MS })).toBe('tiring')
    expect(deskFatigue({ state: 'reviewing', lastSignalAt: start, now: FATIGUE_SLUMPED_MS })).toBe('slumped')
    expect(deskFatigue({ state: 'no_signal', lastSignalAt: start, now: FATIGUE_SLUMPED_MS + 1 })).toBeUndefined()
    expect(deskFatigue({ state: 'running', now: FATIGUE_SLUMPED_MS })).toBeUndefined()
  })

  it('o sabiá vai a quem precisa de você e, sem isso, a quem está calado há mais tempo', () => {
    const quiet = { agentId: 'dev', state: 'running' as const, fatigue: 'slumped' as const, since: '2026-12-18T10:00:00.000Z' }
    const fresh = { agentId: 'outro', state: 'running' as const, since: '2026-12-18T10:05:00.000Z' }
    expect(miranteWatch([quiet, fresh])?.agentId).toBe('dev')
    const needy = { agentId: 'rev', state: 'needs_you' as const, since: '2026-12-18T10:04:00.000Z' }
    const older = { agentId: 'ana', state: 'failed' as const, since: '2026-12-18T09:00:00.000Z' }
    expect(miranteWatch([quiet, needy, older])).toEqual({ id: 'attention:ana', agentId: 'ana' })
    expect(forwardDesk([quiet, needy, older])).toBe('ana')
    expect(forwardDesk([{ agentId: 'maestro', state: 'needs_you', mirante: true, since: '2026-12-18T08:00:00.000Z' }, needy])).toBe('rev')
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
    expect(collaborationVisits(live, assignees)).toEqual([{ guestId: 'reviewer', hostId: 'dev', kind: 'review', phase: 'joined' }])

    const queued = projectOfficeScene({ agents: [dev, reviewer], tasks: [reviewTask], executions: [execution('run-review', reviewTask.id, reviewer.id, 'review', 'queued')] })
    expect(collaborationVisits(queued, assignees, new Map([['run-review', 'queued']]))).toEqual([{ guestId: 'reviewer', hostId: 'dev', kind: 'review', phase: 'waiting' }])
  })

  it('não visita a própria mesa', () => {
    const dev = agent('dev', 'developer', 'reviewing')
    const own = task('own', dev.id, 'in_review')
    const scene = projectOfficeScene({ agents: [dev], tasks: [own], executions: [execution('run-own', own.id, dev.id, 'review')] })
    expect(collaborationVisits(scene, new Map([[own.id, dev.id]]))).toEqual([])
  })
})

describe('sessão sobre a mesa', () => {
  it('abre a sessão de quem precisa de você e oferece longe, meio e perto', () => {
    const member = { agentId: 'dev', animal: 'capivara', sprite: spriteForPose('capivara', 'esperando'), mirante: false, seat: 1 }
    const html = renderToStaticMarkup(createElement(Workspace, {
      mode: 'office', demo: false, agents: [{ id: 'dev', name: 'Capivara', state: 'needs_you', reason: 'entrega pronta', line: 'entrega pronta', member, requests: [], since: '2026-12-18T09:00:00.000Z' }],
      selectedAgentId: 'dev', onSelectAgent: () => {}, onOpenSession: () => {}, onOpenOffice: () => {}, onDistance: () => {},
      requests: [], onOpenRequest: () => {}, nextRequestControl: null, timeline: [], files: [], terminal: null,
      projection: { agents: [], requests: [], board: [], awaitingIntegrationTaskIds: [], counters: { agents: 1, running: 0, reviewing: 0, awaitingYou: 1, blocked: 0 } },
      miranteMessages: [], draft: '', onDraft: () => {}, onSend: () => {}, canSend: false, busy: false, onMiranteSend: () => {}, onDrawer: () => {}, usage: []
    }))
    expect(html).toContain('data-distance="far"')
    expect(html).toContain('cz-desk-session')
    expect(html).toContain('>Longe<')
    expect(html).toContain('>Meio<')
    expect(html).toContain('>Perto<')
    expect(html).toContain('is-forward')
  })
})
