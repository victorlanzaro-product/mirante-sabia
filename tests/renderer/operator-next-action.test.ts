import { describe, expect, it } from 'vitest'
import { nextOperatorAction, resolveOperatorActionRow, type NextOperatorAction } from '../../src/renderer/src/operator-next-action'

const base = {
  hasBridge: true,
  demoMode: false,
  codexAvailable: true as boolean | undefined,
  usedProviders: ['codex-cli'] as Array<'codex-cli' | 'claude-code' | 'cursor-agent'>,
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

  it('uses Codex as the provider default when the squad is empty', () => {
    expect(nextOperatorAction({ ...base, usedProviders: [], codexAvailable: false, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined }).label).toBe('Codex CLI não encontrado')
  })

  it('does not ask to install Codex when the squad only uses Claude', () => {
    expect(nextOperatorAction({ ...base, usedProviders: ['claude-code'], codexAvailable: false, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined }).kind).toBe('choose_workspace')
  })

  it('shows Claude setup when the only configured provider is unavailable', () => {
    const action = nextOperatorAction({ ...base, usedProviders: ['claude-code'], claudeAvailable: false, codexAvailable: true, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined })
    expect(action).toMatchObject({ kind: 'install_codex', label: 'Claude Code não encontrado' })
  })

  it('shows Cursor setup when the only configured provider is unavailable', () => {
    const action = nextOperatorAction({ ...base, usedProviders: ['cursor-agent'], cursorAvailable: false, workspaceReady: false, taskCount: 0, focusedTaskStatus: undefined })
    expect(action).toMatchObject({ kind: 'install_codex', label: 'Cursor CLI não encontrado', detail: expect.stringContaining('Cursor') })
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

  it('does not say the squad runs alone while a ready task waits for the human', () => {
    const action = nextOperatorAction({ ...base, focusedTaskStatus: 'in_progress', awaitingStartCount: 1 })
    expect(action.kind).toBe('start_dev')
    expect(action.detail).not.toMatch(/sozinho/)
  })

  it('keeps watching when no ready task waits for approval', () => {
    expect(nextOperatorAction({ ...base, focusedTaskStatus: 'in_progress', awaitingStartCount: 0 }).kind).toBe('watch_squad')
  })

  it('does not treat the visual demo as a setup wizard', () => {
    expect(nextOperatorAction({ ...base, hasBridge: false, demoMode: true, workspaceReady: false, taskCount: 5 }).kind).toBe('watch_squad')
  })
})

describe('resolveOperatorActionRow', () => {
  const state = { busy: false, planning: false, workspaceReady: true }
  const action = (kind: NextOperatorAction['kind'], primaryCta?: NextOperatorAction['primaryCta']): NextOperatorAction => ({
    kind,
    label: '',
    detail: '',
    primaryCta
  })

  it.each([
    ['web_preview', undefined, 'Planejar missão', true, 'Nova tarefa', true],
    ['install_codex', 'open_settings', 'Ver Configurações', false, 'Escolher workspace', false],
    ['choose_workspace', 'choose_workspace', 'Escolher workspace', false, 'Nova tarefa', true],
    ['create_mission', 'open_planner', 'Planejar missão', false, 'Nova tarefa', false],
    ['start_dev', 'start_dev', 'Executar Dev', false, 'Planejar missão', false],
    ['watch_squad', undefined, 'Planejar missão', false, 'Nova tarefa', false]
  ] as const)('%s resolves its exact action row', (kind, primaryCta, primaryLabel, primaryDisabled, secondaryLabel, secondaryDisabled) => {
    const row = resolveOperatorActionRow(action(kind, primaryCta), state)
    expect(row).toEqual({
      primary: { label: primaryLabel, disabled: primaryDisabled },
      secondary: { label: secondaryLabel, disabled: secondaryDisabled }
    })
  })

  it.each([
    { busy: true, planning: false, workspaceReady: true },
    { busy: false, planning: true, workspaceReady: true },
    { busy: false, planning: false, workspaceReady: false }
  ])('disables planner for every blocking state', (blockingState) => {
    const row = resolveOperatorActionRow(action('create_mission', 'open_planner'), blockingState)
    expect(row.primary.disabled).toBe(true)
  })

  it('keeps the web preview planner disabled even with a ready workspace', () => {
    const row = resolveOperatorActionRow(action('web_preview'), state)
    expect(row.primary.disabled).toBe(true)
  })

  it('uses the same planner guards for the start-dev secondary action', () => {
    const row = resolveOperatorActionRow(action('start_dev', 'start_dev'), { ...state, planning: true })
    expect(row.secondary.disabled).toBe(true)
  })
})
