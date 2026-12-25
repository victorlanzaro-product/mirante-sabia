import type { EventBus } from '../core/event-bus'
import { TOOL_COMPANIES } from '../shared/privacy'
import type { createFeedbackService } from './feedback-service'
import { deleteProjectHistory } from './history-service'

export interface PrivacyIpcDependencies {
  bus: EventBus
  /** Aceita só o projeto ativo. */
  projectId(value: unknown): string
  isWorking(projectId: string): boolean
  onDeleted(projectId: string): void
  feedback: ReturnType<typeof createFeedbackService>
  dataFolder: string
  openPath(path: string): Promise<string>
  openExternal(url: string): Promise<void>
}

export function registerPrivacyIpc(ipc: { handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void }, deps: PrivacyIpcDependencies) {
  ipc.handle('mirante:privacy:delete-history', async (_event, value) => {
    const projectId = deps.projectId(value)
    const result = await deleteProjectHistory(deps.bus, projectId, deps.isWorking)
    if (result.ok) deps.onDeleted(projectId)
    return result
  })
  ipc.handle('mirante:privacy:old-copies', async () => deps.bus.oldCopies())
  ipc.handle('mirante:privacy:open-data-folder', async () => {
    const error = await deps.openPath(deps.dataFolder)
    if (error) throw new Error(error)
  })
  ipc.handle('mirante:privacy:open-rules', async (_event, provider) => {
    if (typeof provider !== 'string' || !Object.hasOwn(TOOL_COMPANIES, provider)) throw new Error('Ferramenta desconhecida.')
    await deps.openExternal(TOOL_COMPANIES[provider as keyof typeof TOOL_COMPANIES].rulesUrl)
  })
  ipc.handle('mirante:feedback:prepare', async (_event, input) => deps.feedback.prepare(input))
  ipc.handle('mirante:feedback:open', async (_event, id) => deps.feedback.open(id))
}
