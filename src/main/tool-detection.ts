import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { signInHint, toolDescriptor, toolInstallCommand, type ToolDetection, type ToolProvider, type ToolState } from '../shared/tool-detection'
import { CLAUDE_AUTH_ARGS, CLAUDE_COMMAND, CLAUDE_HELP_ARGS, CLAUDE_REQUIRED_FLAGS } from '../runtimes/claude/runtime'
import { CODEX_AUTH_ARGS, CODEX_COMMAND, CODEX_HELP_ARGS, CODEX_REQUIRED_FLAGS } from '../runtimes/codex/runtime'
import { CURSOR_AUTH_ARGS, CURSOR_COMMAND, CURSOR_HELP_ARGS, CURSOR_REQUIRED_FLAGS } from '../runtimes/cursor/runtime'
import { defaultExec, defaultResolveExecutable, readdUserPath, type RefreshPathOptions, type ResolveExecutable, type ToolExec } from './executables'

/**
 * Detecção de ferramentas (Main). Só consulta: `--version`, ajuda e status de login.
 * Nenhuma chamada envia prompt, lê credenciais ou faz login; a saída do status de
 * login nunca é lida, só o código de saída.
 */
export const TOOL_PROBE_TIMEOUT_MS = 5_000

interface ToolSpec {
  provider: ToolProvider
  label: string
  command: string
  authArgs: readonly string[]
  helpArgs: readonly string[]
  requiredFlags: readonly string[]
  /** Como entrar, só com comandos que as CLIs documentam (`codex login`, `claude auth login`). */
  signInHint: string
}

export const TOOL_SPECS: readonly ToolSpec[] = [
  { provider: 'codex-cli', label: toolDescriptor('codex-cli').label, command: CODEX_COMMAND, authArgs: CODEX_AUTH_ARGS, helpArgs: CODEX_HELP_ARGS, requiredFlags: CODEX_REQUIRED_FLAGS, signInHint: signInHint('codex-cli') },
  { provider: 'claude-code', label: toolDescriptor('claude-code').label, command: CLAUDE_COMMAND, authArgs: CLAUDE_AUTH_ARGS, helpArgs: CLAUDE_HELP_ARGS, requiredFlags: CLAUDE_REQUIRED_FLAGS, signInHint: signInHint('claude-code') },
  { provider: 'cursor-agent', label: toolDescriptor('cursor-agent').label, command: CURSOR_COMMAND, authArgs: CURSOR_AUTH_ARGS, helpArgs: CURSOR_HELP_ARGS, requiredFlags: CURSOR_REQUIRED_FLAGS, signInHint: signInHint('cursor-agent') }
]

/** Ferramenta para abrir no terminal. Procura a cada vez: ela pode ter sido instalada ou trocada com o app aberto. */
export function resolveInstalledTool(provider: ToolProvider, options: RefreshPathOptions = {}): string | undefined {
  readdUserPath(options)
  return defaultResolveExecutable(toolDescriptor(provider).command)
}

const hasFlag = (help: string, flag: string) => new RegExp(`(?<![\\w-])${flag.replace(/[-]/g, '\\-')}(?![\\w-])`).test(help)
const VERSION_PATTERN = /\d+\.\d+(\.\d+)?/

const realPathOf = (path: string) => { try { return realpathSync(path) } catch { return path } }

/**
 * Como atualizar a cópia que o app usa. O instalador oficial não mexe em cópias do npm ou do Homebrew:
 * criaria uma segunda, e a antiga poderia continuar na frente.
 */
export function updateCommandFor(provider: ToolProvider, executablePath: string, realPath: (path: string) => string = realPathOf): string {
  const { npmPackage } = toolDescriptor(provider)
  const installCommand = toolInstallCommand(provider)
  const real = realPath(executablePath)
  const brew = /\/(?:Caskroom|Cellar)\/([^/]+)\//.exec(real)?.[1]
  // Node, Volta e mise do Homebrew só hospedam a ferramenta: atualizar um deles não a atualiza.
  if (brew && !/^(?:node|volta|mise)(@|$)/.test(brew)) return `brew upgrade ${brew}`
  if (!npmPackage) return installCommand
  const from = `${executablePath}\n${real}`
  if (from.includes('/.bun/')) return `bun add -g ${npmPackage}@latest`
  if (/\/pnpm\//.test(from)) return `pnpm add -g ${npmPackage}@latest`
  if (/\/(?:node_modules|\.volta|\.asdf|mise\/shims)\//.test(from)) return `npm install -g ${npmPackage}@latest`
  return installCommand
}

/** Os instaladores gravam em `~/.local/bin`, que um terminal novo do Mac pode ainda não procurar: o caminho inteiro funciona sempre. */
function loginCommandFor(spec: ToolSpec, executablePath: string): string | undefined {
  const login = toolDescriptor(spec.provider).loginCommand
  if (executablePath === join(homedir(), '.local', 'bin', spec.command)) return `~/.local/bin/${login}`
  if (executablePath === join(homedir(), '.grok', 'bin', spec.command)) return `~/.grok/bin/${login}`
  return undefined
}

const actionFor = (spec: ToolSpec, state: ToolState, { updateCommand, loginCommand }: Pick<ToolDetection, 'updateCommand' | 'loginCommand'>): string => ({
  missing: `Instale o ${spec.label} pelo terminal (${toolInstallCommand(spec.provider)}) e clique em Conferir de novo.`,
  signed_out: loginCommand ? spec.signInHint.replace(toolDescriptor(spec.provider).loginCommand, loginCommand) : spec.signInHint,
  incompatible: `Atualize o ${spec.label} pelo terminal${updateCommand ? ` (${updateCommand})` : ''} e clique em Conferir de novo.`,
  error: `Verifique de novo. Se persistir, abra o ${spec.label} no terminal para ver o que acontece.`,
  ready: 'Nada a fazer: pronto para usar.'
})[state]

export interface DetectOptions {
  exec?: ToolExec
  resolveExecutable?: ResolveExecutable
  now?: () => Date
  timeoutMs?: number
  /** Relê as pastas de ferramentas antes de procurar: quem instalou com o app aberto não precisa reabrir. */
  refreshPath?: () => Promise<unknown>
}

export async function detectTool(spec: ToolSpec, options: DetectOptions = {}): Promise<ToolDetection> {
  const exec = options.exec ?? defaultExec
  const resolve = options.resolveExecutable ?? defaultResolveExecutable
  const timeoutMs = options.timeoutMs ?? TOOL_PROBE_TIMEOUT_MS
  const checkedAt = (options.now?.() ?? new Date()).toISOString()
  const done = (state: ToolState, extra: Partial<Pick<ToolDetection, 'executablePath' | 'version' | 'detail' | 'updateCommand' | 'loginCommand'>> = {}): ToolDetection =>
    ({ provider: spec.provider, state, checkedAt, nextAction: actionFor(spec, state, extra), ...extra })

  const executablePath = resolve(spec.command)
  if (!executablePath) return done('missing', { detail: `${spec.command} não foi encontrado neste computador.` })

  const version = await exec(executablePath, ['--version'], { timeoutMs })
  if (version.kind === 'not_found') return done('missing', { detail: `${spec.command} não foi encontrado neste computador.` })
  if (version.kind === 'timeout') return done('error', { executablePath, detail: 'A consulta de versão excedeu o tempo limite.' })
  if (version.kind === 'error') return done('error', { executablePath, detail: version.message })
  if (version.code !== 0) return done('error', { executablePath, detail: `--version terminou com código ${version.code}.` })
  const versionText = version.stdout.trim().split('\n')[0]?.trim() ?? ''
  if (!VERSION_PATTERN.test(versionText)) return done('error', { executablePath, detail: 'Saída de versão inesperada.' })

  // Critério verificável de incompatibilidade: flag que o adapter passa e a ajuda da CLI não lista.
  const help = await exec(executablePath, spec.helpArgs, { timeoutMs })
  if (help.kind === 'exit' && help.code === 0) {
    const text = `${help.stdout}\n${help.stderr}`
    const absent = spec.requiredFlags.filter((flag) => !hasFlag(text, flag))
    if (absent.length > 0) return done('incompatible', { executablePath, version: versionText, updateCommand: updateCommandFor(spec.provider, executablePath), detail: `Faltam opções exigidas pelo Mirante: ${absent.join(', ')}.` })
  }
  // Ajuda que falha ou expira não prova incompatibilidade; segue para o login.

  const auth = await exec(executablePath, spec.authArgs, { timeoutMs })
  if (auth.kind === 'timeout') return done('error', { executablePath, version: versionText, detail: 'A consulta de login excedeu o tempo limite.' })
  if (auth.kind === 'error') return done('error', { executablePath, version: versionText, detail: auth.message })
  if (auth.kind === 'not_found') return done('missing', { detail: `${spec.command} não foi encontrado neste computador.` })
  if (spec.provider === 'cursor-agent' && auth.kind === 'exit') {
    // `agent status` may exit 0 while printing "Not logged in". Inspect only
    // fixed status phrases; never retain or return the account-bearing output.
    const status = `${auth.stdout}\n${auth.stderr}`.replace(/\u001b\[[0-9;]*m/g, '').toLocaleLowerCase('en-US')
    if (/\bnot\s+(?:logged|signed)\s+in\b|\bunauthenticated\b|\bnot authenticated\b|\bno login\b|\blogin required\b|\bauthentication required\b/.test(status)) {
      return done('signed_out', { executablePath, version: versionText, loginCommand: loginCommandFor(spec, executablePath), detail: 'A CLI informa que não há login ativo.' })
    }
    if (auth.code === 0 && /\blogin successful\b|\blogged in\b|\bsigned in\b|\bauthenticated\b/.test(status)) {
      return done('ready', { executablePath, version: versionText })
    }
    return done('error', { executablePath, version: versionText, detail: 'Não foi possível confirmar o login ativo do Cursor CLI.' })
  }
  if (auth.code !== 0) return done('signed_out', { executablePath, version: versionText, loginCommand: loginCommandFor(spec, executablePath), detail: 'A CLI informa que não há login ativo.' })
  return done('ready', { executablePath, version: versionText })
}

export async function detectTools(options: DetectOptions = {}): Promise<ToolDetection[]> {
  await options.refreshPath?.()
  return Promise.all(TOOL_SPECS.map((spec) => detectTool(spec, options)))
}

export interface IpcHandleLike { handle(channel: string, handler: () => unknown): void }
export const TOOL_DETECTION_CHANNELS = { detect: 'mirante:runtime:detect-tools', recheck: 'mirante:runtime:recheck-tools' } as const

/** `detect` devolve o último resultado (ou verifica na primeira vez); `recheck` sempre verifica de novo. */
export function registerToolDetectionIpc(ipc: IpcHandleLike, options: DetectOptions = {}) {
  let last: ToolDetection[] | undefined
  let inflight: Promise<ToolDetection[]> | undefined
  const run = () => {
    inflight ??= detectTools(options).then((result) => { last = result; return result }).finally(() => { inflight = undefined })
    return inflight
  }
  ipc.handle(TOOL_DETECTION_CHANNELS.detect, () => last ?? run())
  ipc.handle(TOOL_DETECTION_CHANNELS.recheck, () => run())
}
