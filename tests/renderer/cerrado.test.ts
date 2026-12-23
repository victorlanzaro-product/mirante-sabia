import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { projectEvents } from '../../src/core/projector'
import { castFor } from '../../src/renderer/src/cerrado/cast'
import { SCENE, sceneScale, seatPosition } from '../../src/renderer/src/cerrado/OfficeScene'
import { changedFiles, durationText, filesFromDiff, fileTree, timelineFor } from '../../src/renderer/src/cerrado/session-model'
import { createIpeEvents, IPE_NOW } from '../../src/renderer/src/demo-ipe'
import { taskForAgentSelection } from '../../src/renderer/src/conversation-mode'
import { projectOperational } from '../../src/renderer/src/operational-projection'
import { TaskReviewDialog, type ReviewDecision } from '../../src/renderer/src/TaskReviewDialog'
import { taskReview } from '../../src/renderer/src/task-review-model'

const events = createIpeEvents()
const state = projectEvents(events)
const projectId = Object.keys(state.projects)[0]
const now = Date.parse(IPE_NOW)
const agents = Object.values(state.agents).filter((agent) => agent.projectId === projectId)
const executions = Object.values(state.executions)
const evidence = Object.values(state.evidence)
const operational = projectOperational(state, { now, projectId })
const cast = castFor(events, agents, projectId)
const capivara = agents.find((agent) => agent.name === 'Capivara')!

describe('demonstração Projeto Ipê', () => {
  it('traz 12 agentes e os contadores da tela de referência', () => {
    const count = (id: string) => operational.agents.filter((agent) => agent.state === id).length
    expect(operational.agents).toHaveLength(12)
    expect([count('running'), count('reviewing'), operational.requests.length]).toEqual([8, 2, 2])
  })
  it('a fila tem a entrega da Capivara e o plano do Mirante', () => {
    expect(operational.requests.map((request) => request.kind).sort()).toEqual(['delivery_approval', 'plan'])
    expect(operational.requests.find((request) => request.kind === 'delivery_approval')?.agentId).toBe(capivara.id)
  })
  it('abre com a tarefa do agente escolhido, não com a mais recente de outro agente', () => {
    const request = operational.requests.find((item) => item.kind === 'delivery_approval')
    expect(taskForAgentSelection(capivara.id, request?.taskId, Object.values(state.tasks), executions)).toBe('ipe-delivery')
    // Os dois efeitos rodam no mesmo ciclo e o último prevalece: o do agente precisa vir depois.
    const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
    const newestTask = app.indexOf('setSelectedTaskId([...tasks].sort(')
    const agentTask = app.indexOf('if (agentTaskId) setSelectedTaskId(agentTaskId)')
    expect(newestTask).toBeGreaterThan(-1)
    expect(agentTask).toBeGreaterThan(newestTask)
  })
})

describe('elenco e mesas', () => {
  it('Mirante na mesa 0 e um animal diferente para cada agente', () => {
    expect(cast.find((member) => member.mirante)?.seat).toBe(0)
    expect(new Set(cast.map((member) => member.seat)).size).toBe(12)
    expect(new Set(cast.map((member) => member.animal)).size).toBe(12)
  })
  it('mudança de estado ou de ordem na lista não troca animal nem mesa', () => {
    const shuffled = [...agents].reverse().map((agent) => ({ ...agent, status: 'blocked' as const }))
    const byId = (members: typeof cast) => Object.fromEntries(members.map((member) => [member.agentId, [member.animal, member.seat]]))
    expect(byId(castFor(events, shuffled, projectId))).toEqual(byId(cast))
  })
  it('a 17ª mesa abre outra sala (16 por sala) e a cena cabe no painel', () => {
    expect(seatPosition(0)).toEqual({ page: 0, x: SCENE.columns[0], y: SCENE.labelTops[0] })
    expect(seatPosition(16)).toEqual({ ...seatPosition(0), page: 1 })
    for (const [width, height] of [[1586, 886], [1280, 694], [768, 576]]) {
      const scale = sceneScale(width, height)
      expect(Number.isInteger(scale)).toBe(true)
      expect(scale * SCENE.core).toBeLessThanOrEqual(width + 0.001)
      expect(scale * SCENE.h * 0.9).toBeLessThanOrEqual(height + 0.001)
    }
    expect(sceneScale(300, 900, 1)).toBe(1)
    expect(sceneScale(300, 900, 2)).toBe(0.5)
  })
})

describe('sessão: conversa, arquivos e código', () => {
  const timeline = timelineFor(capivara.id, { messages: Object.values(state.messages), executions, events, evidence, now })
  it('mostra duração, arquivo e comando registrados', () => {
    const work = timeline.find((item) => item.kind === 'work')
    expect(work).toMatchObject({ title: 'Trabalhou por 18 s', running: false, commands: [{ text: 'npm run build', ok: true }] })
    expect(work?.kind === 'work' && work.files.map((file) => [file.path, file.added, file.removed])).toEqual([['src/components/Resumo.tsx', 18, 4]])
  })
  it('não traz mensagem nem execução de outro agente', () => {
    for (const item of timeline) {
      if (item.kind === 'work') expect(state.executions[item.id].agentId).toBe(capivara.id)
      else expect([state.messages[item.id].from, state.messages[item.id].to]).toContain(capivara.id)
    }
  })
  it('comando sem término registrado não ganha marca de sucesso', () => {
    const running = executions.find((execution) => execution.agentId === capivara.id)!
    const unfinished = events.filter((event) => !(event.type === 'execution.activity' && (event.payload as { kind?: string }).kind === 'tool_finished'))
    const work = timelineFor(capivara.id, { messages: [], executions: [running], events: unfinished, evidence: [], now })[0]
    for (const command of work.kind === 'work' ? work.commands : []) expect(command.ok).toBeUndefined()
  })
  it('conta linhas por arquivo, sem contar cabeçalhos', () => {
    const files = filesFromDiff('diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n-x\n+y\n+z\ndiff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +0,0 @@\n-q')
    expect(files.map(({ path, added, removed }) => [path, added, removed])).toEqual([['a.ts', 2, 1], ['b.ts', 0, 1]])
    expect(filesFromDiff('')).toEqual([])
  })
  it('Explorador põe pastas antes de arquivos', () => {
    expect(fileTree(changedFiles(executions, evidence))[0].children.map((node) => node.name)).toEqual(['agents', 'components', 'services', 'utils', 'index.ts', 'styles.css'])
  })
  it('duração em s, min e h', () => {
    expect([18_000, 120_000, 3_720_000].map(durationText)).toEqual(['18 s', '2 min', '1 h 2 min'])
  })
})

describe('decisão só dentro da revisão', () => {
  const approval = Object.values(state.approvals).find((item) => item.status === 'pending')!
  const review = taskReview({ projectId, task: state.tasks[approval.taskId], executions, evidence, agents, executionId: approval.executionId })!
  const html = (decision?: ReviewDecision) => renderToStaticMarkup(createElement(TaskReviewDialog, { review, onClose: () => {}, decision }))
  it('sem aprovação pendente continua somente leitura', () => {
    expect(html()).not.toMatch(/Aprovar entrega|Pedir ajustes|<textarea/)
  })
  it('com aprovação pendente oferece as duas decisões, motivo e o efeito de aprovar', () => {
    const view = html({ busy: false, onDecide: () => {} })
    for (const text of ['Aprovar entrega', 'Pedir ajustes', '<textarea', 'sem alterar o Git']) expect(view).toContain(text)
  })
  it('o espaço de trabalho não chama a ponte nem decide', () => {
    expect(readFileSync('src/renderer/src/cerrado/Workspace.tsx', 'utf8')).not.toMatch(/window\.mirante|decideApproval|decidePlan|Aprovar/)
  })
})
