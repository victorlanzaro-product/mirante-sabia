import type { WaitingKind } from '../../shared/domain'

// Adapted from the OSC 7501 protocol and scanner in Lovecast's Orca (MIT), commit
// 934270b5e7e6bba8aeb32f9ec92b47cc63bf6016. The actual CLI behavior remains to be checked on Mac.
const PREFIX = '\u001b]7501;'
const MAX_BYTES = 4096
export const PROGRAM_STATUS_QUERY_REPLY = `${PREFIX}?=states=idle,working,blocked,done,error:kinds=permission,question,auth\u001b\\`
export type ProgramStatusEvent = { type: 'query' } | { type: 'report'; state: string; kind?: WaitingKind }

export function createProgramStatusScanner() {
  let buffer = ''
  let dropping = false
  let dropEscape = false
  function push(chunk: string): ProgramStatusEvent[] {
    const events: ProgramStatusEvent[] = []
    if (dropping) {
      let end = -1
      for (let index = 0; index < chunk.length; index++) {
        const char = chunk[index]
        if (char === '\u0007' || (dropEscape && char === '\\')) { dropping = false; dropEscape = false; end = index + 1; break }
        dropEscape = char === '\u001b'
      }
      if (!dropping) return [...events, ...push(chunk.slice(end))]
      return events
    }
    buffer += chunk
    while (buffer) {
      const start = buffer.indexOf(PREFIX)
      if (start < 0) { buffer = buffer.slice(-PREFIX.length + 1); break }
      if (start > 0) buffer = buffer.slice(start)
      const bodyStart = PREFIX.length
      const bel = buffer.indexOf('\u0007', bodyStart)
      const st = buffer.indexOf('\u001b\\', bodyStart)
      const end = bel < 0 ? st : st < 0 ? bel : Math.min(bel, st)
      if (end < 0) {
        if (Buffer.byteLength(buffer) > MAX_BYTES) { dropEscape = buffer.endsWith('\u001b'); buffer = ''; dropping = true }
        break
      }
      const terminatorLength = end === bel ? 1 : 2
      const sequenceBytes = Buffer.byteLength(buffer.slice(0, end + terminatorLength))
      const body = buffer.slice(bodyStart, end)
      buffer = buffer.slice(end + terminatorLength)
      if (sequenceBytes > MAX_BYTES) continue
      if (body === '?') { events.push({ type: 'query' }); continue }
      let state: string | undefined
      let kind: WaitingKind | undefined
      for (const part of body.split(':')) {
        const separator = part.indexOf('=')
        if (separator < 1) continue
        const key = part.slice(0, separator)
        const value = part.slice(separator + 1)
        if (key === 'state') state = value
        else if (key === 'kind' && ['permission', 'question', 'auth'].includes(value)) kind = value as WaitingKind
      }
      if (state && ['idle', 'working', 'blocked', 'done', 'error', 'clear'].includes(state)) events.push({ type: 'report', state, ...(state === 'blocked' && kind ? { kind } : {}) })
    }
    return events
  }
  return { push }
}

export function signalFromProgramStatus(report: { state: string; kind?: WaitingKind }, now: () => string): { state: 'working' | 'waiting' | 'turn_done'; kind?: WaitingKind; at: string } | undefined {
  if (report.state === 'working') return { state: 'working', at: now() }
  if (report.state === 'blocked') return { state: 'waiting', ...(report.kind ? { kind: report.kind } : {}), at: now() }
  if (['done', 'idle', 'error'].includes(report.state)) return { state: 'turn_done', at: now() }
  return undefined
}
