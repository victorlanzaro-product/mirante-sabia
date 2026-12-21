import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createProgramStatusScanner, PROGRAM_STATUS_QUERY_REPLY, signalFromProgramStatus } from '../../src/main/terminal/program-status'

const fixture = readFileSync(new URL('../fixtures/terminal-status/codex-osc.txt', import.meta.url), 'utf8').replaceAll('\\u001b', '\u001b').replaceAll('\\u0007', '\u0007').replaceAll('\\\\', '\\')

describe('estado OSC 7501 simulado do Codex', () => {
  it('remonta sequência dividida e descarta texto além de state/kind', () => {
    const scanner = createProgramStatusScanner()
    const cut = fixture.indexOf('state=working') + 7
    const events = [...scanner.push(fixture.slice(0, cut)), ...scanner.push(fixture.slice(cut))]
    expect(events).toEqual([
      { type: 'report', state: 'working' },
      { type: 'report', state: 'blocked', kind: 'permission' },
      { type: 'report', state: 'done' }
    ])
    expect(JSON.stringify(events)).not.toMatch(/prompt secreto|segredo fictício/)
  })

  it('reconhece a sonda e mapeia estados para a lista de sessões', () => {
    const scanner = createProgramStatusScanner()
    expect(scanner.push('\u001b]7501;?\u001b\\')).toEqual([{ type: 'query' }])
    expect(PROGRAM_STATUS_QUERY_REPLY).toBe('\u001b]7501;?=states=idle,working,blocked,done,error:kinds=permission,question,auth\u001b\\')
    expect(signalFromProgramStatus({ state: 'working' }, () => '2026-12-21T12:00:00.000Z')).toEqual({ state: 'working', at: '2026-12-21T12:00:00.000Z' })
    expect(signalFromProgramStatus({ state: 'blocked', kind: 'question' }, () => '2026-12-21T12:00:00.000Z')).toEqual({ state: 'waiting', kind: 'question', at: '2026-12-21T12:00:00.000Z' })
    expect(signalFromProgramStatus({ state: 'clear' }, () => '2026-12-21T12:00:00.000Z')).toBeUndefined()
  })

  it('descarta sequência acima de 4096 bytes e continua no próximo OSC', () => {
    const scanner = createProgramStatusScanner()
    expect(scanner.push('\u001b]7501;state=working:msg=' + 'x'.repeat(5000) + '\u0007')).toEqual([])
    expect(scanner.push('\u001b]7501;state=done\u0007')).toEqual([{ type: 'report', state: 'done' }])
  })

  it('reconhece o terminador partido logo depois de estourar o limite', () => {
    const scanner = createProgramStatusScanner()
    expect(scanner.push('\u001b]7501;state=working:msg=' + 'x'.repeat(5000) + '\u001b')).toEqual([])
    expect(scanner.push('\\\u001b]7501;state=done\u0007')).toEqual([{ type: 'report', state: 'done' }])
  })

  it('mede os 4096 bytes da sequência completa, incluindo prefixo e terminador', () => {
    const scanner = createProgramStatusScanner()
    const prefix = '\u001b]7501;'
    const body = 'state=working:msg=' + 'x'.repeat(4089 - 'state=working:msg='.length)
    expect(Buffer.byteLength(prefix + body + '\u0007')).toBe(4097)
    expect(scanner.push(prefix + body + '\u0007')).toEqual([])
  })

  it('remonta sinais em três pedaços e preserva sinais válidos depois de um OSC longo fragmentado', () => {
    const scanner = createProgramStatusScanner()
    expect(scanner.push('texto normal\u001b]7501;state=')).toEqual([])
    expect(scanner.push('work')).toEqual([])
    expect(scanner.push('ing\u0007depois')).toEqual([{ type: 'report', state: 'working' }])
    expect(scanner.push('\u001b]7501;state=working:msg=' + 'x'.repeat(5000))).toEqual([])
    expect(scanner.push('\u001b')).toEqual([])
    expect(scanner.push('\\\u001b]7501;state=done\u0007')).toEqual([{ type: 'report', state: 'done' }])
  })
})
