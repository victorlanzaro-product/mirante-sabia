import { describe, expect, it } from 'vitest'
import type { DomainEvent, Project } from '../../src/shared/domain'
import { createIdleDemoEvents, createIntegrationDemoEvents, createIpeEvents, createT9ProposalDemoEvents, createUsageLimitDemoEvents } from '../../src/renderer/src/demo-ipe'
import { createDemoOfficeEvents, DEMO_WORKSPACE_PATH } from '../../src/renderer/src/demo-office'
import { demoWelcome } from '../../src/renderer/src/welcome-model'

const projectsOf = (events: DomainEvent[]): Project[] => events
  .filter((event) => event.type === 'project.created')
  .map((event) => (event.payload as { project: Project }).project)

describe('pasta fictícia dos projetos da demonstração', () => {
  it('o Mirante diz "pasta escolhida" e todo projeto da demo tem mesmo uma pasta', () => {
    expect(demoWelcome().hasProject).toBe(true)
    expect(DEMO_WORKSPACE_PATH).toMatch(/^\/demo\//)
    const builders = [createDemoOfficeEvents(6), createDemoOfficeEvents(12), createIpeEvents(), createIntegrationDemoEvents(), createUsageLimitDemoEvents(), createIdleDemoEvents(), createT9ProposalDemoEvents()]
    for (const events of builders) {
      const projects = projectsOf(events)
      expect(projects.length).toBeGreaterThan(0)
      for (const project of projects) expect(project.workspacePath, project.name).toBe("/demo/mirante")
    }
  })
})
