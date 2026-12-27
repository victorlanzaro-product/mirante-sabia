import type { EventType } from '../shared/domain'

/**
 * O que continua quando a pessoa apaga o histórico: o projeto e a configuração dele.
 * Tipo novo de evento some por padrão; só entra aqui o que não conta conversa, tarefa nem auditoria.
 */
export const KEPT_ON_HISTORY_DELETION: readonly EventType[] = [
  'project.created', 'project.configured', 'project.workspace.selected', 'project.runtime.profile.selected',
  'project.verification.changed', 'project.allowed_commands.changed', 'project.models.changed',
  'specialist.registered', 'agent.created', 'agent.configured', 'agent.runtime.changed', 'connection.created', 'policy.configured'
]
