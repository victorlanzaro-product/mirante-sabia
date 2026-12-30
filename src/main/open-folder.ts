import { execFile as nodeExecFile } from 'node:child_process'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import type { Projection } from '../core/projector'

export type EditorId = 'cursor' | 'vscode' | 'zed' | 'folder'
export interface EditorOption { id: EditorId; label: string }
export interface OpenFolderInput { projectId?: string; executionId?: string; editor: EditorId }
export interface OpenFolderScope { projectId?: string; executionId?: string }

/** A execução é consultada no projeto ativo; o caminho nunca vem do renderer. */
export function folderForScope(scope: OpenFolderScope, activeProjectId: string, state: Pick<Projection, 'projects' | 'executions'>): string {
  if (scope.projectId !== undefined && scope.projectId !== activeProjectId) throw new Error('project rejected: projectId não é o projeto ativo')
  const execution = scope.executionId ? state.executions[scope.executionId] : undefined
  if (scope.executionId && (!execution || execution.projectId !== activeProjectId)) throw new Error('Execução não encontrada neste projeto.')
  const path = execution?.workspacePath ?? state.projects[activeProjectId]?.workspacePath
  if (!path) throw new Error('A pasta do projeto não está disponível.')
  return path
}

const execFile = promisify(nodeExecFile)
const EDITORS: ReadonlyArray<{ id: Exclude<EditorId, 'folder'>; label: string; app: string }> = [
  { id: 'cursor', label: 'Cursor', app: 'Cursor.app' },
  { id: 'vscode', label: 'Visual Studio Code', app: 'Visual Studio Code.app' },
  { id: 'zed', label: 'Zed', app: 'Zed.app' }
]

export interface OpenFolderDeps {
  platform?: NodeJS.Platform
  home?: string
  exists?: (path: string) => boolean
  resolveFolder: (scope: OpenFolderScope) => Promise<string>
  openPath: (path: string) => Promise<string>
  execFile?: (command: string, args: string[]) => Promise<unknown>
}

function parseInput(input: unknown): OpenFolderInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Pedido para abrir pasta inválido.')
  const value = input as Record<string, unknown>
  if (!['cursor', 'vscode', 'zed', 'folder'].includes(String(value.editor))) throw new Error('Editor inválido.')
  if (value.projectId !== undefined && (typeof value.projectId !== 'string' || !value.projectId)) throw new Error('Projeto inválido.')
  if (value.executionId !== undefined && (typeof value.executionId !== 'string' || !value.executionId)) throw new Error('Execução inválida.')
  if (value.projectId === undefined && value.executionId === undefined) throw new Error('Informe uma execução ou um projeto.')
  // Campos extras, como `path`, nunca são usados: o Main resolve a pasta pelos ids conhecidos.
  return {
    ...(typeof value.projectId === 'string' ? { projectId: value.projectId } : {}),
    ...(typeof value.executionId === 'string' ? { executionId: value.executionId } : {}),
    editor: value.editor as EditorId
  }
}

export function createOpenFolderService(deps: OpenFolderDeps) {
  const platform = deps.platform ?? process.platform
  const paths = platform === 'win32' ? win32 : posix
  const home = deps.home ?? homedir()
  const exists = deps.exists ?? existsSync
  const run = deps.execFile ?? (async (command: string, args: string[]) => { await execFile(command, args) })
  const listEditors = (): EditorOption[] => {
    const detected: EditorOption[] = platform === 'darwin'
      ? EDITORS.filter(({ app }) => exists(paths.join('/Applications', app)) || exists(paths.join(home, 'Applications', app))).map(({ id, label }) => ({ id, label }))
      : []
    return [...detected, { id: 'folder', label: 'Abrir pasta' }]
  }
  const open = async (raw: unknown): Promise<void> => {
    const input = parseInput(raw)
    const folder = await deps.resolveFolder({ projectId: input.projectId, executionId: input.executionId })
    if (!paths.isAbsolute(folder) || paths.normalize(folder) !== folder || !exists(folder)) throw new Error('A pasta não está disponível.')
    if (input.editor === 'folder') {
      const error = await deps.openPath(folder)
      if (error) throw new Error(error)
      return
    }
    if (platform !== 'darwin') throw new Error('Este editor só pode ser aberto no macOS.')
    const editor = EDITORS.find(({ id }) => id === input.editor)
    const available = listEditors().some(({ id }) => id === input.editor)
    if (!editor || !available) throw new Error(`${editor?.label ?? 'Editor'} não encontrado.`)
    await run('/usr/bin/open', ['-a', editor.app, folder])
  }
  return { listEditors, open }
}
