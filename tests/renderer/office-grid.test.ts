import { describe, expect, it } from 'vitest'
import { DESK_H, DESK_W, layoutOffice, type OfficeBand } from '../../src/renderer/src/office-grid'

const rect = (d: { x: number; y: number }) => ({ x: d.x, y: d.y, w: DESK_W, h: DESK_H })
const overlap = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const LIMITS = [1, 4, 5, 8, 12, 13, 24, 25, 50, 60]

describe('planta procedural do Escritório', () => {
  it.each(LIMITS)('%i mesas: sem sobreposição, tudo inteiro e dentro dos limites', (n) => {
    const { desks, bounds, maestroPost } = layoutOffice(n)
    expect(desks).toHaveLength(n)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) expect(overlap(rect(desks[i]), rect(desks[j]))).toBe(false)
      const d = desks[i]
      for (const v of [d.x, d.y, d.island, d.wing]) expect(Number.isInteger(v)).toBe(true)
      expect(d.x + DESK_W).toBeLessThanOrEqual(bounds.w)
      expect(d.y + DESK_H).toBeLessThanOrEqual(bounds.h)
      expect(overlap(rect(maestroPost), rect(d))).toBe(false)
    }
    expect(Number.isInteger(bounds.w) && Number.isInteger(bounds.h)).toBe(true)
    expect(maestroPost.x + DESK_W).toBeLessThanOrEqual(bounds.w)
    expect(maestroPost.y + DESK_H).toBeLessThanOrEqual(bounds.h)
  })
  it('Maestro fica acima de toda a grade', () => {
    const { desks, maestroPost } = layoutOffice(60)
    expect(Math.min(...desks.map((d) => d.y))).toBeGreaterThanOrEqual(maestroPost.y + DESK_H)
  })
  it('faixas e minimapa nos limites', () => {
    const band = (n: number): [OfficeBand, boolean] => { const l = layoutOffice(n); return [l.band, l.needsMinimap] }
    expect([1, 4].map(band)).toEqual([['ilha-1', false], ['ilha-1', false]])
    expect([5, 8].map(band)).toEqual([['ilhas-2', false], ['ilhas-2', false]])
    expect(band(12)).toEqual(['ilhas-3', false])
    expect([13, 24].map(band)).toEqual([['duas-alas', false], ['duas-alas', false]])
    expect([25, 50].map(band)).toEqual([['alas', true], ['alas', true]])
    expect(band(60)).toEqual(['panoramica', true])
  })
  it('duas-alas usa a segunda ala', () => {
    expect(new Set(layoutOffice(13).desks.map((d) => d.wing))).toEqual(new Set([0, 1]))
    expect(new Set(layoutOffice(12).desks.map((d) => d.wing))).toEqual(new Set([0]))
  })
  it('só acrescenta: N+1 mantém as N posições, inclusive ao trocar de faixa', () => {
    for (let n = 1; n < 70; n++) {
      const a = layoutOffice(n)
      const b = layoutOffice(n + 1)
      expect(b.desks.slice(0, n)).toEqual(a.desks)
      expect(b.maestroPost).toEqual(a.maestroPost)
      expect(b.bounds.w).toBeGreaterThanOrEqual(a.bounds.w)
      expect(b.bounds.h).toBeGreaterThanOrEqual(a.bounds.h)
    }
  })
  it('ordem relativa mantida: seat = índice e a ilha nunca regride', () => {
    const { desks } = layoutOffice(60)
    desks.forEach((d, i) => { expect(d.seat).toBe(i); if (i) expect(d.island).toBeGreaterThanOrEqual(desks[i - 1].island) })
  })
  it('zero, negativo e não finito não quebram', () => {
    for (const n of [0, -3, NaN, Infinity]) expect(layoutOffice(n).desks).toEqual([])
  })
  it('bounds por faixa (documentados)', () => {
    const w = (n: number) => `${layoutOffice(n).bounds.w}x${layoutOffice(n).bounds.h}`
    expect(LIMITS.map(w)).toEqual(['160x216', '160x216', '304x216', '304x216', '448x216', '608x216', '896x216', '896x360', '896x504', '896x504'])
  })
})
