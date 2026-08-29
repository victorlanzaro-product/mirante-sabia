# Protocolo de Eventos — v0.1

Todo evento contém `id`, `type`, `projectId`, `occurredAt`, `actorId`, `correlationId` e `payload`. Eventos são append-only. `correlationId` conecta uma solicitação do usuário à entrega e suas tentativas de revisão.

| Evento | Emissor | Payload mínimo | Efeito de projeção |
| --- | --- | --- | --- |
| `project.created` | Humano/Maestro | `name`, `goal` | adiciona projeto |
| `agent.created` | Maestro | `name`, `role`, `runtime` | adiciona agente |
| `task.created` | Maestro | `title`, `assigneeId` | adiciona tarefa draft |
| `task.started` | Runtime | `taskId` | tarefa in_progress |
| `task.completed` | Runtime | `taskId`, `artifactIds` | tarefa in_review ou completed |
| `task.failed` | Runtime | `taskId`, `reason` | tarefa failed |
| `message.sent` | Agent/Humano | `from`, `to`, `body` | adiciona Activity |
| `context.shared` | Agent | `contextId`, `audienceIds` | registra contexto disponível |
| `review.requested` | Dev | `taskId`, `reviewerId` | tarefa in_review |
| `review.completed` | Reviewer | `taskId`, `approved`, `notes` | aprovada ou devolvida ao Dev |
| `human.approval.requested` | Maestro | `taskId`, `summary` | tarefa awaiting_human |
| `human.approval.granted` | Humano | `taskId` | tarefa completed |
| `agent.status.changed` | Sistema/Runtime | `agentId`, `status` | atualiza presença do agente |

## Regras

1. Apenas Maestro cria ou reatribui tarefas nesta slice.
2. `review.requested` exige uma tarefa iniciada e um artefato candidato.
3. `review.completed` com `approved: false` emite uma mensagem de retorno e reabre a tarefa.
4. `human.approval.granted` exige uma aprovação pendente para a mesma tarefa.
5. Consumidores devem ser idempotentes por `event.id`.
