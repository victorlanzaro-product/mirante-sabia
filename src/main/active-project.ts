import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { LEGACY_PROJECT_ID } from '../shared/domain'

/** Projeto ativo do Main: fonte única do escopo de todos os serviços. O renderer nunca escolhe um id arbitrário. */
export interface ProjectRegistryState { activeId: string; recent: string[] }

let state: ProjectRegistryState = { activeId: LEGACY_PROJECT_ID, recent: [] }
let storePath: string | undefined
const listeners = new Set<(projectId: string) => void>()

export const getActiveProjectId = () => state.activeId
export const knownProjectIds = () => [...state.recent]
export const isKnownProject = (projectId: string) => projectId === LEGACY_PROJECT_ID || state.recent.includes(projectId)

export function onActiveProjectChange(listener: (projectId: string) => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Ativa um projeto já validado pelo Main e o põe no topo dos recentes (sem duplicar). */
export async function activateProject(projectId: string): Promise<void> {
  const changed = state.activeId !== projectId
  const next = { activeId: projectId, recent: [projectId, ...state.recent.filter((id) => id !== projectId)] }
  await persist(next)
  state = next
  if (changed) listeners.forEach((listener) => listener(projectId))
}

/** Carrega ativo e recentes do disco; arquivo ausente ou corrompido volta ao projeto legado. */
export async function loadProjectRegistry(path: string): Promise<ProjectRegistryState> {
  storePath = path
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as Partial<ProjectRegistryState>
    const recent = Array.isArray(raw.recent) ? [...new Set(raw.recent.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))] : []
    const activeId = typeof raw.activeId === 'string' && (raw.activeId === LEGACY_PROJECT_ID || recent.includes(raw.activeId)) ? raw.activeId : LEGACY_PROJECT_ID
    state = { activeId, recent }
  } catch {
    state = { activeId: LEGACY_PROJECT_ID, recent: [] }
  }
  return { ...state, recent: [...state.recent] }
}

/** Volta ao ativo legado se o persistido não existir mais no event log. */
export function fallbackToLegacy() { state = { ...state, activeId: LEGACY_PROJECT_ID } }

async function persist(next: ProjectRegistryState) {
  if (!storePath) return
  await mkdir(dirname(storePath), { recursive: true })
  const temp = `${storePath}.tmp`
  await writeFile(temp, JSON.stringify(next), 'utf8')
  await rename(temp, storePath)
}

/** projectId vindo do renderer: ausente = ativo; qualquer outro valor diferente do ativo é recusado. */
export function ipcProjectId(value: unknown): string {
  if (value === undefined || value === null) return state.activeId
  if (value !== state.activeId) throw new Error('project rejected: projectId não é o projeto ativo')
  return value
}

export function ipcScoped<T>(input: T): T & { projectId: string } {
  const projectId = ipcProjectId((input as { projectId?: unknown } | undefined)?.projectId)
  return { ...(input as object), projectId } as T & { projectId: string }
}

/** Só para testes. */
export function resetActiveProjectForTests() {
  state = { activeId: LEGACY_PROJECT_ID, recent: [] }
  storePath = undefined
  listeners.clear()
}
