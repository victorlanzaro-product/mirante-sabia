import { expect, it } from 'vitest'
import { autoPlanGoal } from '../../src/renderer/src/auto-plan-model'

const at = Date.parse('2026-12-24T10:00:00.000Z')
const input = {
  sent: { projectId: 'p', at }, projectId: 'p', prepared: true, planOpen: false,
  reply: { occurredAt: '2026-12-24T10:00:05.000Z', actions: [{ type: 'propose_plan' as const, goal: 'Criar login' }] }
}

it('a resposta a um pedido recém-enviado vira plano', () => {
  expect(autoPlanGoal(input)).toBe('Criar login')
})

it('não dispara com resposta antiga, outro projeto, plano aberto, projeto não preparado ou resposta que falhou', () => {
  expect(autoPlanGoal({ ...input, sent: undefined })).toBeUndefined()
  expect(autoPlanGoal({ ...input, reply: { ...input.reply, occurredAt: '2026-12-24T09:59:59.000Z' } })).toBeUndefined()
  expect(autoPlanGoal({ ...input, projectId: 'outro' })).toBeUndefined()
  expect(autoPlanGoal({ ...input, planOpen: true })).toBeUndefined()
  expect(autoPlanGoal({ ...input, prepared: false })).toBeUndefined()
  expect(autoPlanGoal({ ...input, reply: { ...input.reply, outcome: 'stopped' } })).toBeUndefined()
})

it('pedido pequeno deixa a pessoa escolher', () => {
  expect(autoPlanGoal({ ...input, reply: { ...input.reply, actions: [{ type: 'quick_task', goal: 'Corrigir texto' }, ...input.reply.actions] } })).toBeUndefined()
  expect(autoPlanGoal({ ...input, reply: { ...input.reply, actions: [] } })).toBeUndefined()
})
