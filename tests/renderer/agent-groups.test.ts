import { describe, expect, it } from 'vitest'
import { agentGroups, boardNumbers } from '../../src/renderer/src/agent-groups-model'
import { STAGE_NAMES } from '../../src/renderer/src/stage-names'
import type { UiState } from '../../src/renderer/src/ui/state-meta'

const makeAgent = (id: string, state: UiState) => ({ id, state, requests: [] })

describe('grupos de agentes e nomes de etapa', () => {
  it('agrupa todos os estados na ordem fixa e conserva a ordem dos agentes', () => {
    expect(agentGroups([
      makeAgent('idle-1', 'idle'),
      makeAgent('review-1', 'reviewing'),
      makeAgent('need-1', 'needs_you'),
      makeAgent('run-1', 'running'),
      makeAgent('need-2', 'delivery_ready'),
      makeAgent('parked-2', 'failed'),
      makeAgent('need-3', 'plan_pending'),
      makeAgent('parked-3', 'no_signal'),
      makeAgent('parked-4', 'unknown'),
      makeAgent('parked-5', 'blocked')
    ])).toEqual([
      { id: 'needs_you', title: STAGE_NAMES.needsYou, agentIds: ['need-1', 'need-2', 'need-3'] },
      { id: 'running', title: STAGE_NAMES.doing, agentIds: ['run-1'] },
      { id: 'reviewing', title: STAGE_NAMES.review, agentIds: ['review-1'] },
      { id: 'parked', title: 'Parados', agentIds: ['idle-1', 'parked-2', 'parked-3', 'parked-4', 'parked-5'] }
    ])
  })

  it('omite grupos vazios e devolve vazio sem agentes', () => {
    expect(agentGroups([makeAgent('run-1', 'running')])).toEqual([
      { id: 'running', title: STAGE_NAMES.doing, agentIds: ['run-1'] }
    ])
    expect(agentGroups([])).toEqual([])
  })

  it('mantém as cinco etapas e coloca os contadores correspondentes em cada uma', () => {
    expect(STAGE_NAMES).toEqual({
      queue: 'Na fila',
      doing: 'Trabalhando',
      review: 'Revisando',
      needsYou: 'Esperando você',
      done: 'Entregue'
    })
    expect(boardNumbers({ queued: 2, running: 3, reviewing: 4, awaitingYou: 5, done: 6 })).toEqual([
      { id: 'queue', label: STAGE_NAMES.queue, count: 2 },
      { id: 'doing', label: STAGE_NAMES.doing, count: 3 },
      { id: 'review', label: STAGE_NAMES.review, count: 4 },
      { id: 'needsYou', label: STAGE_NAMES.needsYou, count: 5 },
      { id: 'done', label: STAGE_NAMES.done, count: 6 }
    ])
  })
})
