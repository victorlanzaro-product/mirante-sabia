import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_APP_PREFERENCES } from '../../../src/renderer/src/app-preferences'
import { OperatorSessionProvider, type OperatorSessionValue, type SettingsSessionData } from '../../../src/renderer/src/operator-session'
import { SettingsPage } from '../../../src/renderer/src/SettingsPage'
import type { SettingsSectionId } from '../../../src/renderer/src/settings-model'

export const noop = () => {}

/** Projeto fictício e completo para renderizar qualquer seção de Configurações nos testes. */
export const settingsData = (overrides: Partial<SettingsSessionData> = {}): SettingsSessionData => ({
  project: {
    id: 'proj-ficticio',
    name: 'Projeto Fictício',
    goal: 'Validar a nova tela de configurações',
    status: 'active',
    createdAt: '2026-12-17T10:00:00.000Z',
    workspacePath: '/demo/ficticio',
    badgeColor: 'violet',
    shortCode: 'PF',
    instructions: 'Manter cobertura de testes.'
  },
  workspacePath: '/demo/ficticio',
  projectInspection: {
    workspacePath: '/demo/ficticio',
    hasGit: true,
    branch: 'feat/configuracoes',
    localChangesCount: 2,
    suggestedVerificationCommand: 'npm test'
  },
  agents: [
    { id: 'maestro', projectId: 'proj-ficticio', name: 'Mirante', role: 'maestro', runtime: 'codex-cli', status: 'idle' },
    { id: 'dev', projectId: 'proj-ficticio', name: 'Dev', role: 'developer', runtime: 'claude-code', model: 'sonnet', status: 'idle', mission: 'Implementar com testes.' },
    { id: 'reviewer', projectId: 'proj-ficticio', name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle' },
    { id: 'human', projectId: 'proj-ficticio', name: 'Você', role: 'human', runtime: 'human', status: 'waiting' }
  ],
  connections: [
    { id: 'review-route:dev', projectId: 'proj-ficticio', sourceId: 'dev', targetId: 'reviewer', kind: 'reviews' }
  ],
  activeAgentIds: [],
  runtimeProviders: [
    { provider: 'codex-cli', available: true, version: '0.1.0' },
    { provider: 'claude-code', available: true, version: '1.0.0' }
  ],
  toolDetections: [
    { provider: 'codex-cli', state: 'ready', version: '0.1.0', checkedAt: '2026-12-17T10:00:00.000Z', nextAction: 'Pronto.' },
    { provider: 'claude-code', state: 'ready', version: '1.0.0', checkedAt: '2026-12-17T10:00:00.000Z', nextAction: 'Pronto.' }
  ],
  declaredToolProfiles: { 'codex-cli': 'codex-personal' },
  checkingTools: false,
  toolsError: null,
  policy: {
    id: 'policy:proj-ficticio',
    projectId: 'proj-ficticio',
    rules: { planning: 'allow', consultation: 'allow', implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' },
    limits: { timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 },
    updatedAt: '2026-12-17T10:00:00.000Z'
  },
  policyDecisions: [
    { id: 'dec-1', projectId: 'proj-ficticio', action: 'implementation', effect: 'ask', allowed: true, actorId: 'human', reason: 'Confirmado explicitamente pelo operador.', occurredAt: '2026-12-17T10:05:00.000Z' }
  ],
  eventsCount: 42,
  executionsCount: 5,
  connectionsCount: 3,
  specialistsCount: 2,
  exportStatus: null,
  worktreeSettings: { worktreeRoot: '~/mirante/tarefas', hasGit: true, includeEntries: ['.env', '.env.local'], removableCount: 2 },
  appPreferences: { ...DEFAULT_APP_PREFERENCES },
  notificationPreferences: { enabled: true, showBadge: true, mutedProjectIds: [] },
  onSaveProject: noop,
  onChooseWorkspace: noop,
  onSaveAgent: noop,
  onOpenAgentCreator: noop,
  onSetReviewRoute: noop,
  onApplyRolePreset: noop,
  onSaveVerificationCommand: noop,
  onSaveWorktreeInclude: noop,
  onListWorkFolders: async () => [],
  onRemoveWorkFolder: async () => {},
  onImportProjectProfile: noop,
  onSavePolicy: noop,
  onUpdateAppPreferences: noop,
  onResetAppPreferences: noop,
  onUpdateNotificationPreferences: noop,
  onRecheckTools: noop,
  onDeclarePersonalProfile: noop,
  ...overrides
})

export const settingsSession = (overrides: Partial<OperatorSessionValue> = {}, settingsOverrides?: Partial<SettingsSessionData>) => ({
  busy: false, launchError: null, clearLaunchError: noop, projectName: 'Projeto Fictício', projectGoal: '', tasks: [], selectedTaskId: '',
  setSelectedTaskId: noop, navigate: noop, openSettings: noop, recoveryPanel: null, mirantePanel: null, miranteChat: null, taskForm: null,
  projectConfiguration: null, policyConfiguration: null, operationsBoard: null, activityTimeline: null, settingsSummary: null,
  settings: settingsData(settingsOverrides),
  showTaskForm: false, showPolicy: false, openPolicy: noop, openProjectForm: noop, exportAudit: noop, toggleTaskForm: noop, ...overrides
}) as OperatorSessionValue

export const renderSettings = (value: OperatorSessionValue, initialSection?: SettingsSectionId) =>
  renderToStaticMarkup(createElement(OperatorSessionProvider, { value }, createElement(SettingsPage, { initialSection })))
