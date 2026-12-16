import { describe, expect, it } from 'vitest'
import { commandEvidencesFrom } from '../../src/main/evidence-service'
import type { RuntimeOutput } from '../../src/runtimes/domain'

const context = { projectId: 'project-1', taskId: 'task-1' }

const output = (parsed: unknown, overrides: Partial<RuntimeOutput> = {}): RuntimeOutput => ({
  runId: 'run-1', stream: 'stdout', text: 'saída bruta', sequence: 7, parsed, ...overrides
})

const command = (payload: Record<string, unknown>) => output({ type: 'item.completed', item: { type: 'command_execution', ...payload } })

const commandEvidenceFrom = (...args: Parameters<typeof commandEvidencesFrom>) => commandEvidencesFrom(...args)[0]

describe('commandEvidencesFrom', () => {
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

  it('redacts a secret crossing the 32k output boundary instead of leaking half of it', () => {
    const secret = 'sk-ficticio1234567890abcdef'
    const crossing = `${'a'.repeat(31_991)} ${secret}`
    const evidence = commandEvidenceFrom(command({ command: 'npm test', aggregated_output: crossing }), context)

    expect(evidence!.content).not.toContain('sk-fict')
    expect(evidence!.content.length).toBeLessThanOrEqual(32_001)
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

  it('records success and failure status with exit code for Codex commands', () => {
    expect(commandEvidenceFrom(command({ command: 'npm run build', exit_code: 0 }), context)).toMatchObject({ status: 'ok', exitCode: 0 })
    expect(commandEvidenceFrom(command({ command: 'npm run build', exit_code: 2 }), context)).toMatchObject({ status: 'error', exitCode: 2 })
    expect(commandEvidenceFrom(command({ command: 'npm run build', status: 'failed' }), context)).toMatchObject({ status: 'error' })
    expect(commandEvidenceFrom(command({ command: 'ls' }), context)?.exitCode).toBeUndefined()
  })

  it('bounds and redacts a huge command with a fictional token', () => {
    const evidence = commandEvidenceFrom(command({ command: `TOKEN=abc123 npm test ${'z'.repeat(5_000)}`, aggregated_output: '' }), context)
    expect(evidence!.command!.length).toBeLessThanOrEqual(2_001)
    expect(evidence!.command).toContain('TOKEN=[REDACTED]')
    expect(evidence!.command).not.toContain('abc123')
  })

  describe('Claude Bash annotated by the adapter', () => {
    const claude = (annotation: Record<string, unknown>) => output({ type: 'user', mirante_commands: [annotation] }, { sequence: 9 })

    it('yields the same evidence shape as Codex', () => {
      const fromClaude = commandEvidenceFrom(claude({ command: 'npm run build', output: 'build ok', isError: false }), context)
      const fromCodex = commandEvidenceFrom(command({ command: 'npm run build', aggregated_output: 'build ok', exit_code: 0 }), context)
      expect(fromClaude).toMatchObject({ id: 'evidence:run-1:command:9', kind: 'log', label: 'Comando executado', command: 'npm run build', content: 'build ok', status: 'ok' })
      expect(Object.keys(fromClaude!).filter((key) => key !== 'exitCode').sort()).toEqual(Object.keys(fromCodex!).filter((key) => key !== 'exitCode').sort())
    })

    it('marks tool errors, classifies tests and redacts secrets', () => {
      const evidence = commandEvidenceFrom(claude({ command: 'API_KEY=zzz npm test sk-abcdefghijklmnopqrstuvwx', output: 'token=abc123', isError: true }), context)
      expect(evidence).toMatchObject({ status: 'error', kind: 'test' })
      expect(JSON.stringify(evidence)).not.toMatch(/abc123|zzz|sk-abcdefghijklmnop/)
    })

    it('ignores tool results without the annotation', () => {
      expect(commandEvidenceFrom(output({ type: 'user', message: { content: [] } }), context)).toBeUndefined()
    })
  })
  it.each([
    ['npm run typecheck', 'test'], ['npm run lint', 'test'], ['tsc --noEmit', 'test'], ['git diff --check', 'test'],
    ['npm test', 'test'], ['vitest run', 'test'], ['pnpm test', 'test'],
    ['npm run build', 'log'], ['npm run typecheck-all-the-things', 'log'], ['ls -la', 'log'], ['echo tscx', 'log']
  ])('classifies "%s" as %s evidence', (cmd, kind) => {
    expect(commandEvidenceFrom(command({ command: cmd, aggregated_output: 'ok', exit_code: 0 }), context)?.kind).toBe(kind)
  })
})
