import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { bootstrapProject, createTask } from '../../src/main/command-service'
import { createOrchestrationService } from '../../src/main/orchestration-service'

describe('retorno ao Dev com uma sessão no terminal aberta', () => {
  it('recusa start e resume com a mensagem definida enquanto a execução segue no terminal', async () => {
    const projectId = 'project-calculator'
    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus, { squad: 'example' })
    const { taskId } = await createTask(bus, { title: 'Tarefa fictícia', objective: 'Validar bloqueio', acceptanceCriteria: ['não iniciar duas vezes'] })
    await bus.publish({
      id: 'execution-terminal-ficticia', type: 'execution.created', projectId, actorId: 'dev', correlationId: 'execution-terminal-ficticia', occurredAt: '2026-12-19T12:00:00.000Z',
      payload: { execution: { id: 'execution-terminal-ficticia', projectId, taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'failed', attempt: 1, isolation: 'git_worktree', workspacePath: '/pasta-ficticia', providerThreadId: 'thread-ficticio' } }
    })
    const service = createOrchestrationService(bus, '/workspace-ficticio', undefined, projectId, {
      hasRunningTerminalSessionForExecution: (executionId) => executionId === 'execution-terminal-ficticia'
    })
    try {
      await expect(service.start(taskId, 'Iniciar de novo')).rejects.toThrow('Encerre a sessão do terminal antes de devolver ao Dev.')
      await expect(service.resume(taskId)).rejects.toThrow('Encerre a sessão do terminal antes de devolver ao Dev.')
    } finally { await service.shutdown() }
  })
})
