import type { ExecutionStatus, TaskStatus } from '../shared/domain'

export type TaskTransition =
  | { type: 'task.queued'; reason?: 'created' | 'rework' | 'usage_limit' }
  | { type: 'task.started' }
  | { type: 'task.completed' }
  | { type: 'task.failed' }
  | { type: 'execution.started'; kind?: 'implementation' | 'review' }
  | { type: 'review.requested' }
  | { type: 'review.completed'; approved: boolean }
  | { type: 'approval.requested' }
  | { type: 'approval.granted' }
  | { type: 'approval.rejected' }
  | { type: 'approval.expired' }

export type ExecutionTransition =
  | { type: 'execution.starting' }
  | { type: 'execution.started' }
  | { type: 'execution.succeeded' }
  | { type: 'execution.failed' }
  | { type: 'execution.cancelled' }
  | { type: 'execution.timed_out' }

export class InvalidTransitionError extends Error {
  constructor(public readonly entity: 'task' | 'execution', public readonly from: string, public readonly event: string) {
    super(`Invalid ${entity} transition: ${from} -> ${event}`)
    this.name = 'InvalidTransitionError'
  }
}

/** Returns the next Task state or throws when the event is not legal. */
export function transitionTaskStatus(current: TaskStatus, transition: TaskTransition): TaskStatus {
  if (transition.type === 'task.queued') {
    if (current === 'draft' || current === 'in_review' || current === 'awaiting_human' || current === 'failed') return 'queued'
    if (transition.reason === 'usage_limit' && current === 'in_progress') return 'queued'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'task.started' || (transition.type === 'execution.started' && transition.kind === 'implementation')) {
    if (current === 'queued') return 'in_progress'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'review.requested') {
    if (current === 'in_progress' || current === 'queued') return 'in_review'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'review.completed') {
    if (current !== 'in_review') throw new InvalidTransitionError('task', current, transition.type)
    return transition.approved ? 'in_review' : 'queued'
  }
  if (transition.type === 'approval.requested') {
    if (current === 'in_review') return 'awaiting_human'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'approval.granted') {
    if (current === 'awaiting_human') return 'completed'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'approval.rejected' || transition.type === 'approval.expired') {
    if (current === 'awaiting_human') return 'queued'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'task.completed') {
    if (current === 'in_progress') return 'in_review'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  if (transition.type === 'task.failed') {
    // Distinct runtime and compatibility events can describe the same failure.
    // Replay must remain stable when the task is already in that terminal state.
    if (current === 'queued' || current === 'in_progress' || current === 'in_review' || current === 'awaiting_human' || current === 'failed') return 'failed'
    throw new InvalidTransitionError('task', current, transition.type)
  }
  throw new InvalidTransitionError('task', current, transition.type)
}

/** Returns the next Execution state or throws when the event is not legal. */
export function transitionExecutionStatus(current: ExecutionStatus, transition: ExecutionTransition): ExecutionStatus {
  if (transition.type === 'execution.starting') {
    if (current === 'queued') return 'starting'
    throw new InvalidTransitionError('execution', current, transition.type)
  }
  if (transition.type === 'execution.started') {
    if (current === 'starting' || current === 'queued') return 'running'
    throw new InvalidTransitionError('execution', current, transition.type)
  }
  if (transition.type === 'execution.succeeded') {
    if (current === 'running') return 'succeeded'
    throw new InvalidTransitionError('execution', current, transition.type)
  }
  if (transition.type === 'execution.failed') {
    if (current === 'queued' || current === 'starting' || current === 'running') return 'failed'
    throw new InvalidTransitionError('execution', current, transition.type)
  }
  if (transition.type === 'execution.cancelled') {
    if (current === 'starting' || current === 'running') return 'cancelled'
    throw new InvalidTransitionError('execution', current, transition.type)
  }
  if (transition.type === 'execution.timed_out') {
    if (current === 'starting' || current === 'running') return 'timed_out'
    throw new InvalidTransitionError('execution', current, transition.type)
  }
  throw new InvalidTransitionError('execution', current, 'unknown')
}
