import { GIT_MISSING_REASON } from '../shared/git-missing'
import { defaultExec, defaultResolveExecutable, readdUserPath, type ResolveExecutable, type ToolExec } from './tool-detection'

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

export async function assertGitAvailable(check: () => Promise<boolean> = isGitAvailable): Promise<void> {
  if (!(await check())) throw new Error(GIT_MISSING_REASON)
}
