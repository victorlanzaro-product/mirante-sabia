import { describe, expect, it } from 'vitest'
import { commandEvidenceFrom } from '../../src/main/evidence-service'
import type { RuntimeOutput } from '../../src/runtimes/domain'

const context = { projectId: 'project-1', taskId: 'task-1' }

const output = (parsed: unknown, overrides: Partial<RuntimeOutput> = {}): RuntimeOutput => ({
  runId: 'run-1', stream: 'stdout', text: 'saída bruta', sequence: 7, parsed, ...overrides
})

const command = (payload: Record<string, unknown>) => output({ type: 'item.completed', item: { type: 'command_execution', ...payload } })

describe('commandEvidenceFrom', () => {
  it('records an executed command with its output as verifiable evidence', () => {
    const evidence = commandEvidenceFrom(command({ command: 'ls -la', aggregated_output: 'total 4' }), context)

    expect(evidence).toMatchObject({
      id: 'evidence:run-1:command:7',
      projectId: 'project-1',
      taskId: 'task-1',
      executionId: 'run-1',
      kind: 'log',
      command: 'ls -la',
      content: 'total 4'
    })
  })

  it.each(['npm test', 'pnpm test -- --run', 'pytest tests/', 'cargo test', 'go test ./...'])(
    'classifies %s as test evidence, not as a log line',
    (executed) => {
      expect(commandEvidenceFrom(command({ command: executed, aggregated_output: 'ok' }), context)?.kind).toBe('test')
    }
  )

  it('does not mistake a command that merely mentions testing for a test run', () => {
    expect(commandEvidenceFrom(command({ command: 'git commit -m "add latest"', aggregated_output: '' }), context)?.kind).toBe('log')
  })

  it('redacts secrets before they reach the append-only event log', () => {
    const evidence = commandEvidenceFrom(command({
      command: 'curl -H "Authorization: Bearer abc.def.ghi" https://api.example.com',
      aggregated_output: 'usando sk-abcdefghijklmnopqrstuvwx e password=hunter2'
    }), context)

    expect(evidence?.command).toContain('Bearer [REDACTED]')
    expect(evidence?.command).not.toContain('abc.def.ghi')
    expect(evidence?.content).toContain('[REDACTED_API_KEY]')
    expect(evidence?.content).toContain('password=[REDACTED]')
    expect(evidence?.content).not.toContain('hunter2')
  })

  it('bounds a huge output so one command cannot bloat the log', () => {
    const evidence = commandEvidenceFrom(command({ command: 'npm test', aggregated_output: 'y'.repeat(80_000) }), context)

    expect(evidence!.content.length).toBeLessThanOrEqual(32_001)
    expect(evidence!.content.endsWith('…')).toBe(true)
  })

  it('falls back to the raw stream when the provider omits the aggregated output', () => {
    expect(commandEvidenceFrom(command({ command: 'ls' }), context)?.content).toBe('saída bruta')
  })

  it.each([
    ['output sem parse', undefined],
    ['item ainda em andamento', { type: 'item.started', item: { type: 'command_execution' } }],
    ['outro tipo de item', { type: 'item.completed', item: { type: 'agent_message' } }]
  ])('ignores output that is not a finished command: %s', (_scenario, parsed) => {
    expect(commandEvidenceFrom(output(parsed), context)).toBeUndefined()
  })
})
