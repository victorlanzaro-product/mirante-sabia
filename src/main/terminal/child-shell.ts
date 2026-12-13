// Fábrica de shell com child_process, em grupo de processos próprio (detached).
// Sem PTY: serve para testes de integração com shell real e como reserva até o node-pty compilar
// no servidor (A1b, risco: falta `make`). A interface é a mesma do node-pty.
import { spawn } from 'node:child_process'
import type { ShellFactory } from './terminal-sessions'

export const childShellFactory: ShellFactory = (options) => {
  const child = spawn(options.command, options.args, { cwd: options.cwd, env: options.env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
  if (child.pid === undefined) throw new Error('shell não iniciou')
  return {
    pid: child.pid,
    write: (data) => { child.stdin.write(data) },
    resize: () => {},
    onData: (listener) => { child.stdout.on('data', (chunk: Buffer) => listener(chunk.toString('utf8'))); child.stderr.on('data', (chunk: Buffer) => listener(chunk.toString('utf8'))) },
    onExit: (listener) => { child.on('exit', (code, signal) => listener(code ?? (signal ? 128 + (signalNumber[signal] ?? 0) : -1))) }
  }
}
const signalNumber: Partial<Record<NodeJS.Signals, number>> = { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }
