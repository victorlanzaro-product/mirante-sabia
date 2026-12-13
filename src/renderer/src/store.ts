import { create } from 'zustand'
import { projectEvents } from '../../core/projector'
import type { Agent, Approval, Artifact, Connection, Context, DomainEvent, Evidence, Execution, Message, PlanProposal, PolicyConfig, PolicyDecision, Project, SpecialistDefinition, Task } from '../../shared/domain'

export interface AppState {
  project?: Project
  projects: Project[]
  specialists: SpecialistDefinition[]
  agents: Agent[]
  tasks: Task[]
  connections: Connection[]
  executions: Execution[]
  evidence: Evidence[]
  approvals: Approval[]
  contexts: Context[]
  artifacts: Artifact[]
  messages: Message[]
  plans: PlanProposal[]
  policy?: PolicyConfig
  policyDecisions: PolicyDecision[]
  events: DomainEvent[]
  apply: (event: DomainEvent) => void
  hydrate: (events: DomainEvent[]) => void
}

const projectId = 'project-calculator'

function viewFromEvents(events: DomainEvent[]): Pick<AppState, 'project' | 'projects' | 'specialists' | 'agents' | 'tasks' | 'connections' | 'executions' | 'evidence' | 'approvals' | 'contexts' | 'artifacts' | 'messages' | 'plans' | 'policy' | 'policyDecisions'> {
  const projection = projectEvents(events)
  return {
    project: projection.projects[projectId] ?? Object.values(projection.projects)[0],
    projects: Object.values(projection.projects),
    specialists: Object.values(projection.specialists),
    agents: Object.values(projection.agents),
    tasks: Object.values(projection.tasks),
    connections: Object.values(projection.connections),
    executions: Object.values(projection.executions),
    evidence: Object.values(projection.evidence),
    approvals: Object.values(projection.approvals),
    contexts: Object.values(projection.contexts),
    artifacts: Object.values(projection.artifacts),
    messages: Object.values(projection.messages),
    plans: Object.values(projection.plans),
    policy: Object.values(projection.policies).at(-1),
    policyDecisions: Object.values(projection.policyDecisions)
  }
}

export const useAppStore = create<AppState>((set) => ({
  project: undefined,
  projects: [],
  specialists: [],
  agents: [],
  tasks: [],
  connections: [],
  executions: [], evidence: [], approvals: [], contexts: [], artifacts: [], messages: [], plans: [], policy: undefined, policyDecisions: [], events: [],
  apply: (event) => set((state) => {
    if (state.events.some((item) => item.id === event.id)) return state
    const events = [...state.events, event]
    return { ...state, events, ...viewFromEvents(events) }
  }),
  hydrate: (events) => set((state) => {
    const uniqueEvents = Array.from(new Map(events.map((event) => [event.id, event])).values())
    return { ...state, events: uniqueEvents, ...viewFromEvents(uniqueEvents) }
  })
}))

export { projectId }
