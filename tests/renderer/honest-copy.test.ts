import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { createIpeEvents } from '../../src/renderer/src/demo-ipe'
import { MaestroCommandCenter } from '../../src/renderer/src/MaestroCommandCenter'
import { TaskReviewDialog } from '../../src/renderer/src/TaskReviewDialog'
import { taskReview } from '../../src/renderer/src/task-review-model'

describe('textos honestos sobre status, posto de comando e aprovação', () => {
  it('App.tsx usa taskStatusText em vez de status.replace("_", " ")', () => {
    const appSource = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(appSource).not.toMatch(/\.status\.replace\(['"]_['"]/)
    expect(appSource).toContain('taskStatusText[task.status]')
    expect(appSource).toContain('taskStatusText[candidate.status]')
  })

  it('MaestroCommandCenter não afirma mais que as decisões saem deste posto', () => {
    const html = renderToStaticMarkup(createElement(MaestroCommandCenter, {
      summary: { working: 1, blocked: 0, activeTasks: 1 },
      projectGoal: 'Objetivo fictício',
      planning: false,
      busy: false,
      workspaceReady: true,
      onSelectMaestro: () => {},
      onOpenPlanner: () => {},
      onOpenTask: () => {},
      onDecidePlan: () => {},
      onDecideApproval: () => {}
    }))
    expect(html).not.toContain('as decisões saem deste posto')
    expect(html).toContain('dentro da revisão')
  })

  it('TaskReviewDialog descreve que a aprovação falha se a política de integração negar', () => {
    const state = projectEvents(createIpeEvents())
    const projectId = Object.keys(state.projects)[0]
    const approval = Object.values(state.approvals).find((item) => item.status === 'pending')!
    const review = taskReview({
      projectId,
      task: state.tasks[approval.taskId],
      executions: Object.values(state.executions),
      evidence: Object.values(state.evidence),
      agents: Object.values(state.agents),
      executionId: approval.executionId
    })!
    const html = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review,
      onClose: () => {},
      decision: { busy: false, onDecide: () => {} }
    }))
    expect(html).not.toContain('se a política permitir')
    expect(html).toContain('integra o commit')
    expect(html).toMatch(/política.*negar.*aprovação falha/i)
  })
})
