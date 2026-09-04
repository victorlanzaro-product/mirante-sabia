import { createContext, useContext, type ReactNode } from 'react'
import type { AppView } from './app-views'

export type { AppView }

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
  maestroPanel: ReactNode
  maestroChat: ReactNode
  taskForm: ReactNode
  squadConfiguration: ReactNode
  projectConfiguration: ReactNode
  policyConfiguration: ReactNode
  officeWorkspace: ReactNode
  canvasWorkspace: ReactNode
  operationsBoard: ReactNode
  activityTimeline: ReactNode
  settingsSummary: ReactNode
  showTaskForm: boolean
  showPolicy: boolean
  openPolicy: () => void
  openProjectForm: () => void
  exportAudit: () => void
  toggleTaskForm: () => void
  toggleSquadForm: () => void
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
