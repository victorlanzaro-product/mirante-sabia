// Fábrica de shell com node-pty: pseudo-terminal real, em sessão e grupo de processos próprios (setsid).
// O módulo nativo é compilado para o Electron da main (`npm run rebuild:pty`) e carregado sob demanda
// para que uma falha de ABI/rebuild nunca derrube a inicialização do app inteiro.
import { accessSync, constants } from 'node:fs'
import { createRequire } from 'node:module'
import type { IPty, IPtyForkOptions } from 'node-pty'
import { TerminalRequestError, type ShellFactory } from './terminal-sessions'

type PtySpawn = (file: string, args: string[], options: IPtyForkOptions) => IPty
let cachedSpawn: PtySpawn | undefined

function loadPtySpawn(): PtySpawn {
  if (cachedSpawn) return cachedSpawn
  try {
    const req = createRequire(import.meta.url)
    const mod = req('node-pty') as { spawn: PtySpawn }
    cachedSpawn = mod.spawn
    return cachedSpawn
  } catch (error) {
    throw new TerminalRequestError(`módulo nativo do terminal (node-pty) indisponível: ${(error as Error).message}`)
  }
}

export const ptyShellFactory: ShellFactory = (options) => {
  try { accessSync(options.command, constants.X_OK) } catch (error) { throw new TerminalRequestError(`shell não iniciou: ${(error as NodeJS.ErrnoException).code ?? 'erro'} ${options.command}`) }
  const spawn = loadPtySpawn()
  let pty: IPty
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
