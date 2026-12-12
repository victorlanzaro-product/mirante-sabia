import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

describe('project scoping source guard', () => {
  it('does not reintroduce the project-calculator service constant', () => {
    const paths = ['src/main/audit-service.ts', 'src/main/command-service.ts', 'src/main/memory-service.ts', 'src/main/orchestration-service.ts', 'src/main/policy-service.ts']
    const result = spawnSync('git', ['grep', '-n', '-E', "const[[:space:]]+projectId[[:space:]]*=[[:space:]]*['\"]project-calculator['\"]", '--', ...paths], { cwd: process.cwd(), encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(1)
    expect(result.stdout).toBe('')
  })
})
