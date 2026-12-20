import { describe, expect, it } from 'vitest'
import {
  InvalidTransitionError,
  transitionExecutionStatus,
  transitionTaskStatus,
} from '../../src/core/state-machines'

describe('task state machine', () => {
  it('supports the implementation, review, rework and approval paths', () => {
    expect(transitionTaskStatus('draft', { type: 'task.queued' })).toBe('queued')
    expect(transitionTaskStatus('queued', { type: 'task.started' })).toBe('in_progress')
    expect(transitionTaskStatus('in_progress', { type: 'task.completed' })).toBe('in_review')
    expect(transitionTaskStatus('in_review', { type: 'review.completed', approved: false })).toBe('queued')
    expect(transitionTaskStatus('in_review', { type: 'review.completed', approved: true })).toBe('in_review')
    expect(transitionTaskStatus('in_review', { type: 'approval.requested' })).toBe('awaiting_human')
    expect(transitionTaskStatus('awaiting_human', { type: 'approval.granted' })).toBe('completed')
  })

  it('supports rejected and expired human gates as rework', () => {
    expect(transitionTaskStatus('awaiting_human', { type: 'approval.rejected' })).toBe('queued')
    expect(transitionTaskStatus('awaiting_human', { type: 'approval.expired' })).toBe('queued')
  })

  it('returns implementation and review work to the queue after a usage limit', () => {
    expect(transitionTaskStatus('in_progress', { type: 'task.queued', reason: 'usage_limit' })).toBe('queued')
    expect(transitionTaskStatus('in_review', { type: 'task.queued', reason: 'usage_limit' })).toBe('queued')
    expect(() => transitionTaskStatus('in_progress', { type: 'task.queued', reason: 'created' })).toThrow(InvalidTransitionError)
  })

  it('rejects impossible transitions with a typed error', () => {
    expect(() => transitionTaskStatus('draft', { type: 'approval.granted' })).toThrow(InvalidTransitionError)
    expect(() => transitionTaskStatus('completed', { type: 'task.started' })).toThrow(/Invalid task transition/)
    expect(() => transitionTaskStatus('draft', { type: 'task.failed' })).toThrow(InvalidTransitionError)
    expect(transitionTaskStatus('failed', { type: 'task.failed' })).toBe('failed')
  })
})

describe('execution state machine', () => {
  it('moves a run from queued to a single terminal state', () => {
    expect(transitionExecutionStatus('queued', { type: 'execution.starting' })).toBe('starting')
    expect(transitionExecutionStatus('starting', { type: 'execution.started' })).toBe('running')
    expect(transitionExecutionStatus('running', { type: 'execution.succeeded' })).toBe('succeeded')
    expect(transitionExecutionStatus('running', { type: 'execution.failed' })).toBe('failed')
    expect(transitionExecutionStatus('running', { type: 'execution.cancelled' })).toBe('cancelled')
    expect(transitionExecutionStatus('running', { type: 'execution.timed_out' })).toBe('timed_out')
  })

  it('does not allow a terminal run to transition again', () => {
    expect(() => transitionExecutionStatus('succeeded', { type: 'execution.failed' })).toThrow(InvalidTransitionError)
    expect(() => transitionExecutionStatus('cancelled', { type: 'execution.started' })).toThrow(InvalidTransitionError)
  })
})
