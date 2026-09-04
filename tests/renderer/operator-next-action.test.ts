import { describe, expect, it } from 'vitest'
import { nextOperatorAction } from '../../src/renderer/src/operator-next-action'

const base = {
  hasBridge: true,
  demoMode: false,
  codexAvailable: true as boolean | undefined,
  workspaceReady: true,
  taskCount: 1,
  focusedTaskStatus: 'queued' as string | undefined
}

describe('nextOperatorAction', () => {
  it('tells the web preview it cannot run the squad', () => {
    expect(nextOperatorAction({ ...base, hasBridge: false }).kind).toBe('web_preview')
  })

  it('asks for Codex when the probe failed', () => {
    expect(nextOperatorAction({ ...base, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined, codexAvailable: false }).kind).toBe('install_codex')
  })

  it('skips the Codex probe while it is still loading', () => {
    expect(nextOperatorAction({ ...base, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined, codexAvailable: undefined }).kind).toBe('choose_workspace')
  })

  it('asks for a workspace before a mission', () => {
    expect(nextOperatorAction({ ...base, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined }).kind).toBe('choose_workspace')
  })

  it('asks for a mission when the roster is empty of tasks', () => {
    expect(nextOperatorAction({ ...base, taskCount: 0, focusedTaskStatus: undefined }).kind).toBe('create_mission')
  })

  it('starts Dev when a queued task exists', () => {
    expect(nextOperatorAction(base).kind).toBe('start_dev')
  })

  it('watches the squad once work is in flight', () => {
    expect(nextOperatorAction({ ...base, focusedTaskStatus: 'in_progress' }).kind).toBe('watch_squad')
  })

  it('does not treat the visual demo as a setup wizard', () => {
    expect(nextOperatorAction({ ...base, hasBridge: false, demoMode: true, workspaceReady: false, taskCount: 5 }).kind).toBe('watch_squad')
  })
})
