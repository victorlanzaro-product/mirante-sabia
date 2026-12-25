import type { EventBus } from '../core/event-bus'
import { projectEvents } from '../core/projector'
import type { DeleteHistoryResult } from '../shared/privacy'

/** Apaga o histórico do projeto só quando nada dele ainda vai gravar: senão o texto apagado voltaria. */
export async function deleteProjectHistory(bus: EventBus, projectId: string, isWorking: (projectId: string) => boolean): Promise<DeleteHistoryResult> {
  const { executions } = projectEvents(await bus.list(projectId))
  const live = Object.values(executions).some(({ status }) => ['queued', 'starting', 'running'].includes(status))
  // Daqui até o fim é síncrono: nenhum trabalho começa entre a checagem e a remoção.
  if (live || bus.isWorking(projectId) || isWorking(projectId)) return { ok: false, reason: 'busy' }
  return { ok: true, oldCopies: bus.deleteHistory(projectId) }
}
