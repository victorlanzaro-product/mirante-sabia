import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { LEGACY_PROJECT_ID } from '../shared/domain'

/** Projeto ativo do Main: fonte única do escopo de todos os serviços. O renderer nunca escolhe um id arbitrário. */
export interface ProjectRegistryState { activeId: string; recent: string[]; /** Fechados na faixa; reabrir a pasta recupera o mesmo projeto. */ closed?: string[] }

let state: ProjectRegistryState = { activeId: LEGACY_PROJECT_ID, recent: [] }
let storePath: string | undefined
const listeners = new Set<(projectId: string) => void>()

export const getActiveProjectId = () => state.activeId
export const knownProjectIds = () => [...state.recent]
export const closedProjectIds = () => [...(state.closed ?? [])]
export const isKnownProject = (projectId: string) => projectId === LEGACY_PROJECT_ID || state.recent.includes(projectId)

export function onActiveProjectChange(listener: (projectId: string) => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Ativa um projeto já validado pelo Main. A lista de abertos tem ordem estável: projeto novo
 * entra no fim e trocar de foco não reordena, para o atalho ⌘1–9 sempre levar ao mesmo lugar.
 */
export async function activateProject(projectId: string): Promise<void> {
  const changed = state.activeId !== projectId
  const recent = projectId === LEGACY_PROJECT_ID || state.recent.includes(projectId) ? state.recent : [...state.recent, projectId]
  const next = withClosed({ activeId: projectId, recent }, (state.closed ?? []).filter((id) => id !== projectId))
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
    const closed = Array.isArray(raw.closed) ? [...new Set(raw.closed.filter((id): id is string => typeof id === 'string' && id.trim() !== '' && !recent.includes(id)))] : []
    state = withClosed({ activeId, recent }, closed)
  } catch {
    state = { activeId: LEGACY_PROJECT_ID, recent: [] }
  }
  return { ...state, recent: [...state.recent], ...(state.closed ? { closed: [...state.closed] } : {}) }
}

/** Tira um projeto da lista de abertos. O histórico dele continua no Event Log; reabrir a pasta o traz de volta. */
export async function forgetProject(projectId: string): Promise<void> {
  if (!state.recent.includes(projectId)) return
  const recent = state.recent.filter((id) => id !== projectId)
  const activeId = state.activeId === projectId ? recent[0] ?? LEGACY_PROJECT_ID : state.activeId
  const changed = activeId !== state.activeId
  const next = withClosed({ activeId, recent }, [...(state.closed ?? []).filter((id) => id !== projectId), projectId])
  await persist(next)
  state = next
  if (changed) listeners.forEach((listener) => listener(activeId))
}

/** `closed` só aparece no arquivo quando há algum, para registros antigos continuarem idênticos. */
function withClosed(base: { activeId: string; recent: string[] }, closed: string[]): ProjectRegistryState {
  return closed.length ? { ...base, closed } : base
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
