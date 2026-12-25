import { execFile, type ExecFileOptions } from 'node:child_process'
import { promisify } from 'node:util'
import { GIT_MISSING_REASON } from '../shared/git-missing'
import { defaultExec, defaultResolveExecutable, readdUserPath, type ResolveExecutable, type ToolExec } from './executables'

export const GIT_CHECK_TIMEOUT_MS = 5_000
/** No Mac sem as ferramentas da Apple este arquivo existe, mas só abre um aviso do sistema e falha. */
const APPLE_GIT = '/usr/bin/git'

export interface GitCheckOptions {
  exec?: ToolExec
  resolveExecutable?: ResolveExecutable
  platform?: NodeJS.Platform
}

/** O Git existe e roda? Achar o arquivo não basta: no Mac ele pode ser só um atalho para a instalação. */
export async function isGitAvailable({ exec = defaultExec, resolveExecutable, platform = process.platform }: GitCheckOptions = {}): Promise<boolean> {
  if (!resolveExecutable) readdUserPath()
  const git = (resolveExecutable ?? defaultResolveExecutable)('git')
  if (!git) return false
  const works = async (file: string, args: readonly string[]) => {
    const outcome = await exec(file, args, { timeoutMs: GIT_CHECK_TIMEOUT_MS })
    return outcome.kind === 'exit' && outcome.code === 0
  }
  // Pergunta antes de rodar o atalho da Apple, para não abrir a janela do sistema sem a pessoa pedir.
  if (platform === 'darwin' && git === APPLE_GIT && !(await works('/usr/bin/xcode-select', ['-p']))) return false
  return works(git, ['--version'])
}

/** Git que já respondeu nesta abertura do app. Só o "sim" fica guardado: quem instala o Git agora não precisa reiniciar. */
let approvedGit: string | undefined
let checking: Promise<string | undefined> | undefined

/** Garante o Git antes de qualquer uso. Depois do primeiro "sim", só confirma que o arquivo ainda é o mesmo. */
export async function requireGit(): Promise<void> {
  const current = defaultResolveExecutable('git')
  if (current && current === approvedGit) return
  checking ??= isGitAvailable().then((available) => available ? defaultResolveExecutable('git') : undefined).finally(() => { checking = undefined })
  approvedGit = await checking
  if (!approvedGit) throw new Error(GIT_MISSING_REASON)
}

const runFile = promisify(execFile)

/** Única porta do app para rodar o Git: sem ele, falha com a orientação e nenhum processo nasce. */
export async function runGit(args: readonly string[], options: ExecFileOptions = {}): Promise<{ stdout: string; stderr: string }> {
  await requireGit()
  return runFile('git', [...args], { ...options, encoding: 'utf8' })
}

export async function assertGitAvailable(check: () => Promise<boolean> = isGitAvailable): Promise<void> {
  if (!(await check())) throw new Error(GIT_MISSING_REASON)
}
