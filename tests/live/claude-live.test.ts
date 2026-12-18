import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, configureProject, createAgent, createConnection, createTask, decideHumanApproval, integrateExecution, previewIntegration, selectRuntimePersonalProfile, setAgentRuntime, setVerificationCommand } from '../../src/main/command-service'
import { recordWorkspaceSelection, registerOrchestrationService } from '../../src/main/orchestration-service'
import { buildTaskPrompt } from '../../src/renderer/src/actions'

/** Consome a conta Claude da máquina: só roda com RUN_LIVE_CLAUDE=1. Repositório descartável, sem remoto. */
const enabled = process.env.RUN_LIVE_CLAUDE === '1'
const model = process.env.LIVE_CLAUDE_MODEL ?? 'claude-haiku-5-5'
const provider = 'claude-code' as const
const projectId = 'project-calculator'
const folders: string[] = []
afterAll(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }) })

describe.skipIf(!enabled)('Claude real: do pedido à entrega', () => {
  it('Dev corrige a calculadora, Reviewer confere e a pessoa decide', async () => {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'mirante-claude-live-')))
    folders.push(workspace)
    const git = (...args: string[]) => execFileSync('git', ['-C', workspace, '-c', 'user.name=Ficticio', '-c', 'user.email=ficticio@example.invalid', ...args], { encoding: 'utf8' }).trim()
    git('init', '-b', 'main')
    writeFileSync(join(workspace, 'package.json'), '{ "name": "calculadora-ficticia", "type": "module", "scripts": { "test": "node --test" } }\n')
    writeFileSync(join(workspace, 'soma.js'), 'export function soma(a, b) {\n  return Math.abs(a) + Math.abs(b)\n}\n')
    writeFileSync(join(workspace, 'soma.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { soma } from './soma.js'\n\ntest('soma positivos', () => assert.equal(soma(2, 3), 5))\n")
    git('add', '.'); git('commit', '-m', 'base')
    const head = git('rev-parse', 'HEAD')

    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    await configureProject(bus, { name: 'Calculadora fictícia', goal: 'Corrigir a soma de negativos' })
    await recordWorkspaceSelection(bus, workspace)
    await selectRuntimePersonalProfile(bus, provider)
    await setVerificationCommand(bus, 'npm test')
    await setAgentRuntime(bus, { agentId: 'maestro', provider, model })
    const dev = await createAgent(bus, { name: 'Dev', role: 'developer', mission: 'Faça a menor correção verificável.', provider, model })
    const reviewer = await createAgent(bus, { name: 'Reviewer', role: 'reviewer', mission: 'Confira a entrega sem alterar arquivos.', provider, model })
    await createConnection(bus, { sourceId: dev.agentId, targetId: reviewer.agentId, kind: 'reviews' })
    const { taskId } = await createTask(bus, {
      title: 'Corrigir soma de negativos', objective: 'A função soma devolve valor errado quando recebe números negativos. Corrija e inclua um teste de regressão.',
      acceptanceCriteria: ['soma(-2, 3) devolve 1', 'Existe teste de regressão com número negativo', 'npm test passa'], assigneeId: dev.agentId
    })
    const service = registerOrchestrationService(bus, workspace)
    try {
      await service.start(taskId, buildTaskPrompt(projectEvents(await bus.list(projectId)).tasks[taskId]))
      const deadline = Date.now() + 360_000
      let state = projectEvents(await bus.list(projectId))
      const settled = () => Object.values(state.approvals).some((item) => item.status === 'pending')
        || Object.values(state.executions).some((item) => ['failed', 'timed_out', 'cancelled'].includes(item.status))
        || state.events.some((event) => event.type === 'review.completed' && event.payload.approved === false)
      while (Date.now() < deadline && !settled()) {
        await new Promise((resolve) => setTimeout(resolve, 500))
        state = projectEvents(await bus.list(projectId))
      }
      if (process.env.LIVE_LOG) writeFileSync(process.env.LIVE_LOG, JSON.stringify(state.events, null, 1))
      const approval = Object.values(state.approvals).find((item) => item.status === 'pending')
      expect(approval, JSON.stringify(Object.values(state.executions).map(({ kind, status, error }) => ({ kind, status, error })))).toBeDefined()
      expect(Object.values(state.executions).every((item) => item.provider === provider)).toBe(true)
      expect(git('rev-parse', 'HEAD')).toBe(head)
      expect(git('status', '--porcelain')).toBe('')

      await decideHumanApproval(bus, { approvalId: approval!.id, approved: true })
      // Aprovar não toca no Git; integrar é outra ação, com os SHAs confirmados.
      expect(git('rev-parse', 'HEAD')).toBe(head)
      const preview = await previewIntegration(bus, { executionId: approval!.executionId })
      expect(preview).toMatchObject({ canIntegrate: true, targetBranch: 'main', targetHeadSha: head })
      await integrateExecution(bus, { executionId: preview.executionId, targetBranch: preview.targetBranch, sourceCommitSha: preview.sourceCommitSha, targetHeadSha: preview.targetHeadSha, humanConfirmed: true })
      expect(git('rev-parse', 'HEAD')).not.toBe(head)
      expect(projectEvents(await bus.list(projectId)).tasks[taskId].status).toBe('completed')
      expect(readFileSync(join(workspace, 'soma.js'), 'utf8')).not.toContain('Math.abs(a) + Math.abs(b)')
      execFileSync('npm', ['test'], { cwd: workspace, stdio: 'pipe' })
    } finally {
      await service.shutdown()
    }
  }, 420_000)
})
