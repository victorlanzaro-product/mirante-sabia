import { describe, expect, it } from 'vitest'
import { JsonlParser } from '../../src/runtimes/codex/jsonl-parser'

describe('JsonlParser', () => {
  it('handles split chunks, multiple lines and CRLF', () => {
    const parser = new JsonlParser()
    expect(parser.push('{"type":"thread.started"')) .toEqual([])
    expect(parser.push(',"thread_id":"t1"}\r\n{"type":"turn.started"}\n')).toEqual([
      { raw: '{"type":"thread.started","thread_id":"t1"}', value: { type: 'thread.started', thread_id: 't1' } },
      { raw: '{"type":"turn.started"}', value: { type: 'turn.started' } },
    ])
  })

  it('reports malformed JSON and flushes a final unterminated line', () => {
    const parser = new JsonlParser()
    expect(parser.push('{invalid}\n')).toEqual([{ raw: '{invalid}', error: expect.any(String) }])
    expect(parser.push('{"type":"done"}')).toEqual([])
    expect(parser.flush()).toEqual([{ raw: '{"type":"done"}', value: { type: 'done' } }])
  })

  it('bounds oversized lines and resumes at the next line', () => {
    const parser = new JsonlParser({ maxLineBytes: 8 })
    expect(parser.push('123456789\n')).toEqual([{ raw: '123456789', error: 'JSONL line exceeds 8 bytes' }])
    expect(parser.push('{"ok":1}\n')).toEqual([{ raw: '{"ok":1}', value: { ok: 1 } }])
  })
})
