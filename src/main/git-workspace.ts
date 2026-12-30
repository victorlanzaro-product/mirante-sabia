import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { cp, lstat, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'

import type { EvidenceFile } from '../shared/domain'
import { isGitMissingError } from '../shared/git-missing'
import { runGit } from './git-check'
import { redact, redactBounded } from './redaction'

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await runGit(['-C', cwd, ...args], { maxBuffer: 10 * 1024 * 1024 })
  return result.stdout.trim()
}

async function gitRaw(cwd: string, args: string[]): Promise<string> {
  const result = await runGit(['-C', cwd, ...args], { maxBuffer: 10 * 1024 * 1024 })
  return result.stdout
}

export interface PreparedWorkspace {
  path: string
  isolation: 'shared' | 'git_worktree'
  basePath: string
  initialHead?: string
}

export async function detectGitRoot(workspace: string): Promise<string | undefined> {
  try { return await git(workspace, ['rev-parse', '--show-toplevel']) } catch (error) {
    // Sem Git no computador não dá para dizer que a pasta não é um repositório.
    if (isGitMissingError(error)) throw error
    return undefined
  }
}

/** SHA do HEAD atual do repositório do workspace; `undefined` fora do Git. */
export async function readBaseSha(workspace: string): Promise<string | undefined> {
  const root = await detectGitRoot(workspace)
  return root ? git(root, ['rev-parse', 'HEAD']) : undefined
}

/** Pasta onde nascem as áreas isoladas das tarefas. O Main aponta para dentro do userData; testes usam o tmpdir. */
export const LEGACY_WORKTREE_ROOT = join(tmpdir(), 'mirante-sabia-worktrees')
let worktreeRoot = LEGACY_WORKTREE_ROOT
export function configureWorktreeRoot(path: string) { worktreeRoot = path }
export const worktreeRootPath = () => worktreeRoot

/** Pasta do repositório dentro da raiz: nome legível + hash do caminho, para dois repos com o mesmo nome não colidirem. */
export const repositoryFolder = (root: string) => {
  // O Git no Windows devolve `C:/...`; o realpath do Node devolve `C:\...`. O hash precisa do mesmo texto.
  let canonical = root
  try { canonical = realpathSync.native(root) } catch { /* ainda não existe: usa o caminho recebido */ }
  const key = process.platform === 'win32' ? canonical.replace(/\//g, '\\').toLowerCase() : canonical
  return `${basename(canonical)}-${createHash('sha256').update(key).digest('hex').slice(0, 8)}`
}

async function isGitIgnored(cwd: string, relativePath: string): Promise<boolean> {
  try {
    await runGit(['-C', cwd, 'check-ignore', '-q', '--no-index', '--', relativePath])
    return true
  } catch {
    return false
  }
}

/**
 * Compartilha `node_modules` da raiz na worktree isolada apenas quando o próprio Git
 * ignora o diretório na raiz, garantindo que `verificationCommand` funcione sem sujar commits.
 */
async function linkIgnoredDependencies(root: string, worktreePath: string): Promise<void> {
  const source = join(root, 'node_modules')
  const target = join(worktreePath, 'node_modules')
  if (!existsSync(source) || existsSync(target)) return
  if (!(await isGitIgnored(root, 'node_modules/package.json'))) return
  try {
    await symlink(source, target, process.platform === 'win32' ? 'junction' : 'dir')
  } catch { /* fallback seguro quando o sistema de arquivos não permite symlink */ }
}

function isLinkedRootNodeModules(workspace: PreparedWorkspace): boolean {
  const target = join(workspace.path, 'node_modules')
  const expected = join(workspace.basePath, 'node_modules')
  try {
    // realpath.native resolve symlink, junction e o nome curto 8.3 do Windows (RUNNER~1).
    const linked = realpathSync.native(target)
    const source = realpathSync.native(expected)
    return process.platform === 'win32' ? linked.toLowerCase() === source.toLowerCase() : linked === source
  } catch {
    return false
  }
}

const MAX_INCLUDE_ENTRIES = 50
const INCLUDED_RECORD = 'mirante-materialized'

/** Entrada do `.worktreeinclude` (mesmo formato do Orca): caminho relativo, sem `..`, sem curinga. */
export function parseWorktreeInclude(text: string): string[] {
  const entries: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const entry = normalize(line.replace(/\/+$/, ''))
    if (isAbsolute(entry) || entry === '.' || entry.split(sep).includes('..') || /[*?[\]]/.test(entry)) continue
    if (!entries.includes(entry)) entries.push(entry)
    if (entries.length >= MAX_INCLUDE_ENTRIES) break
  }
  return entries
}

export async function readWorktreeInclude(workspace: string): Promise<{ root?: string; entries: string[]; worktreeRoot: string }> {
  // Tela de Configurações: sem Git, abre sem as opções dele. O aviso fica no painel do projeto.
  const root = await detectGitRoot(workspace).catch(() => undefined)
  if (!root) return { entries: [], worktreeRoot: worktreeRootPath() }
  let entries: string[] = []
  try {
    entries = parseWorktreeInclude(await readFile(join(root, '.worktreeinclude'), 'utf8'))
  } catch { /* arquivo opcional */ }
  return { root, entries, worktreeRoot: worktreeRootPath() }
}

export async function writeWorktreeInclude(workspace: string, rawEntries: readonly string[]): Promise<string[]> {
  const root = await detectGitRoot(workspace)
  if (!root) throw new Error('O workspace selecionado não é um repositório Git.')
  const entries = parseWorktreeInclude(rawEntries.join('\n'))
  const content = entries.length
    ? `# Arquivos ignorados pelo Git copiados para novos worktrees (formato .worktreeinclude)\n${entries.join('\n')}\n`
    : ''
  await writeFile(join(root, '.worktreeinclude'), content, 'utf8')
  return entries
}

const gitDir = (path: string) => git(path, ['rev-parse', '--absolute-git-dir'])

/**
 * Copia para a área isolada o que o `.worktreeinclude` da raiz listar (ex.: `.env`). Só entra o que o Git
 * ignora na origem, e o que entrou fica anotado no gitdir do worktree para o commit da entrega nunca levar
 * nada disso. Falha aqui não impede a execução: a área só fica menos pronta.
 */
async function copyWorktreeIncludes(root: string, path: string): Promise<string[]> {
  const exists = async (target: string) => { try { await lstat(target); return true } catch { return false } }
  let include: string[] = []
  try { include = parseWorktreeInclude(await readFile(join(root, '.worktreeinclude'), 'utf8')) } catch { return [] }
  const copied: string[] = []
  for (const entry of include) {
    try {
      const source = join(root, entry)
      const target = join(path, entry)
      if (!(await exists(source)) || await exists(target)) continue
      if (!(await isGitIgnored(root, (await lstat(source)).isDirectory() ? `${entry}/` : entry))) continue
      await mkdir(join(target, '..'), { recursive: true })
      await cp(source, target, { recursive: true, verbatimSymlinks: true, errorOnExist: false, force: false })
      copied.push(entry)
    } catch (error) { console.warn(`Não foi possível copiar ${entry} para a área isolada.`, error) }
  }
  if (copied.length) {
    try { await writeFile(join(await gitDir(path), INCLUDED_RECORD), copied.join('\n') + '\n', 'utf8') } catch { /* sem registro: o .gitignore ainda protege */ }
  }
  return copied
}

/**
 * Pathspecs que o commit da entrega exclui: o link de `node_modules` (que `node_modules/` com barra não
 * ignora, por ser link e não pasta) e o que o `.worktreeinclude` trouxe e o Git não ignoraria sozinho.
 * Citar caminho já ignorado é desnecessário, e só o que não é ignorado entra na lista.
 */
async function deliveryExcludes(workspace: PreparedWorkspace): Promise<string[]> {
  // No Windows a junction de node_modules nem sempre casa com `:(exclude,top)`; `:!node_modules` cobre os dois.
  const excludes = isLinkedRootNodeModules(workspace) ? [':(exclude,top)node_modules', ':!node_modules'] : []
  let recorded: string[] = []
  try { recorded = (await readFile(join(await gitDir(workspace.path), INCLUDED_RECORD), 'utf8')).split('\n').filter(Boolean) } catch { /* sem registro */ }
  for (const entry of recorded) if (!(await isGitIgnored(workspace.path, entry))) excludes.push(`:(exclude,top)${entry}`)
  return excludes
}

/** `baseSha` fixa a base: duas cópias de um lote partem do mesmo commit mesmo se o HEAD andar no meio. */
export async function prepareWriterWorkspace(workspace: string, executionId: string, baseSha?: string): Promise<PreparedWorkspace> {
  const root = await detectGitRoot(workspace)
  if (!root) return { path: workspace, basePath: workspace, isolation: 'shared' }
  const initialHead = baseSha ?? await git(root, ['rev-parse', 'HEAD'])
  const parent = join(worktreeRoot, repositoryFolder(root))
  const path = join(parent, executionId)
  await mkdir(parent, { recursive: true })
  await git(root, ['worktree', 'add', '--detach', path, initialHead])
  await linkIgnoredDependencies(root, path)
  await copyWorktreeIncludes(root, path)
  return { path, basePath: root, isolation: 'git_worktree', initialHead }
}

async function gitIdentityArgs(cwd: string): Promise<string[]> {
  const args: string[] = []
  let name = ''
  let email = ''
  try { name = await git(cwd, ['config', 'user.name']) } catch { /* fallback below */ }
  try { email = await git(cwd, ['config', 'user.email']) } catch { /* fallback below */ }
  if (!name) args.push('-c', 'user.name=Mirante Sabiá')
  if (!email) args.push('-c', 'user.email=sabia@local')
  return args
}

/** HEAD atual de uma worktree isolada. */
export const readWorktreeHead = (path: string): Promise<string> => git(path, ['rev-parse', 'HEAD'])

/**
 * Devolve a worktree isolada ao commit entregue depois do teste do projeto.
 * Só vale para worktree própria (nunca a pasta do usuário) e não apaga arquivos novos.
 */
export async function restoreIsolatedHead(workspace: PreparedWorkspace, sha: string): Promise<void> {
  if (workspace.isolation !== 'git_worktree' || workspace.path === workspace.basePath) return
  await git(workspace.path, ['reset', '--hard', sha])
}

/** Arquivos novos (não ignorados) da worktree, relativos a ela. */
export async function listUntrackedFiles(path: string): Promise<string[]> {
  const out = await gitRaw(path, ['ls-files', '--others', '--exclude-standard', '-z'])
  return out.split('\0').filter(Boolean)
}

/**
 * Remove só os arquivos novos (não ignorados) que não estavam em `before`, dentro da worktree isolada.
 * Nunca segue link simbólico para fora da pasta: um link é removido como link e a pasta onde ele aponta fica.
 */
export async function removeNewUntracked(workspace: PreparedWorkspace, before: ReadonlySet<string>): Promise<string[]> {
  if (workspace.isolation !== 'git_worktree' || workspace.path === workspace.basePath) return []
  const root = await realpath(workspace.path)
  const removed: string[] = []
  for (const file of await listUntrackedFiles(workspace.path)) {
    if (before.has(file) || isAbsolute(file) || file.split(/[\\/]/).includes('..')) continue
    const target = join(workspace.path, file)
    let parent: string
    try { parent = await realpath(dirname(target)) } catch { continue }
    if (parent !== root && !parent.startsWith(root + sep)) continue
    await rm(target, { force: true })
    removed.push(file)
  }
  return removed
}

/** Um título cortado na tela não pode ser tudo o que fica no histórico: a frase inteira vai no corpo. */
export function commitMessageArgs(prefix: string, title: string, objective = ''): string[] {
  const subject = `${prefix}: ${title}`
  const firstLine = objective.split(/\r?\n/).find((line) => line.trim())?.trim().replace(/\s+/g, ' ')
  return title.endsWith('…') && firstLine ? ['-m', subject, '-m', redact(firstLine)] : ['-m', subject]
}

export async function commitWriterWorkspace(workspace: PreparedWorkspace, taskTitle: string, commitPrefix = 'mirante', objective?: string): Promise<string | undefined> {
  if (workspace.isolation !== 'git_worktree') return undefined
  const excludes = await deliveryExcludes(workspace)
  const excludeArgs = excludes.length ? ['--', '.', ...excludes] : []
  const hasDirty = Boolean(await git(workspace.path, ['status', '--porcelain', ...excludeArgs]))
  const workspaceHead = await git(workspace.path, ['rev-parse', 'HEAD'])
  const hasAheadCommits = Boolean(workspace.initialHead && workspaceHead !== workspace.initialHead)
  if (!hasDirty && !hasAheadCommits) return undefined
  const aheadCount = hasAheadCommits ? Number(await git(workspace.path, ['rev-list', '--count', `${workspace.initialHead}..HEAD`])) : 0
  // HEAD diferente da base mas sem commits à frente (ex.: recuado) e sem alterações: não há o que commitar.
  if (!hasDirty && aheadCount === 0) return undefined
  if (!hasDirty && aheadCount === 1) return workspaceHead
  if (aheadCount > 1 && workspace.initialHead) {
    await git(workspace.path, ['reset', '--soft', workspace.initialHead])
  }
  if (hasDirty) await git(workspace.path, ['add', '-A', ...excludeArgs])
  // Commits que se anulam (ou alterações só ignoradas) deixam o índice igual à base: `git commit` falharia.
  if (aheadCount !== 1 && !(await git(workspace.path, ['diff', '--cached', '--name-only']))) return undefined
  const prefix = commitPrefix.trim().replace(/[\r\n]+/g, '') || 'mirante'
  const commitArgs = aheadCount === 1
    ? ['commit', '--amend', ...commitMessageArgs(prefix, taskTitle, objective)]
    : ['commit', ...commitMessageArgs(prefix, taskTitle, objective)]
  const identityArgs = await gitIdentityArgs(workspace.basePath)
  await git(workspace.path, [...identityArgs, ...commitArgs])
  return git(workspace.path, ['rev-parse', 'HEAD'])
}

const MAX_EVIDENCE_FILES = 200

/** Junta `--name-status -z` e `--numstat -z` (sem detecção de rename) na lista estruturada. */
export function parseFileChanges(nameStatus: string, numstat: string): EvidenceFile[] {
  const counts = new Map<string, { additions?: number; deletions?: number }>()
  for (const entry of numstat.split('\0').filter(Boolean)) {
    const [add, del, ...rest] = entry.split('\t')
    const path = rest.join('\t')
    if (path) counts.set(path, add === '-' || del === '-' ? {} : { additions: Number(add), deletions: Number(del) })
  }
  const parts = nameStatus.split('\0').filter(Boolean)
  const files: EvidenceFile[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const code = parts[i][0]
    const path = parts[i + 1]
    const status = code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified'
    files.push({ path: redactBounded(path, 500), status, ...(counts.get(path) ?? {}) })
  }
  return files.slice(0, MAX_EVIDENCE_FILES)
}

export async function inspectWriterCommit(workspace: PreparedWorkspace, commitSha: string): Promise<{ files: string[]; fileChanges: EvidenceFile[]; stat: string; patch: string; command: string }> {
  const baseRef = workspace.initialHead ?? `${commitSha}^`
  const [names, nameStatus, numstat, stat, patch] = await Promise.all([
    git(workspace.path, ['diff', '--name-only', baseRef, commitSha]),
    gitRaw(workspace.path, ['diff', '--name-status', '--no-renames', '-z', baseRef, commitSha]),
    gitRaw(workspace.path, ['diff', '--numstat', '--no-renames', '-z', baseRef, commitSha]),
    git(workspace.path, ['diff', '--stat', baseRef, commitSha]),
    git(workspace.path, ['diff', '--no-ext-diff', '--unified=3', baseRef, commitSha])
  ])
  const safePatch = redact(patch)
  return {
    files: names.split('\n').map((item) => item.trim()).filter(Boolean), fileChanges: parseFileChanges(nameStatus, numstat), stat: redact(stat),
    patch: safePatch.length > 60_000 ? `${safePatch.slice(0, 60_000)}\n… diff truncado` : safePatch,
    command: `git diff ${baseRef} ${commitSha}`
  }
}

export async function integrateWriterCommit(basePath: string, commitSha: string): Promise<void> {
  if (await git(basePath, ['status', '--porcelain'])) throw new Error('O workspace principal possui alterações não commitadas; preserve ou confirme essas alterações antes de integrar.')
  const identityArgs = await gitIdentityArgs(basePath)
  try {
    await git(basePath, [...identityArgs, 'cherry-pick', commitSha])
  } catch (error) {
    try { await git(basePath, ['cherry-pick', '--abort']) } catch { /* no cherry-pick state to abort */ }
    throw new Error(`A integração encontrou conflitos e foi revertida com segurança: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export interface IntegrationTargetInspection {
  targetBranch: string
  targetHeadSha: string
  targetDirty: boolean
  targetDetached: boolean
  sourceCommitExists: boolean
  sourceWorktreeHeadSha?: string
  commitSummary: string
}

export interface VerifiedIntegrationInput {
  basePath: string
  worktreePath?: string
  expectedTargetBranch: string
  expectedSourceSha: string
  expectedTargetHeadSha: string
}

export interface VerifiedIntegrationResult {
  targetBranch: string
  targetHeadBefore: string
  targetHeadAfter: string
  sourceCommitSha: string
}

export async function inspectIntegrationTarget(basePath: string, sourceCommitSha: string, worktreePath?: string): Promise<IntegrationTargetInspection> {
  const rawBranch = await git(basePath, ['rev-parse', '--abbrev-ref', 'HEAD'])
  const targetDetached = rawBranch === 'HEAD'
  const targetBranch = targetDetached ? '' : rawBranch
  const targetHeadSha = await git(basePath, ['rev-parse', 'HEAD'])
  const targetDirty = Boolean(await git(basePath, ['status', '--porcelain']))
  let sourceCommitExists = false
  let commitSummary = ''
  try {
    await git(basePath, ['rev-parse', '--verify', `${sourceCommitSha}^{commit}`])
    sourceCommitExists = true
    commitSummary = await git(basePath, ['show', '--stat', '--format=%s', '-n', '1', sourceCommitSha])
  } catch {
    sourceCommitExists = false
  }
  let sourceWorktreeHeadSha: string | undefined
  if (worktreePath && existsSync(worktreePath)) {
    try {
      sourceWorktreeHeadSha = await git(worktreePath, ['rev-parse', 'HEAD'])
    } catch { /* ignore unreadable worktree */ }
  }
  return { targetBranch, targetHeadSha, targetDirty, targetDetached, sourceCommitExists, sourceWorktreeHeadSha, commitSummary }
}

export async function integrateWriterCommitVerified(input: VerifiedIntegrationInput): Promise<VerifiedIntegrationResult> {
  const { basePath, worktreePath, expectedTargetBranch, expectedSourceSha, expectedTargetHeadSha } = input
  const rawBranch = await git(basePath, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (rawBranch === 'HEAD') {
    throw new Error('O repositório de destino está em HEAD destacado (detached). Faça checkout da branch local desejada antes de integrar.')
  }
  if (rawBranch !== expectedTargetBranch) {
    throw new Error(`A branch local atual (${rawBranch}) não corresponde à branch de destino confirmada (${expectedTargetBranch}). Nenhuma alteração foi aplicada.`)
  }
  if (await git(basePath, ['status', '--porcelain'])) {
    throw new Error('O workspace de destino possui alterações não commitadas; preserve ou confirme essas alterações antes de integrar.')
  }
  const currentHead = await git(basePath, ['rev-parse', 'HEAD'])
  if (currentHead !== expectedTargetHeadSha) {
    throw new Error(`O HEAD da branch ${expectedTargetBranch} mudou (${currentHead.slice(0, 8)} ≠ ${expectedTargetHeadSha.slice(0, 8)}). Recarregue a revisão e confirme novamente antes de integrar.`)
  }
  try {
    await git(basePath, ['rev-parse', '--verify', `${expectedSourceSha}^{commit}`])
  } catch {
    throw new Error(`O SHA de origem (${expectedSourceSha.slice(0, 8)}) não foi encontrado no repositório local.`)
  }
  if (worktreePath && existsSync(worktreePath)) {
    const worktreeHead = await git(worktreePath, ['rev-parse', 'HEAD'])
    if (worktreeHead !== expectedSourceSha) {
      throw new Error(`O SHA de origem do worktree mudou (${worktreeHead.slice(0, 8)} ≠ ${expectedSourceSha.slice(0, 8)}). Recarregue a revisão antes de integrar.`)
    }
  }
  const identityArgs = await gitIdentityArgs(basePath)
  try {
    await git(basePath, [...identityArgs, 'cherry-pick', expectedSourceSha])
  } catch {
    // Nunca usa reset --hard: apagaria uma edição feita pela pessoa entre a checagem e o conflito.
    let restored = false
    try {
      await git(basePath, ['cherry-pick', '--abort'])
      restored = await git(basePath, ['rev-parse', 'HEAD']) === currentHead && !await git(basePath, ['status', '--porcelain'])
    } catch { /* relatado abaixo */ }
    throw new Error(restored
      ? `A integração encontrou conflitos na branch ${expectedTargetBranch}. O destino foi restaurado ao estado anterior (${currentHead.slice(0, 8)}) e o worktree de origem foi preservado.`
      : `A integração falhou na branch ${expectedTargetBranch} e não foi possível desfazer tudo automaticamente. Nada foi apagado: confira git status no projeto; o estado anterior era ${currentHead.slice(0, 8)} e o worktree de origem foi preservado.`)
  }
  const targetHeadAfter = await git(basePath, ['rev-parse', 'HEAD'])
  return { targetBranch: rawBranch, targetHeadBefore: currentHead, targetHeadAfter, sourceCommitSha: expectedSourceSha }
}

export async function removeWriterWorkspace(workspace: PreparedWorkspace, options: { force?: boolean; ensureClean?: () => Promise<boolean> } = {}): Promise<void> {
  if (workspace.isolation !== 'git_worktree') return
  if ((options.force === false && !options.ensureClean) || (options.ensureClean && !await options.ensureClean())) throw new Error('A pasta mudou antes da remoção.')
  await git(workspace.basePath, ['worktree', 'remove', ...(options.force === false ? [] : ['--force']), workspace.path])
}

/** Preserva um commit antes da remoção manual de uma worktree gerenciada. */
export async function guardWorktreeHead(basePath: string, executionId: string, head: string): Promise<void> {
  if (!/^[\w-]+$/.test(executionId)) throw new Error('Id de execução inválido para guardar a entrega.')
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(head)) throw new Error('HEAD inválido para guardar a entrega.')
  await git(basePath, ['update-ref', `refs/mirante/guardado/${executionId}`, head])
}

/** Remove do Git os registros de worktrees cuja pasta sumiu (ex.: o sistema limpou a pasta temporária). */
export async function pruneWorktreeRegistrations(basePath: string): Promise<void> {
  await git(basePath, ['worktree', 'prune'])
}
