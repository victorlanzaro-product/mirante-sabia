import { describe, expect, it } from 'vitest'
import { parseReviewDecision } from '../../src/main/review-service'

describe('parseReviewDecision', () => {
  it('accepts a structured approval from the reviewer', () => {
    expect(parseReviewDecision('{"approved":true,"notes":"Critérios atendidos."}', 'sem saída')).toEqual({
      approved: true,
      notes: 'Critérios atendidos.'
    })
  })

  it('finds the decision even when the reviewer wraps it in prose', () => {
    const decision = parseReviewDecision('Analisei tudo.\n{"approved":false,"notes":"Faltam testes."}\nFim.', 'sem saída')

    expect(decision).toEqual({ approved: false, notes: 'Faltam testes.' })
  })

  it.each([
    ['saída vazia', ''],
    ['sem JSON', 'Ficou bom, pode aprovar.'],
    ['JSON quebrado', '{"approved":true,"notes":'],
    ['approved não booleano', '{"approved":"true","notes":"ok"}'],
    ['approved ausente', '{"notes":"ok"}'],
    ['notas vazias', '{"approved":true,"notes":"   "}']
  ])('reprova quando a decisão não é inequívoca: %s', (_scenario, message) => {
    const decision = parseReviewDecision(message, 'contexto da falha')

    // A regra que protege o gate: na duvida, reprova. Aprovar por engano
    // integraria codigo que ninguem revisou.
    expect(decision.approved).toBe(false)
    expect(decision.notes).toContain('contexto da falha')
  })

  it('truncates a runaway justification instead of pushing it whole into the event log', () => {
    const decision = parseReviewDecision(JSON.stringify({ approved: true, notes: 'x'.repeat(20_000) }), 'sem saída')

    expect(decision.approved).toBe(true)
    expect(decision.notes.length).toBeLessThan(9_000)
    expect(decision.notes.endsWith('…')).toBe(true)
  })
})
