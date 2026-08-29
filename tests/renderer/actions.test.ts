import { describe, expect, it } from 'vitest'
import { buildTaskPrompt } from '../../src/renderer/src/actions'
import type { Task } from '../../src/shared/domain'

describe('task dispatch prompt', () => {
  it('uses the selected task instead of the legacy calculator prompt', () => {
    const task: Task = {
      id: 'task-login', projectId: 'project-calculator', title: 'Criar login', objective: 'Autenticar clientes',
      scope: 'src/auth', acceptanceCriteria: ['Login válido funciona', 'Testes passam'], dependencyIds: [], assigneeId: 'dev',
      status: 'queued', artifactIds: [], executionIds: [], createdAt: '2026-08-23T00:00:00.000Z', updatedAt: '2026-08-23T00:00:00.000Z'
    }
    const prompt = buildTaskPrompt(task)
    expect(prompt).toContain('Tarefa: Criar login')
    expect(prompt).toContain('Objetivo: Autenticar clientes')
    expect(prompt).toContain('Escopo: src/auth')
    expect(prompt).toContain('- Login válido funciona')
    expect(prompt).not.toContain('calculadora')
  })
})
