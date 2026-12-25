import { execFile } from 'node:child_process'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { projectEvents } from '../core/projector'
import { LEGACY_PROJECT_ID, type Project } from '../shared/domain'
import type { EventBus } from '../core/event-bus'
import type { ProjectInspection, ProjectList, ProjectSummary } from '../shared/bridge'
import { assertGitAvailable, isGitAvailable } from './git-check'
import { activateProject, closedProjectIds, forgetProject, getActiveProjectId, isKnownProject, knownProjectIds } from './active-project'
import { createProject, seedDefaultSquad } from './command-service'
import { summarizeProject } from './project-summary'

const runFile = promisify(execFile)

export const rejectPath = (reason: string) => new Error(`project path rejected: ${reason}`)

export interface ProjectServiceDeps {
  bus: EventBus
  /** Abre o seletor nativo; null = cancelado. */
  pickFolder: () => Promise<string | null>
  /** Execuções em andamento do projeto: com alguma, ele não sai da faixa. Trocar de foco nunca é bloqueado. */
  runningIn?: (projectId: string) => number
  /** Chamado depois da troca de ID (ex.: fechar terminais do projeto anterior). */
  onSwitched?: (projectId: string) => void
}

/** Canoniza e valida uma pasta escolhida no Main. Nunca roda git init. */
export async function validateProjectFolder(candidate: string): Promise<string> {
  if (typeof candidate !== 'string' || !candidate.trim() || !isAbsolute(candidate)) throw rejectPath('caminho inválido')
  let canonical: string
  try {
    canonical = await realpath(candidate)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    throw rejectPath(code === 'EACCES' || code === 'EPERM' ? 'sem permissão para ler a pasta' : 'pasta não existe')
  }
  try {
    if (!(await stat(canonical)).isDirectory()) throw rejectPath('não é uma pasta')
  } catch (error) {
    if ((error as Error).message.startsWith('project path rejected')) throw error
    throw rejectPath('sem permissão para ler a pasta')
  }
  await assertGitAvailable()
  let top: string
  try {
    top = (await runFile('git', ['-C', canonical, 'rev-parse', '--show-toplevel'], { timeout: 10_000 })).stdout.trim()
  } catch {
    throw rejectPath('não é um repositório Git')
  }
  if ((await realpath(top).catch(() => top)) !== canonical) throw rejectPath('escolha a raiz do repositório Git')
  try {
    await runFile('git', ['-C', canonical, 'rev-parse', '--verify', '--quiet', 'HEAD'], { timeout: 10_000 })
  } catch {
    throw rejectPath('repositório Git sem commits')
  }
  return canonical
}

const DEFAULT_NPM_TEST_PLACEHOLDER = 'echo "Error: no test specified" && exit 1'

/** Inspeciona somente leitura: Git, branch, alterações locais e sugestão de teste. Nunca executa git init. */
export async function inspectProjectFolder(workspacePath?: string): Promise<ProjectInspection> {
  if (!(await isGitAvailable())) return { ...(workspacePath ? { workspacePath } : {}), hasGit: false, gitMissing: true }
  if (!workspacePath) return { hasGit: false }
  let hasGit = false
  try {
    const out = (await runFile('git', ['-C', workspacePath, 'rev-parse', '--is-inside-work-tree'], { timeout: 5_000 })).stdout.trim()
    hasGit = out === 'true'
  } catch {
    hasGit = false
  }
  let suggestedVerificationCommand: string | undefined
  try {
    const pkg = JSON.parse(await readFile(join(workspacePath, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }
    const testScript = typeof pkg?.scripts?.test === 'string' ? pkg.scripts.test.trim() : ''
    if (testScript && testScript !== DEFAULT_NPM_TEST_PLACEHOLDER) suggestedVerificationCommand = 'npm test'
  } catch { /* sem package.json ou inválido */ }

  if (!hasGit) return { workspacePath, hasGit: false, ...(suggestedVerificationCommand ? { suggestedVerificationCommand } : {}) }

  let branch: string | undefined
  try {
    const rawBranch = (await runFile('git', ['-C', workspacePath, 'rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 5_000 })).stdout.trim()
    branch = rawBranch === 'HEAD' ? 'HEAD desanexado' : rawBranch || undefined
  } catch { /* repositório sem HEAD */ }

  let localChangesCount: number | undefined
  try {
    const status = (await runFile('git', ['-C', workspacePath, 'status', '--porcelain'], { timeout: 5_000 })).stdout
    localChangesCount = status.split('\n').map((line) => line.trim()).filter(Boolean).length
  } catch { /* falha de leitura de status */ }

  return {
    workspacePath,
    hasGit: true,
    ...(branch ? { branch } : {}),
    ...(localChangesCount === undefined ? {} : { localChangesCount }),
    ...(suggestedVerificationCommand ? { suggestedVerificationCommand } : {})
  }
}

async function projectOf(bus: EventBus, projectId: string): Promise<Project | undefined> {
  return projectEvents(await bus.list(projectId)).projects[projectId]
}

const squadInFlight = new Map<string, Promise<void>>()

/**
 * Projetos criados antes do squad padrão (ex.: "Abrir pasta" antigo) ficam sem Mirante, Dev e Reviewer.
 * Cria o squad só se o projeto existe e tem ZERO agentes; qualquer agente já presente deixa tudo como está.
 * Chamadas simultâneas para o mesmo projeto compartilham a mesma execução.
 */
export function ensureDefaultSquad(bus: EventBus, projectId: string): Promise<void> {
  const running = squadInFlight.get(projectId)
  if (running) return running
  const work = (async () => {
    const state = projectEvents(await bus.list(projectId))
    if (!state.projects[projectId]) return
    if (Object.values(state.agents).some((agent) => agent.projectId === projectId)) return
    await seedDefaultSquad(bus, projectId, new Date().toISOString())
  })().finally(() => { squadInFlight.delete(projectId) })
  squadInFlight.set(projectId, work)
  return work
}

export function createProjectService({ bus, pickFolder, runningIn, onSwitched }: ProjectServiceDeps) {
  let queue: Promise<unknown> = Promise.resolve()
  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => undefined)
    return next
  }

  const activate = async (projectId: string) => {
    const previous = getActiveProjectId()
    await ensureDefaultSquad(bus, projectId)
    await activateProject(projectId)
    if (previous !== projectId) onSwitched?.(projectId)
  }

  /** Abre (ou retoma) o projeto de uma pasta já escolhida. Serializado: mesma pasta real = um projeto. */
  const openFolder = (candidate: string): Promise<Project> => serialized(async () => {
    const canonical = await validateProjectFolder(candidate)
    // Fechados também contam: reabrir a pasta recupera o mesmo projeto, com histórico.
    for (const id of new Set([...knownProjectIds(), ...closedProjectIds(), LEGACY_PROJECT_ID])) {
      const known = await projectOf(bus, id)
      if (known?.workspacePath === canonical) {
        await activate(id)
        return known
      }
    }
    const { projectId } = await createProject(bus, { name: basename(canonical) || canonical, workspacePath: canonical })
    await activate(projectId)
    return (await projectOf(bus, projectId))!
  })

  return {
    async list(): Promise<ProjectList> {
      const activeId = getActiveProjectId()
      const active = await projectOf(bus, activeId)
      if (!active) throw new Error('project rejected: projeto ativo não existe')
      const now = Date.now()
      const open: ProjectSummary[] = []
      const known = knownProjectIds()
      // Legado sempre listado: é o caminho de volta para a tarefa inicial.
      const ids = known.includes(LEGACY_PROJECT_ID) ? known : [...known, LEGACY_PROJECT_ID]
      for (const id of ids) {
        const events = await bus.list(id)
        const project = projectEvents(events).projects[id]
        if (project) open.push({ project, ...summarizeProject(id, events, now) })
      }
      return { active, recent: open.map((item) => item.project), open }
    },
    close(rawId: unknown): Promise<void> {
      return serialized(async () => {
        if (typeof rawId !== 'string' || !isKnownProject(rawId)) throw new Error('project rejected: projeto recente desconhecido')
        if (rawId === LEGACY_PROJECT_ID) throw new Error('project rejected: o projeto inicial não sai da lista')
        if ((runningIn?.(rawId) ?? 0) > 0) throw new Error('project rejected: há execuções em andamento neste projeto')
        await forgetProject(rawId)
        const next = getActiveProjectId()
        await ensureDefaultSquad(bus, next)
      })
    },
    async choose(): Promise<Project | null> {
      const folder = await pickFolder()
      if (!folder) return null
      return openFolder(folder)
    },
    resume(rawId: unknown): Promise<Project> {
      return serialized(async () => {
        if (typeof rawId !== 'string' || !isKnownProject(rawId)) throw new Error('project rejected: projeto recente desconhecido')
        const project = await projectOf(bus, rawId)
        if (!project) throw new Error('project rejected: projeto recente desconhecido')
        // O projeto legado (tarefa inicial) volta sempre, mesmo sem pasta: Victor não perde acesso a ele.
        if (rawId === LEGACY_PROJECT_ID) {
          await activate(rawId)
          return project
        }
        if (!project.workspacePath) throw new Error('project rejected: projeto recente desconhecido')
        const canonical = await validateProjectFolder(project.workspacePath)
        if (canonical !== project.workspacePath) throw rejectPath('a pasta do projeto mudou de lugar')
        await activate(rawId)
        return project
      })
    },
    async inspect(): Promise<ProjectInspection> {
      const active = await projectOf(bus, getActiveProjectId())
      return inspectProjectFolder(active?.workspacePath)
    },
    openFolder
  }
}

export type ProjectService = ReturnType<typeof createProjectService>

/** IPC: o renderer só chama list/choose/resume/close/inspect; nenhum caminho cru entra pelo IPC. */
export function registerProjectIpc(ipc: { handle: (channel: string, listener: (event: unknown, ...args: any[]) => unknown) => void }, service: ProjectService) {
  ipc.handle('mirante:projects:list', () => service.list())
  ipc.handle('mirante:projects:choose', async (_event, ...args) => {
    if (args.length) throw rejectPath('caminho inválido')
    return service.choose()
  })
  ipc.handle('mirante:projects:resume', (_event, id: unknown) => service.resume(id))
  ipc.handle('mirante:projects:close', (_event, id: unknown) => service.close(id))
  ipc.handle('mirante:projects:inspect', async (_event, ...args) => {
    if (args.length) throw rejectPath('caminho inválido')
    return service.inspect()
  })
}
