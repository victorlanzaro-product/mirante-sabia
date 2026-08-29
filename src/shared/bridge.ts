import type { ConnectionKind, DomainEvent, PolicyAction, PolicyEffect, ProviderId, ResourceLimits } from './domain'

export interface MiranteBridge {
  events: {
    list(projectId: string): Promise<DomainEvent[]>
    subscribe(listener: (event: DomainEvent) => void): () => void
  }
  commands: {
    bootstrap(): Promise<void>
    configureProject(input: ConfigureProjectInput): Promise<void>
    createAgent(input: CreateAgentInput): Promise<{ agentId: string }>
    createConnection(input: CreateConnectionInput): Promise<{ connectionId: string }>
    createTask(input: CreateTaskInput): Promise<{ taskId: string }>
    sendMessage(input: SendMessageInput): Promise<{ messageId: string }>
    shareContext(input: ShareContextInput): Promise<void>
    submitReview(input: ReviewDecisionInput): Promise<void>
    decideApproval(input: ApprovalDecisionInput): Promise<void>
    decidePlan(input: PlanDecisionInput): Promise<void>
    compactMemory(taskId: string): Promise<void>
    configurePolicy(rules: Partial<Record<PolicyAction, PolicyEffect>>, limits?: Partial<ResourceLimits>): Promise<void>
    exportAudit(): Promise<{ cancelled: boolean; path?: string; eventCount?: number }>
  }
  workspace: { choose(): Promise<string | null>; current(): Promise<string> }
  codex: {
    available(): Promise<boolean>
    availability(): Promise<CodexAvailability>
    /** Disponibilidade por provider: a UI so oferece adapters presentes na maquina. */
    providers(): Promise<Array<CodexAvailability & { provider: ProviderId }>>
    start(taskId: string, prompt: string): Promise<CodexRunHandle>
    resume(taskId: string): Promise<CodexRunHandle>
    consult(taskId: string, agentIds: string[]): Promise<CodexRunHandle[]>
    startBatch(items: Array<{ taskId: string; prompt: string }>): Promise<CodexRunHandle[]>
    proposePlan(goal: string): Promise<CodexRunHandle>
    /** Compatibility alias for the first UI. */
    run(taskId: string, prompt: string): Promise<CodexRunHandle>
    cancel(runId: string): Promise<void>
  }
}

export interface ReviewDecisionInput { taskId: string; reviewExecutionId: string; subjectExecutionId: string; approved: boolean; notes: string; evidenceIds?: string[] }
export interface ApprovalDecisionInput { approvalId: string; approved: boolean; reason?: string }
export interface PlanDecisionInput { planId: string; approved: boolean; reason?: string }
export interface ShareContextInput { taskId: string; content: string; audienceIds?: string[] }
export interface CreateTaskInput { title: string; objective: string; scope?: string; acceptanceCriteria: string[]; assigneeId?: string; dependencyIds?: string[] }
export interface ConfigureProjectInput { name: string; goal: string }
export interface SendMessageInput { taskId: string; to: string; body: string; act?: 'request' | 'query' | 'propose' | 'inform' }
export interface CreateAgentInput { name: string; role: 'developer' | 'reviewer'; mission: string; model?: string }
export interface CreateConnectionInput { sourceId: string; targetId: string; kind: ConnectionKind }

export type CodexStatus = 'queued' | 'starting' | 'running' | 'succeeded' | 'completed' | 'failed' | 'cancelled' | 'timed_out'

export interface CodexRunHandle {
  id: string
  runId: string
  executionId: string
  taskId: string
  status: CodexStatus
  startedAt?: string
  pid?: number
}

export interface CodexAvailability {
  available: boolean
  version?: string
  error?: string
}

declare global { interface Window { mirante?: MiranteBridge } }
