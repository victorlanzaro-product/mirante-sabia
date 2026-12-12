import { describe, expect, it } from 'vitest'
import { attentionAnnouncement } from '../../src/renderer/src/attention-announcements'

describe('Squad live attention announcements', () => {
  it('starts empty, announces newly needing agents, and never repeats existing entries', () => {
    const initial = attentionAnnouncement(null, [{ id: 'a', name: 'Agente A' }])
    expect(initial.text).toBe('')
    const changed = attentionAnnouncement(initial.ids, [{ id: 'a', name: 'Agente A' }, { id: 'b', name: 'Agente B' }])
    expect(changed.text).toBe('Agente B precisa de você.')
    expect(attentionAnnouncement(changed.ids, [{ id: 'a', name: 'Agente A' }, { id: 'b', name: 'Agente B' }]).text).toBe('')
  })
})
