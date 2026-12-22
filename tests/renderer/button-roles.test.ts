import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Agent, Execution, IntegrationPreview, PlanProposal, PullRequestPreview, Task, PermissionRequest } from '../../src/shared/domain'
import { PermissionCard } from '../../src/renderer/src/PermissionCard'
import { PlanProposalPanel } from '../../src/renderer/src/PlanProposalPanel'
import { TaskReviewDialog } from '../../src/renderer/src/TaskReviewDialog'
import { taskReview } from '../../src/renderer/src/task-review-model'

const naturalCss = readFileSync('src/renderer/src/natural-theme.css', 'utf8')
const uiCss = readFileSync('src/renderer/src/ui/ui.css', 'utf8')
const adeCss = readFileSync('src/renderer/src/ade.css', 'utf8')
const cerradoCss = readFileSync('src/renderer/src/cerrado/cerrado.css', 'utf8')
const primaryCount = (markup: string) => [...markup.matchAll(/<button\b[^>]*class="[^"]*\b(?:is-primary|ui-button--primary)\b[^"]*"/g)].length

const request: PermissionRequest = {
  id: 'permission-1', projectId: 'project-1', taskId: 'task-1', agentId: 'dev', executionId: 'run-1', tool: 'Bash', command: 'npm test',
  description: 'Ação de teste', canAlwaysAllow: true, status: 'pending', requestedAt: '2026-12-21T10:00:00.000Z'
}
const task: Task = {
  id: 'task-1', projectId: 'project-1', title: 'Revisar botão', objective: 'O', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev',
  status: 'in_progress', artifactIds: [], executionIds: ['run-1'], createdAt: '2026-12-21T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z'
}
const execution: Execution = {
  id: 'run-1', projectId: 'project-1', taskId: 'task-1', kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1
}
const plan: PlanProposal = {
  id: 'plan-1', projectId: 'project-1', goal: 'Entregar', summary: 'Plano fictício', status: 'proposed', createdAt: '2026-12-21T10:00:00.000Z',
  specialists: [{ key: 'dev', name: 'Dev', role: 'developer', mission: 'Implementar' }],
  tasks: [{ key: 't1', title: 'Tarefa', objective: 'Entregar', acceptanceCriteria: ['OK'], assigneeKey: 'dev', developerKey: 'dev', reviewerKey: 'dev', dependencyKeys: [] }]
}

describe('papéis visuais de botão', () => {
  it('botão sem classe é neutro; o papel principal usa tokens semânticos e o texto não tem contorno', () => {
    const neutral = naturalCss.match(/button \{([^}]+)\}/)?.[1] ?? ''
    expect(neutral).toContain('border: 1px solid var(--color-border-strong)')
    expect(neutral).toContain('background: transparent')
    expect(neutral).toContain('color: var(--color-text)')
    expect(neutral).not.toContain('--color-action-primary')
    expect(naturalCss).toMatch(/button\.is-primary \{[^}]*background: var\(--color-action-primary\); color: var\(--color-on-action-primary\);/)
    expect(naturalCss).toMatch(/button\.is-quiet \{[^}]*border-color: transparent; background: transparent; color: var\(--color-action-text\);/)
    expect(uiCss).toContain('button.ui-button--primary, button.ui-button.is-primary')
    expect(adeCss.match(/\.task-review button \{([^}]+)\}/)?.[1] ?? '').not.toMatch(/background|border:\s*0/)
    expect(adeCss).toMatch(/\.task-review button\.is-primary \{[^}]*background: var\(--color-action-primary\); color: var\(--color-on-action-primary\);/)
    expect(cerradoCss).toMatch(/\.cz\.cz \.cz-primary\.is-primary \{[^}]*background: var\(--color-action-primary\); color: var\(--color-on-action-primary\);/)
    expect(cerradoCss).not.toMatch(/\.task-review-decision button/)
  })

  it('o diálogo de revisão mantém Fechar quieto e uma única ação principal na decisão', () => {
    const agents: Agent[] = [{ id: 'dev', projectId: 'project-1', name: 'Dev', role: 'developer', runtime: 'codex-cli', status: 'working' }]
    const review = taskReview({ projectId: 'project-1', task, executions: [execution], evidence: [], agents })!
    const markup = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review, onClose: () => {}, decision: { busy: false, onDecide: () => {} }
    }))
    expect(markup).toMatch(/<button type="button" class="is-quiet" aria-label="Fechar a revisão"[^>]*>Fechar<\/button>/)
    expect(primaryCount(markup)).toBe(1)
  })

  it.each([
    ['pendente, sem GitHub', { decision: true }, ['Aprovar entrega']],
    ['pendente, com GitHub', { decision: true, publish: { hasGitHub: true } }, ['Aprovar e abrir PR']],
    ['pendente, enquanto o PR abre', { decision: true, opening: true }, ['Abrindo PR…']],
    ['pendente, com tarefa retomável no terminal', { decision: true, continuation: true }, ['Aprovar entrega']],
    ['aprovada, sem GitHub', { integration: true }, ['Integrar na branch local']],
    ['aprovada, com GitHub', { integration: true, publish: { hasGitHub: true } }, ['Abrir PR']],
    ['com PR aberto', { integration: true, publish: { hasGitHub: true }, pr: true }, []],
    ['devolvida ou reprovada', { continuation: true }, []]
  ])('revisão %s: principal certa, no máximo uma, na barra de ações', (_name, state: { decision?: boolean; integration?: boolean; continuation?: boolean; opening?: boolean; pr?: boolean; publish?: object }, expected) => {
    const pullRequest = { number: 12, url: 'https://github.com/ficticio/app/pull/12', branch: 'mirante/entrega', baseBranch: 'main', state: 'open' as const, openedAt: '2026-12-21T10:00:00.000Z' }
    const review = taskReview({ projectId: 'project-1', task, executions: [state.pr ? { ...execution, pullRequest } : execution], evidence: [], agents: [] })!
    const markup = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review, onClose: () => {},
      ...(state.decision ? { decision: { busy: false, onDecide: () => {} } } : {}),
      ...(state.integration ? { integration: { busy: false, preview: { targetBranch: 'main', canIntegrate: true } as IntegrationPreview, onIntegrate: () => {} } } : {}),
      ...(state.continuation ? { continuation: { allowed: true, onContinue: () => {} } } : {}),
      publish: { busy: false, opening: Boolean(state.opening), preview: state.publish as PullRequestPreview | undefined, open: () => {}, visit: () => {}, refresh: () => {} }
    }))
    const labels = [...markup.matchAll(/<button[^>]*class="is-primary"[^>]*>(.*?)<\/button>/g)].map((match) => match[1])
    expect(labels).toEqual(expected)
    expect(primaryCount(markup)).toBe(expected.length)
    if (expected.length) expect(markup.indexOf(expected[0])).toBeGreaterThan(markup.indexOf('<footer class="task-review-actions">'))
    else expect(markup).not.toContain('<footer')
  })

  it.each([
    ['permissão', renderToStaticMarkup(createElement(PermissionCard, { request, name: 'Dev', decide: async () => {} }))],
    ['plano', renderToStaticMarkup(createElement(PlanProposalPanel, { plan, busy: false, onEdit: () => {}, onDecide: () => {} }))]
  ])('mantém uma ação principal no cartão de %s', (_name, markup) => {
    expect(primaryCount(markup)).toBe(1)
  })
})
