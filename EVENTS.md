# Protocolo de Eventos — Mirante Sabiá

Todo evento tem `id`, `type`, `projectId`, `actorId`, `correlationId`, `occurredAt` e `payload`
tipado por `EventPayloadMap` em `src/shared/domain.ts` — essa é a fonte de verdade; esta página é
a leitura dela.

Eventos são **append-only**. `correlationId` liga uma solicitação do operador à entrega e a todas
as tentativas de revisão. Consumidores devem ser idempotentes por `event.id`.

**Só o Main publica.** O preload expõe `events.list` e `events.subscribe`; não há `publish`. O
renderer envia comandos, o Main valida e emite o evento.

## Projeto e squad

| Evento | Payload | Efeito na projeção |
| --- | --- | --- |
| `project.created` | `project` ou `name`/`goal` | cria o projeto |
| `project.configured` | `name`, `goal` | atualiza objetivo |
| `project.workspace.selected` | `workspacePath` | fixa o workspace ativo |
| `project.runtime.profile.selected` | `provider?`, `profile`, `workspacePath` | declara perfil pessoal para provider/workspace; eventos antigos sem `provider` significam `codex-cli` |
| `specialist.registered` | `specialist` | registra definição versionada |
| `agent.created` | `agent` | adiciona agente ao roster |
| `connection.created` | `connection` | rota `delegates`, `reviews` ou `approves` |
| `agent.status.changed` | `agentId`, `status` | presença no Pixel Office |
| `agent.runtime.changed` | `agentId`, `provider`, `model?` | altera o runtime do agente para os próximos dispatches; recusado para humanos, provider não registrado ou agente com execução ativa |

## Tarefas

| Evento | Payload | Efeito na projeção |
| --- | --- | --- |
| `task.created` | título, objetivo, critérios, dependências | tarefa `draft` |
| `task.queued` | `taskId`, `reason` (`created`/`rework`) | tarefa `queued` |
| `task.started` | `taskId` | tarefa `in_progress` |
| `task.completed` | `taskId`, `artifactIds` | tarefa `completed` |
| `task.failed` | `taskId`, `reason` | tarefa `failed` |

`draft → queued → in_progress → in_review → awaiting_human → completed`. Qualquer estado ativo
pode ir para `failed`; revisão reprovada devolve a tarefa para `queued` sob o Dev.

## Execuções

| Evento | Payload | Efeito na projeção |
| --- | --- | --- |
| `execution.created` | `execution` (com `provider`, `model`, isolamento) | registra tentativa |
| `execution.starting` | `executionId`, `taskId` | execução `starting` |
| `execution.started` | `startedAt` | execução `running` |
| `execution.activity` | `executionId`, `agentId`, `taskId`, `kind`, `tool`, `target`, `command?`, `exitCode?`, `actionCount`, `status?`; kind/tool desconhecidos são saneados na projeção (tool vira `other`) | atividade atual e contagem de ações reconstruídas por replay; `actionCount` conserva quantas ferramentas começaram numa janela coalescida; alvo redigido e limitado a 120 caracteres; `command?` (só ferramenta shell, igual em Codex e Claude) é o comando completo, redigido e limitado a 500 caracteres, e `exitCode?` só existe quando o provider informa (Codex) |
| `execution.succeeded` | `summary`, `evidenceIds`, `providerThreadId`, `usage` | execução `succeeded` |
| `execution.failed` | `reason`, `providerThreadId`, `usage` | execução `failed` |
| `execution.cancelled` | `reason`, `usage` | execução `cancelled` |
| `execution.timed_out` | `reason`, `usage` | execução `timed_out` |
| `execution.commit.created` | `commitSha` | entrega commitada no worktree |
| `execution.integrated` | `commitSha`, `integratedAt` | entrega integrada ao workspace base |

`provider` ausente num evento antigo de execução é lido como `codex-cli`. `project.runtime.profile.selected` sem provider também é lido como perfil de `codex-cli`; novos eventos carregam o provider explicitamente. A projeção mantém perfis separados por provider e limpa todos quando o workspace muda. Cada `execution.created` congela provider, modelo e perfil daquela execução. `usage` só aparece quando o provider informa — custo nunca é estimado. Atividade é coalescida para no máximo um evento por agente a cada 500 ms; o Main publica e sanitiza o alvo antes de persistir.

G1 não adiciona tipos de evento. `projectAttention` deriva atenção do log existente; dispatch recusado por perfil ausente ou provider indisponível é registrado como `policy.evaluated` negado, com o agente em `resourceId`. O motivo de bloqueio usa o detalhe opcional do payload existente `agent.status.changed`.

## Evidência, contexto e mensagens

| Evento | Payload | Efeito na projeção |
| --- | --- | --- |
| `evidence.recorded` | `evidence` (comando, saída, tipo; opcionais: `files?`, `status?`, `exitCode?`) | prova verificável da entrega |
| `message.sent` | `from`, `to`, `body`, `act`, `threadId` | Activity e inbox do destinatário |
| `context.shared` | `context` com `audienceIds` | contexto disponível só para a audiência |

Comando e saída passam por redação antes de virar evento: um segredo que entre no log não sai
mais. O comando é limitado a 2.000 caracteres e a saída a 32.000.

Campos opcionais de `evidence` (PR 6d; eventos antigos não os trazem e continuam válidos, sem migração):

- `files?: { path, status: 'added' | 'modified' | 'deleted', additions?, deletions? }[]` na evidência `kind: 'file'` do diff Git (até 200 arquivos; `additions`/`deletions` ausentes em binários). Mesma fonte do rótulo "Diff Git · N arquivo(s)".
- `status?: 'ok' | 'error'` e `exitCode?` na evidência de comando. Codex e Claude (Bash) produzem o mesmo formato: `command`, `content`, `status`; `exitCode` só no Codex, pois o `tool_result` do Claude traz apenas `is_error`.

## Revisão e autoridade humana

| Evento | Payload | Efeito na projeção |
| --- | --- | --- |
| `review.requested` | `reviewerId`, `subjectExecutionId` | tarefa `in_review` |
| `review.completed` | `approved`, `notes`, `evidenceIds` | aprova ou devolve ao Dev |
| `approval.requested` | `approval`, `summary` | gate aberto |
| `approval.granted` / `approval.rejected` / `approval.expired` | `approvalId`, `reason` | decide o gate |
| `human.approval.requested` | `taskId`, `summary` | tarefa `awaiting_human` |
| `human.approval.granted` | `taskId` | libera integração e conclusão |
| `agent.instruction.issued` | `taskId`, `agentId`, `body`, `impactSummary` | grito do Maestro; cancela execução ativa do agente |

## Planejamento e governança

| Evento | Payload | Efeito na projeção |
| --- | --- | --- |
| `plan.proposed` | `plan` (roster + DAG) | proposta aguardando decisão |
| `plan.edited` | `plan`, `impacts` | atualiza a proposta pendente e registra impactos |
| `plan.applied` | `agentIds`, `taskIds` | materializa squad e tarefas |
| `plan.rejected` | `reason` | descarta a proposta |
| `policy.configured` | `policy` | regras `allow`/`ask`/`deny` e limites |
| `policy.evaluated` | `decision` | registra o que foi permitido, perguntado ou negado |
| `terminal.opened` | `sessionId`, `worktreeId`, `openedAt` | terminal aberto por gesto do usuário; nunca guarda conteúdo |
| `terminal.closed` | `sessionId`, `worktreeId`, `closedAt`, `exitCode`, `reason` | terminal encerrado (`exited`, `closed_by_user`, `app_quit`); sem conteúdo |

## Regras

1. Só o Maestro cria ou reatribui tarefas.
2. `review.requested` exige execução iniciada e um artefato candidato.
3. `review.completed` com `approved: false` devolve a tarefa e emite mensagem de retorno.
4. **Ausência de decisão estruturada do revisor é reprovação, nunca aprovação.**
5. `human.approval.granted` exige aprovação pendente para a mesma tarefa.
6. Integração ao workspace base só ocorre depois do gate humano.
7. Nenhuma entrega é aprovada porque o agente declarou sucesso.
8. Consumidores devem ser idempotentes por `event.id`.
