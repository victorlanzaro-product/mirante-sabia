import { describe, expect, it } from 'vitest'
import { nextOfficeAgentIndex, officeCommandFromKeyboardEvent, officeCommandFromShortcut } from '../../src/renderer/src/office-interactions'

describe('Office keyboard interactions', () => {
  it('wraps focus through the full agent roster in both directions', () => {
    expect(nextOfficeAgentIndex(0, -1, 6)).toBe(5)
    expect(nextOfficeAgentIndex(5, 1, 6)).toBe(0)
    expect(nextOfficeAgentIndex(2, 1, 6)).toBe(3)
    expect(nextOfficeAgentIndex(0, 1, 0)).toBe(-1)
  })

  it('maps contextual command shortcuts to the same command vocabulary as the model', () => {
    expect(officeCommandFromShortcut('I')).toBe('inspect')
    expect(officeCommandFromShortcut('m')).toBe('send_instruction')
    expect(officeCommandFromShortcut('A')).toBe('assign_task')
    expect(officeCommandFromShortcut('c')).toBe('consult_agent')
    expect(officeCommandFromShortcut('x')).toBeUndefined()
  })

  it('ignores office shortcuts while the operator is typing in a field', () => {
    expect(officeCommandFromKeyboardEvent('i', 'TEXTAREA')).toBeUndefined()
    expect(officeCommandFromKeyboardEvent('i', 'BUTTON')).toBe('inspect')
  })
})
