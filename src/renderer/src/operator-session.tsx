import { createContext, useContext, type ReactNode } from 'react'
import type { Agent, Connection, PolicyAction, PolicyConfig, PolicyDecision, PolicyEffect, Project, ProviderId, ResourceLimits } from '../../shared/domain'
import type { ConfigureAgentInput, ConfigureProjectInput, CreateAgentInput, NotificationPreferences, ProjectInspection, WorkFolder, WorktreeSettingsInfo } from '../../shared/bridge'
import type { ConnectableProvider, ToolDetection, ToolProvider } from '../../shared/tool-detection'
import type { AppPreferences } from './app-preferences'
import type { ProfileImportConfirmation, ProjectConfigProfile } from './settings-model'
import type { AppView } from './app-views'
import type { DeleteHistoryResult, OpenReportResult, PreparedReport, PrepareReportInput } from '../../shared/privacy'

export type { AppView }

export interface PrivacyActions {
  /** Entregas em pasta própria que ainda não entraram no projeto. */
  pendingDeliveries: number
  deleteHistory(): Promise<DeleteHistoryResult>
  oldCopies(): Promise<string[]>
  openDataFolder(): Promise<void>
  openRules(provider: ToolProvider): Promise<void>
  prepareReport(input: PrepareReportInput): Promise<PreparedReport>
  openReport(id: string): Promise<OpenReportResult>
}

export interface SettingsSessionData {
  project?: Project
  workspacePath?: string
  projectInspection: ProjectInspection | null
  agents: readonly Agent[]
  connections: readonly Connection[]
  activeAgentIds: readonly string[]
  runtimeProviders: ReadonlyArray<{ provider: ProviderId; available: boolean; version?: string; error?: string }>
  toolDetections: readonly ToolDetection[] | null
  /** Há chave salva: a opção OpenAI compatível pode aparecer em Modelos por tipo de trabalho. */
  apiKeyConfigured?: boolean
  declaredToolProfiles: Partial<Record<ConnectableProvider, string>>
  checkingTools: boolean
  toolsError: string | null
  policy?: PolicyConfig
  policyDecisions: readonly PolicyDecision[]
  eventsCount: number
  executionsCount: number
  connectionsCount: number
  specialistsCount: number
  exportStatus: string | null
  worktreeSettings: WorktreeSettingsInfo | null
  appPreferences: AppPreferences
  notificationPreferences: NotificationPreferences
  onRemoveCommand?: (command: string) => void
  onSaveModels?: (models: NonNullable<Project['models']>) => void
  onSaveProject: (input: ConfigureProjectInput) => void
  onChooseWorkspace: () => void
  onSaveAgent: (input: ConfigureAgentInput) => void
  /** Abre a gaveta de criação de agente (a mesma do Escritório e do Mirante). */
  onOpenAgentCreator: () => void
  onSetReviewRoute: (developerId: string, reviewerId: string) => void
  onApplyRolePreset: (changes: Array<{ agentId: string; provider: ToolProvider; model: undefined }>) => void
  onSaveVerificationCommand: (command: string) => void
  onSaveWorktreeInclude: (entries: string[]) => void
  onListWorkFolders: (projectId?: string) => Promise<WorkFolder[]>
  onRemoveWorkFolder: (input: { projectId?: string; executionId: string; confirmed: true; expectedUnsavedCount: number; expectedConfirmationToken: string }) => Promise<void>
  onImportProjectProfile: (profile: ProjectConfigProfile, confirmation: ProfileImportConfirmation) => void
  onSavePolicy: (rules: Record<PolicyAction, PolicyEffect>, limits: ResourceLimits) => void
  onUpdateAppPreferences: (patch: Partial<AppPreferences>) => void
  onResetAppPreferences: () => void
  onUpdateNotificationPreferences: (patch: Partial<NotificationPreferences>) => void
  onRecheckTools: () => void
  /** Reabre a apresentação do primeiro uso, sem mudar o projeto. */
  onReviewOnboarding?: () => void
  onDeclarePersonalProfile: (provider: ToolProvider) => void
  /** Ausente na web e na demonstração: não há histórico gravado nem app para abrir o navegador. */
  privacy?: PrivacyActions
}

export interface OperatorSessionValue {
  busy: boolean
  launchError: string | null
  clearLaunchError: () => void
  projectName: string
  projectGoal: string
  tasks: Array<{ id: string; title: string; status: string }>
  selectedTaskId: string
  setSelectedTaskId: (id: string) => void
  navigate: (view: AppView) => void
  openSettings: () => void
  recoveryPanel: ReactNode
  mirantePanel: ReactNode
  miranteChat: ReactNode
  taskForm: ReactNode
  projectConfiguration: ReactNode
  policyConfiguration: ReactNode
  operationsBoard: ReactNode
  activityTimeline: ReactNode
  settingsSummary: ReactNode
  settings?: SettingsSessionData
  showTaskForm: boolean
  showPolicy: boolean
  openPolicy: () => void
  openProjectForm: () => void
  exportAudit: () => void
  toggleTaskForm: () => void
}

const OperatorSessionContext = createContext<OperatorSessionValue | null>(null)

export function OperatorSessionProvider({ value, children }: { value: OperatorSessionValue; children: ReactNode }) {
  return <OperatorSessionContext.Provider value={value}>{children}</OperatorSessionContext.Provider>
}

export function useOperatorSession(): OperatorSessionValue {
  const value = useContext(OperatorSessionContext)
  if (!value) throw new Error('Operator session is not available.')
  return value
}
