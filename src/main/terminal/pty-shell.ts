// Fábrica de shell com node-pty: pseudo-terminal real, em sessão e grupo de processos próprios (setsid).
// O módulo nativo é compilado para o Electron da main (`npm run rebuild:pty`).
import { accessSync, constants } from 'node:fs'
import { spawn } from 'node-pty'
import { TerminalRequestError, type ShellFactory } from './terminal-sessions'

export const ptyShellFactory: ShellFactory = (options) => {
  try { accessSync(options.command, constants.X_OK) } catch (error) { throw new TerminalRequestError(`shell não iniciou: ${(error as NodeJS.ErrnoException).code ?? 'erro'} ${options.command}`) }
  let pty
  try {
    pty = spawn(options.command, options.args, { name: options.env.TERM ?? 'xterm-256color', cwd: options.cwd, env: options.env, cols: options.cols, rows: options.rows })
  } catch (error) { throw new TerminalRequestError(`shell não iniciou: ${(error as Error).message}`) }
  return {
    pid: pty.pid,
    write: (data) => pty.write(data),
    resize: (cols, rows) => pty.resize(cols, rows),
    onData: (listener) => { pty.onData(listener) },
    onExit: (listener) => { pty.onExit(({ exitCode, signal }) => listener(signal ? 128 + signal : exitCode)) }
  }
}
