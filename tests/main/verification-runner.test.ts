import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runVerification } from '../../src/main/verification-runner'

// Fixtures fictícias: scripts Node curtos criados numa pasta temporária.
let dir: string
const pidFiles: string[] = []

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const waitFor = async (condition: () => boolean | Promise<boolean>, timeoutMs = 10_000) => {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await condition()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('condição não atendida a tempo')
}

const script = async (name: string, body: string) => {
  await writeFile(join(dir, name), body)
  return `node ${name}`
}

const readPid = async (file: string) => Number((await readFile(join(dir, file), 'utf8')).trim())

const pidFileReady = (file: string) => () => {
  const path = join(dir, file)
  return existsSync(path)
}

const trackPid = (file: string) => pidFiles.push(join(dir, file))

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mirante-verif-'))
  pidFiles.length = 0
})

afterEach(async () => {
  for (const file of pidFiles) {
    try {
      const pid = Number((await readFile(file, 'utf8')).trim())
      if (pid > 0) process.kill(pid, 'SIGKILL')
    } catch {
      // arquivo ausente ou processo já encerrado
    }
  }
  await rm(dir, { recursive: true, force: true })
})

describe('runVerification', () => {
  it('returns ok with exit code 0 and both stdout and stderr', async () => {
    const command = await script('ok.js', "console.log('saida-ok'); console.error('erro-ok')")
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 20_000 })
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ command, status: 'ok', exitCode: 0 })
    expect(results[0].output).toContain('saida-ok')
    expect(results[0].output).toContain('erro-ok')
  })

  it('returns [] when no valid command is given', async () => {
    expect(await runVerification({ cwd: dir, commands: 'npm test && rm -rf x', timeoutMs: 1000 })).toEqual([])
    expect(await runVerification({ cwd: dir, commands: '', timeoutMs: 1000 })).toEqual([])
  })

  it('stops at the first command that is not ok', async () => {
    const fail = await script('fail.js', "console.log('falhou'); process.exit(1)")
    const never = await script('never.js', `require('fs').writeFileSync('never-ran', '1')`)
    const results = await runVerification({ cwd: dir, commands: `${fail}\n${never}`, timeoutMs: 20_000 })
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ command: fail, status: 'error', exitCode: 1 })
    expect(existsSync(join(dir, 'never-ran'))).toBe(false)
  })

  it('runs commands in sequence when all pass', async () => {
    const a = await script('a.js', "console.log('A')")
    const b = await script('b.js', "console.log('B')")
    const results = await runVerification({ cwd: dir, commands: `${a}\n${b}`, timeoutMs: 20_000 })
    expect(results.map((r) => r.status)).toEqual(['ok', 'ok'])
  })

  it('reports a missing command in Portuguese without an exit code', async () => {
    const results = await runVerification({ cwd: dir, commands: 'comando-que-nao-existe-xyz', timeoutMs: 20_000 })
    expect(results).toHaveLength(1)
    expect(results[0].status).toBe('error')
    expect(results[0].exitCode).toBeUndefined()
    expect(results[0].output).toMatch(/não foi encontrado/)
  })

  it('times out, and kills the child process too', async () => {
    const command = await script(
      'hang.js',
      `const { spawn } = require('child_process')
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
require('fs').writeFileSync('child.pid', String(child.pid))
setInterval(() => {}, 1000)`,
    )
    trackPid('child.pid')
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 1500, killGraceMs: 200 })
    expect(results).toHaveLength(1)
    expect(results[0].status).toBe('timed_out')
    const childPid = await readPid('child.pid')
    await waitFor(() => !isAlive(childPid))
  })

  it('escalates to SIGKILL when the process ignores SIGTERM', async () => {
    const command = await script(
      'stubborn.js',
      `process.on('SIGTERM', () => {})
require('fs').writeFileSync('stubborn.pid', String(process.pid))
setInterval(() => {}, 1000)`,
    )
    trackPid('stubborn.pid')
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 1500, killGraceMs: 200 })
    expect(results[0].status).toBe('timed_out')
    const pid = await readPid('stubborn.pid')
    await waitFor(() => !isAlive(pid))
  })

  it('uses timeoutMs as one shared budget across commands', async () => {
    const quick = await script('quick.js', "console.log('rapido')")
    const slow = await script('slow.js', 'setInterval(() => {}, 1000)')
    const results = await runVerification({ cwd: dir, commands: `${quick}\n${slow}`, timeoutMs: 2500, killGraceMs: 200 })
    expect(results.map((r) => r.status)).toEqual(['ok', 'timed_out'])
  })

  it('returns cancelled when aborted mid-run', async () => {
    const command = await script(
      'wait.js',
      `require('fs').writeFileSync('wait.pid', String(process.pid))
setInterval(() => {}, 1000)`,
    )
    trackPid('wait.pid')
    const controller = new AbortController()
    const promise = runVerification({ cwd: dir, commands: command, timeoutMs: 30_000, signal: controller.signal, killGraceMs: 200 })
    await waitFor(pidFileReady('wait.pid'))
    controller.abort()
    const results = await promise
    expect(results).toHaveLength(1)
    expect(results[0].status).toBe('cancelled')
    const pid = await readPid('wait.pid')
    await waitFor(() => !isAlive(pid))
  })

  it('returns cancelled without starting a process when already aborted', async () => {
    const command = await script('should-not-run.js', `require('fs').writeFileSync('started', '1')`)
    const controller = new AbortController()
    controller.abort()
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 20_000, signal: controller.signal })
    expect(results).toHaveLength(1)
    expect(results[0].status).toBe('cancelled')
    expect(existsSync(join(dir, 'started'))).toBe(false)
  })

  it('does not hang when a background child keeps stdout open, and terminates it', async () => {
    const command = await script(
      'leftover.js',
      `const { spawn } = require('child_process')
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' })
child.unref()
require('fs').writeFileSync('leftover.pid', String(child.pid))
console.log('principal terminou')`,
    )
    trackPid('leftover.pid')
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 20_000, killGraceMs: 200 })
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ status: 'ok', exitCode: 0 })
    expect(results[0].output).toContain('principal terminou')
    const pid = await readPid('leftover.pid')
    await waitFor(() => !isAlive(pid))
  })

  it('caps 1 MB of output at 16000 characters and keeps the end', async () => {
    const command = await script(
      'big.js',
      `process.stdout.write('a'.repeat(1024 * 1024))
process.stdout.write('FIM-DA-SAIDA')`,
    )
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 20_000 })
    expect(results[0].status).toBe('ok')
    expect(results[0].output.length).toBeLessThanOrEqual(16_000)
    expect(results[0].output.endsWith('FIM-DA-SAIDA')).toBe(true)
  })

  it('decodes multibyte characters split across chunks', async () => {
    const command = await script(
      'utf8.js',
      `const fs = require('fs')
const bytes = Buffer.from('€')
fs.writeSync(1, bytes.subarray(0, 1))
setTimeout(() => { fs.writeSync(1, bytes.subarray(1)) }, 100)`,
    )
    const results = await runVerification({ cwd: dir, commands: command, timeoutMs: 20_000 })
    expect(results[0].output).toBe('€')
  })

  it('hides secrets from the child, keeps PATH, and sets CI=1', async () => {
    const command = await script(
      'env.js',
      `console.log(JSON.stringify({ path: Boolean(process.env.PATH), key: process.env.ANTHROPIC_API_KEY ?? null, token: process.env.GITHUB_TOKEN ?? null, ci: process.env.CI }))`,
    )
    const results = await runVerification({
      cwd: dir,
      commands: command,
      timeoutMs: 20_000,
      env: { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'chave-ficticia', GITHUB_TOKEN: 'token-ficticio' },
    })
    expect(JSON.parse(results[0].output.trim())).toEqual({ path: true, key: null, token: null, ci: '1' })
  })

  it('também não repassa chaves de acesso, URLs de banco, cookies, agente SSH, AUTH e URLs com senha; o resto passa', async () => {
    const command = await script('env2.js', 'console.log(JSON.stringify(process.env))')
    const results = await runVerification({
      cwd: dir,
      commands: command,
      timeoutMs: 20_000,
      env: {
        PATH: process.env.PATH, HOME: '/home/ficticio', LANG: 'pt_BR.UTF-8', GIT_AUTHOR_NAME: 'Pessoa Ficticia', NODE_ENV: 'test',
        AWS_ACCESS_KEY_ID: 'a', DATABASE_URL: 'postgres://ficticio', MY_CONNECTION_STRING: 'c', SESSION_COOKIE: 'k', SSH_AUTH_SOCK: '/tmp/agente',
        AUTH: 'x', MY_AUTH: 'x', AUTH_HEADER: 'x', MY_AUTH_HEADER: 'x',
        LINK_DO_REPO: 'https://usuario:senha-ficticia@exemplo.invalid/repo.git', LINK_PUBLICO: 'https://exemplo.invalid/repo.git'
      },
    })
    const env = JSON.parse(results[0].output.trim()) as Record<string, string>
    for (const name of ['AWS_ACCESS_KEY_ID', 'DATABASE_URL', 'MY_CONNECTION_STRING', 'SESSION_COOKIE', 'SSH_AUTH_SOCK', 'AUTH', 'MY_AUTH', 'AUTH_HEADER', 'MY_AUTH_HEADER', 'LINK_DO_REPO']) expect(env[name], name).toBeUndefined()
    for (const name of ['PATH', 'HOME', 'LANG', 'GIT_AUTHOR_NAME', 'NODE_ENV', 'LINK_PUBLICO']) expect(env[name], name).toBeDefined()
  })
})
