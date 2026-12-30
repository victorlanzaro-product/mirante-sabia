import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { projectOfficeScene } from '../../src/renderer/src/office-scene-model'
import { projectAttention } from '../../src/renderer/src/project-attention'

describe('in-memory visual QA fixtures', () => {
  it('creates a six-agent office without persisting anything', () => {
    const events = createDemoOfficeEvents(6)
    const projection = projectEvents(events)
    const scene = projectOfficeScene({ agents: Object.values(projection.agents), tasks: Object.values(projection.tasks), executions: Object.values(projection.executions), connections: [], approvals: Object.values(projection.approvals) })
    expect(events).toHaveLength(24)
    expect(Object.values(projection.approvals)).toEqual([expect.objectContaining({ id: 'demo-approval-1', status: 'pending', taskId: 'demo-task-4' })])
    expect(projection.tasks['demo-task-4']?.status).toBe('awaiting_human')
    expect(scene.agents).toHaveLength(6)
    expect(scene.agents.find((agent) => agent.role === 'maestro')?.zone).toBe('orchestrator-office')
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-1')?.visualState).toBe('starting')
    expect(projection.agents['demo-agent-1'].runtime).toBe('claude-code')
    expect(projection.agents['demo-agent-1'].name).toBe('Capivara')
    expect(projection.agents['demo-agent-4'].name).toBe('Tucano')
    expect(Object.values(projection.agents).map((agent) => agent.name).join(' ')).not.toMatch(/Especialista \d|Revisor \d/)
    expect(projection.agents['demo-agent-2'].runtime).toBe('codex-cli')
    expect(projection.executions['demo-run-1'].provider).toBe('claude-code')
    expect(projection.projects['project-demo-office'].name).toContain('Demonstração fictícia')
    expect(projection.projects['project-demo-office'].reviewPreference).toBe('as-needed')
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-1')).toMatchObject({ currentActivity: { tool: 'read', target: 'src/demo/calculadora.ts' }, activityCount: 2 })
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-2')).toMatchObject({ currentActivity: { tool: 'read' }, activityCount: 1 })
    expect(scene.agents.some((agent) => agent.visualState === 'blocked')).toBe(true)
    expect(scene.agents.some((agent) => agent.visualState === 'reviewing')).toBe(true)
    expect(Object.values(projection.executions).filter((execution) => execution.agentId === 'demo-agent-4').every((execution) => execution.status === 'succeeded')).toBe(true)
  })

  it('creates the twelve-agent scale and preserves one agent per character', () => {
    const events = createDemoOfficeEvents(12)
    const projection = projectEvents(events)
    const attention = projectAttention(events)
    const scene = projectOfficeScene({ agents: Object.values(projection.agents), tasks: Object.values(projection.tasks), executions: Object.values(projection.executions), connections: [], approvals: Object.values(projection.approvals), attention, events, offlineAgentIds: ['demo-agent-11'], now: '2026-12-12T00:00:00.000Z' })
    expect(scene.agents).toHaveLength(12)
    expect(new Set(scene.agents.map((agent) => agent.id)).size).toBe(12)
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-4')?.secondaryConsultations).toBe(1)
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-6')?.visualState).toBe('completed')
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-11')?.visualState).toBe('offline')
    expect(new Set(Object.values(attention).map((item) => item.reason))).toEqual(new Set(['gate', 'plan', 'failed', 'timed_out', 'provider_unavailable', 'missing_profile', 'blocked']))
    expect(scene.agents.find((agent) => agent.id === 'demo-agent-11')?.readableState).toBe('desconhecido')
    expect(projection.projects['project-demo-office'].name).toContain('Demonstração fictícia')
    expect(projection.projects['project-demo-office'].reviewPreference).toBe('as-needed')
  })
})
