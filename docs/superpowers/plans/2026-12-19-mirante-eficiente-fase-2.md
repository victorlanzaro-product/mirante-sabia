# Mirante eficiente, fase 2: do pedido ao PR

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma tarefa pequena vira Pull Request sem plano e sem Reviewer de IA; o merge continua da pessoa.

**Architecture:** A tarefa ganha um modo `quick`, criado pelo app por regra fixa, que pula o Reviewer e vai direto do teste para a aprovação da pessoa. Um serviço novo no Main aprova, envia a branch e abre o PR com `git` e `gh`. Um servidor HTTP em `127.0.0.1` recebe o gancho `PermissionRequest` do Claude e segura a resposta até a pessoa decidir.

**Tech Stack:** Electron 45, React 19, TypeScript, Zustand, Vitest, event log em SQLite, `gh` já instalado na máquina. Nenhuma dependência nova.

**Spec:** seção "Decisões e critérios" deste arquivo. Roadmap das três fases em `2026-12-19-mirante-eficiente-fase-1.md`.

## Decisões e critérios

Decididas pelo Victor em 19/12/2026:

| Tema | Decisão |
| --- | --- |
| Modo Rápido | Não gastar IA para ligar nem para planejar |
| Botão de PR | "Aprovar e abrir PR": um clique aprova, cria a branch, envia e abre o PR pronto para revisão. Integrar localmente vira opção secundária |
| Modelos | Três campos por projeto: Rápido, Normal e Revisão. O Mirante segue com o modelo dele |
| Permissões | "Permitir uma vez", "Sempre neste projeto" (comando exato, removível em Configurações) e "Recusar". Só Claude Code nesta fase |

Interpretação a confirmar na revisão do plano: o Modo Rápido não é simulado. Uma chave "Rápido" ao lado do envio transforma o texto em tarefa por regra fixa, com zero IA. Só o Dev usa IA, porque é ele quem escreve o código.

Viabilidade das permissões, medida em 19/12/2026 com Claude Code 2.1.353 e Haiku 5.5:

| Situação | Resultado |
| --- | --- |
| Sem gancho, comando fora da lista | Negado pelo Claude: `This command requires approval` |
| Gancho `PermissionRequest` responde `allow` / `deny` | Comando roda / é recusado com a mensagem enviada |
| Gancho `http` em `127.0.0.1` com espera de 90 s | Comando roda depois da resposta |
| Gancho `http` com espera de 400 s | Comando roda depois da resposta (60 minutos, o limite escolhido, não foi medido) |
| Servidor cai durante a espera | Negado (falha segura) |

Pronto quando, no app real: um pedido pelo Modo Rápido vira PR com 1 envio e 1 clique de aprovação, com exatamente 1 execução de IA quando o teste passa de primeira, e nada é mergeado pelo app.

Fora desta fase: permissão no Codex, acompanhar CI, merge pelo app, PR em GitLab/Bitbucket, escolha de modelo por assunto, refatoração de `verifyBeforeReview`.

## Global Constraints

- Regras do `AGENTS.md`: commits pequenos, autor e committer Victor Lanzaro (o git config já está certo). Não adicionar nenhum trailer `Co-authored-by`.
- Quem implementa nunca commita em `main`, faz merge, push, force-push, deploy, PR ou issue.
- O app nunca usa `--force`, `--no-verify` nem `gh pr merge`.
- Textos da interface e mensagens de commit em português do Brasil, linguagem simples. Nada de "dispatch", "workspace", "provider" ou "gate" em texto novo visível.
- O Event Log é append-only: não renomear tipos nem valores gravados; campo novo é sempre opcional.
- O renderer só envia comandos; quem valida e grava é o Main. `projectId` do renderer passa por `ipcScoped`/`ipcProjectId`.
- Todo texto de agente, comando ou saída gravado em evento passa por `redactBounded`. Segredos e tokens nunca entram em `RunSpec`, argumentos de processo ou eventos.
- Processos externos sempre com `execFile`/`spawn` e lista de argumentos; nunca shell.
- Fixtures fictícias. Nenhum teste chama IA, internet, GitHub ou CLI real do Claude/Codex/`gh`. Servidor em `127.0.0.1` e Git em pasta temporária são permitidos.
- Antes de cada commit: `npm test`, `npm run typecheck` e `git diff --check`, todos sem erro.
- Nenhuma dependência nova.

## Review Focus

1. A pasta tem commits locais que ainda não estão no GitHub: o app recusa abrir o PR e explica, em vez de publicar trabalho que a pessoa não aprovou (Tarefa 6).
2. O push funciona e a criação do PR falha, ou a pessoa clica duas vezes: tentar de novo reaproveita a branch e o PR, sem duplicar (Tarefa 6).
3. O comando do pedido de permissão foi cortado, mascarado ou tem caracteres invisíveis: a pessoa vê o aviso e "Sempre neste projeto" não aparece (Tarefa 4).
4. Parar a execução, fechar o app ou demorar a responder com um pedido aberto: o pedido some da fila, nada é liberado e o tempo de espera não consome o limite da execução (Tarefas 4 e 5).
5. No modo autônomo, um envio pelo Modo Rápido não pode iniciar o Dev duas vezes (Tarefa 1).

---

### Task 1: Modo Rápido no Main

**Files:**
- Create: `src/shared/quick-task.ts`
- Modify: `src/shared/domain.ts`, `src/shared/bridge.ts`, `src/preload/index.ts`, `src/main/command-service.ts`, `src/main/orchestration-service.ts`
- Test: `tests/shared/quick-task.test.ts`, `tests/main/quick-mode.test.ts`

**Interfaces:**
- Consumes: `createTask`, `submitReviewDecision` (`command-service.ts`), `evaluatePolicy` (`policy-service.ts`), `start` e `coordinate` do orquestrador.
- Produces:
```ts
// domain.ts: Task ganha
mode?: 'quick'
// quick-task.ts
export function quickTaskFromText(body: string, hasTest: boolean): { title: string; objective: string; acceptanceCriteria: string[] }
// bridge.ts
export interface StartQuickTaskInput { body: string; projectId?: string }
export interface StartQuickTaskResult { taskId: string; started: boolean; reason?: string }
// command-service.ts
export async function requestHumanApproval(bus: EventBus, input: { projectId: string; taskId: string; executionId: string; summary: string; correlationId: string }): Promise<void>
// OrchestrationService
startQuick(input: { body: string }): Promise<StartQuickTaskResult>
```
  Canal `mirante:runtime:start-quick`; ponte `window.mirante.commands.startQuickTask(input)`.

- [ ] **Step 1: Testes que falham** em `tests/shared/quick-task.test.ts`:
  - título é a primeira linha não vazia, com espaços juntados e no máximo 80 caracteres (79 mais `…` quando corta); `objective` é o texto inteiro sem espaços nas pontas.
  - critérios: `['O pedido foi atendido.', 'O teste do projeto passa.']` com teste; só o primeiro sem teste.
  - texto vazio lança `Escreva o que você precisa.`; acima de 8.000 caracteres lança `O pedido é longo demais para o Modo Rápido.`
- [ ] **Step 2: Testes que falham** em `tests/main/quick-mode.test.ts`, com o dublê de runtime de `tests/main/verify-before-review.test.ts`:
  - `vai do teste para a pessoa`: após o Dev terminar e o teste passar, a tarefa está em `awaiting_human`, há 1 aprovação pendente apontando para a execução do Dev e nenhuma execução `review` nem `planning`.
  - `funciona sem Reviewer no projeto`: mesmo resultado sem nenhum agente `reviewer`.
  - `pede aprovação não bloqueia o envio`: com `implementation: 'ask'`, `startQuick` inicia o Dev e grava `policy.evaluated` com `allowed: true`.
  - `não inicia duas vezes`: com `implementation: 'allow'`, existe exatamente 1 `execution.created`.
  - `política deny`: rejeita e nenhum `task.created` é gravado.
  - `sem Dev`: rejeita com `Prepare o projeto antes de usar o Modo Rápido.` e nada é gravado.
  - `Dev ocupado`: resolve com `started: false` e `reason` preenchido; a tarefa fica `queued`.
  - `ajuste continua rápido`: depois de `decideHumanApproval` com `approved: false` e nova execução, volta a `awaiting_human` sem `review`.
  - `teste falha duas vezes`: a tarefa para em `failed`, sem aprovação pendente.
- [ ] **Step 3:** `npx vitest run tests/shared/quick-task.test.ts tests/main/quick-mode.test.ts`. Esperado: FAIL.
- [ ] **Step 4: Implementar.** `CreateTaskInput` do Main aceita `mode?: 'quick'`; o IPC `create-task` descarta esse campo. Extrair `requestHumanApproval` do fim de `submitReviewDecision` (aprovação, `approval.requested`, pessoa em `waiting`) e usá-la nos dois caminhos. No `onExit`, depois de `execution.succeeded` de uma tarefa `quick`: conferir `pendingStop`, emitir `task.completed` (leva a `in_review` na máquina de estados atual), liberar o Dev e chamar `requestHumanApproval`. Em `startQuick`, com política `allow` a fila automática inicia a tarefa e o resultado é lido do log após `coordinate(['queued'])`; com `ask`, usar `evaluatePolicy` com `humanConfirmed: true` e `start`. Extrair de `coordinate` o texto da missão para uma função única.
- [ ] **Step 5:** Rodar os testes focados (PASS) e as três verificações.
- [ ] **Step 6:** `git commit -m "Modo Rápido leva a entrega do teste direto para a pessoa"`

### Task 2: Chave "Rápido" na interface

**Files:**
- Create: `src/renderer/src/quick-mode-model.ts`
- Modify: `src/renderer/src/cerrado/Workspace.tsx`, `src/renderer/src/cerrado/cerrado.css`, `src/renderer/src/App.tsx`, `src/renderer/src/task-review-model.ts`, `src/renderer/src/TaskReviewDialog.tsx`, `src/renderer/src/KanbanBoard.tsx`
- Test: `tests/renderer/quick-mode.test.ts`, `tests/renderer/task-review.test.ts`

**Interfaces:**
- Consumes: `startQuickTask`, `Task.mode` (Tarefa 1).
- Produces: `quickToggle(input: { hasDeveloper: boolean; demo: boolean; miranteSelected: boolean }): { visible: boolean }`; `TaskReview.quick: boolean`.

- [ ] **Step 1: Testes que falham:**
  - a chave aparece nas duas caixas de mensagem do Mirante (centro e coluna direita) quando existe Dev; não aparece na demonstração, sem Dev ou em outro agente.
  - ligada: botão com `aria-pressed="true"`, rótulo `Rápido` e dica `Vira tarefa na hora: o Dev faz, o app testa e você aprova.`; enviar chama `startQuickTask` e nunca `chat.send`.
  - ao enviar com sucesso o texto é limpo, a chave volta a desligada e aparece `Tarefa criada. O Dev já começou.`; com `started: false`, aparece `Tarefa criada, mas o Dev ainda não começou: <motivo>`.
  - erro mantém o texto e a chave como estavam.
  - na revisão de tarefa rápida aparece `Modo Rápido: sem revisão de IA. Confira o diff antes de aprovar.`; sem teste configurado, também `Este projeto não tem teste automático.`; não aparece parecer do Reviewer.
  - o cartão no Quadro mostra a etiqueta `Rápido`.
- [ ] **Step 2:** `npx vitest run tests/renderer/quick-mode.test.ts tests/renderer/task-review.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** O estado da chave vive em `App.tsx`, único para as duas caixas.
- [ ] **Step 4:** Testes focados (PASS) e as três verificações.
- [ ] **Step 5:** `git commit -m "Chave Rápido cria e inicia a tarefa no envio"`

### Task 3: Modelo por tipo de trabalho

**Files:**
- Create: `src/shared/work-models.ts`
- Modify: `src/shared/domain.ts`, `src/shared/bridge.ts`, `src/preload/index.ts`, `src/core/projector.ts`, `src/main/command-service.ts`, `src/main/orchestration-service.ts`, `src/renderer/src/SettingsPage.tsx`, `src/renderer/src/operator-session.tsx`
- Test: `tests/shared/work-models.test.ts`, `tests/main/work-models.test.ts`, `tests/renderer/settings-page.test.ts`

**Interfaces:**
- Consumes: `Task.mode` (Tarefa 1), `optionalModel` (`command-service.ts`).
- Produces:
```ts
export type WorkKind = 'quick' | 'standard' | 'review'
export interface WorkModel { provider: 'claude-code' | 'codex-cli'; model: string }
export type ProjectModels = Partial<Record<WorkKind, WorkModel>>   // Project.models?: ProjectModels
export function workKindFor(kind: ExecutionKind, taskMode?: 'quick'): WorkKind | undefined
export function modelForWork(input: { models?: ProjectModels; agent: { runtime: string; model?: string }; work?: WorkKind }): string | undefined
```
  Evento `project.models.changed` com `{ models: ProjectModels }`; comando `setProjectModels({ models, projectId? })`, canal `mirante:commands:set-project-models`.

- [ ] **Step 1: Testes que falham:**
  - `workKindFor`: `implementation` + `quick` → `quick`; `implementation` → `standard`; `review` → `review`; `planning`, `consultation` e `conversation` → `undefined`.
  - `modelForWork`: o campo do projeto vence o modelo do agente quando a ferramenta é a mesma; ferramenta diferente ou campo vazio usa o modelo do agente; sem nenhum dos dois, `undefined`.
  - orquestrador: o `model` do `RunSpec` e o de `execution.created` são iguais ao resultado de `modelForWork`, inclusive na nova tentativa automática e no `resume`.
  - comando: modelo com espaço é recusado sem gravar; campo vazio remove a escolha; evento antigo sem `models` projeta normalmente.
  - Configurações: três campos, `Modo Rápido`, `Tarefas normais` e `Revisão`, cada um com ferramenta e modelo; vazio mostra `Usa o modelo de cada agente`; a seção diz `Vale para todos os agentes que usam a mesma ferramenta.`
- [ ] **Step 2:** Rodar os três arquivos com `npx vitest run`. Esperado: FAIL.
- [ ] **Step 3: Implementar** e trocar `state.agents[agentId]?.model` em `startExecution` por `modelForWork`.
- [ ] **Step 4:** Testes focados (PASS) e as três verificações.
- [ ] **Step 5:** `git commit -m "Cada tipo de trabalho pode ter seu modelo"`

### Task 4: Porteiro das permissões no Main

**Files:**
- Create: `src/main/permission-gateway.ts`
- Modify: `src/shared/domain.ts`, `src/core/projector.ts`, `src/runtimes/domain.ts`, `src/runtimes/cli-runtime.ts`, `src/runtimes/claude/runtime.ts`, `src/main/orchestration-service.ts`, `src/main/command-service.ts`, `src/main/index.ts`, `src/shared/bridge.ts`, `src/preload/index.ts`, `SECURITY.md`
- Test: `tests/main/permission-gateway.test.ts`, `tests/runtimes/claude-runtime.test.ts`, `tests/main/permission-requests.test.ts`

**Interfaces:**
- Produces:
```ts
// domain.ts
export type PermissionDecision = 'allow_once' | 'allow_always' | 'deny'
export interface PermissionRequest {
  id: Id; projectId: Id; taskId: Id; executionId: Id; agentId: Id
  tool: string; command?: string; target?: string; description?: string
  /** Falso quando o texto foi cortado, mascarado, tem caractere invisível ou não é comando. */
  canAlwaysAllow: boolean
  warning?: string
  status: 'pending' | 'allowed' | 'denied' | 'expired'
  requestedAt: string; decidedAt?: string
}
// Project.allowedCommands?: string[]; Projection.permissions: Record<Id, PermissionRequest>
// runtimes/domain.ts, em RuntimeAdapterOptions
permissionHook?: (runId: Id) => { url: string; token: string } | undefined
// runtimes/domain.ts, em RuntimeAdapter
holdTimeout?(runId: Id, held: boolean): void
// permission-gateway.ts
export interface PermissionAsk { runId: Id; tool: string; input: Record<string, unknown> }
export type PermissionAnswer = { behavior: 'allow' } | { behavior: 'deny'; message: string }
export function createPermissionGateway(options: { ask(ask: PermissionAsk, signal: AbortSignal): Promise<PermissionAnswer> }): {
  ready: Promise<void>
  open(runId: Id): { url: string; token: string }
  close(runId: Id): void
  shutdown(): Promise<void>
}
```
  Eventos `permission.requested` `{ request }`, `permission.decided` `{ requestId, decision: PermissionDecision | 'expired' }` e `project.allowed_commands.changed` `{ commands: string[] }`. Comandos `decidePermission({ requestId, decision, projectId? })` e `removeAllowedCommand({ command, projectId? })`.

- [ ] **Step 1: Testes do servidor que falham** (HTTP real em `127.0.0.1`, sem IA):
  - escuta só em `127.0.0.1`, porta sorteada; token de 32 bytes por execução, comparado com `timingSafeEqual`.
  - sem token, com token de outra execução ou depois de `close(runId)`: 403 e `ask` não é chamado. Método diferente de `POST`: 405. Corpo acima de 256 KB: 413. JSON inválido: 400.
  - resposta `allow`: `{ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }`; `deny` inclui `message`.
  - conexão fechada, `close(runId)` e `shutdown()` abortam o `signal`; erro em `ask` responde `deny`.
- [ ] **Step 2: Testes do adapter que falham:** execução de escrita com `permissionHook` recebe `--settings` com um gancho `PermissionRequest`, `matcher: '*'`, tipo `http`, `timeout: 3700`, cabeçalho `Authorization: Bearer $MIRANTE_HOOK_TOKEN` e `allowedEnvVars: ['MIRANTE_HOOK_TOKEN']`; o token aparece só no ambiente do processo, nunca nos argumentos; execução somente leitura e Codex não mudam. `holdTimeout(true)` pausa o limite de tempo e `holdTimeout(false)` continua com o tempo que restava.
- [ ] **Step 3: Testes do fluxo que falham** em `tests/main/permission-requests.test.ts`:
  - pedido grava `permission.requested` com status `pending`, pausa o limite e só responde depois de `decidePermission`.
  - `allow_always` grava o comando exato no projeto; o mesmo comando depois é liberado sem perguntar; `npm test --x` não é liberado por `npm test`; `*` no comando é texto comum, nunca curinga.
  - comando de mais de 4.000 caracteres, alterado por `redact`, ou com caractere de controle (fora `\n` e `\t`) ou de direção de texto (`U+202A–202E`, `U+2066–2069`): `canAlwaysAllow: false`, `warning` preenchido, caracteres mostrados como `\u202e`, e `allow_always` é recusado pelo Main.
  - ferramenta diferente de `Bash`: `canAlwaysAllow: false`, com `target` igual ao arquivo ou endereço.
  - parar a execução com pedido aberto: `expired`, e decidir depois falha com `Este pedido não está mais aberto.`
  - 60 minutos sem resposta (relógio falso): responde `deny` com `Ninguém respondeu a tempo.` e grava `expired`.
  - app reiniciado: pedido `pending` de execução encerrada é projetado como `expired`.
  - no máximo 20 pedidos abertos por execução; o seguinte é negado sem gravar.
  - dois cliques: só a primeira decisão vale.
- [ ] **Step 4:** Rodar os três arquivos. Esperado: FAIL.
- [ ] **Step 5: Implementar.** O porteiro nasce em `src/main/index.ts` e é único no app; `adapterFor` entrega `permissionHook` e o `onExit` chama `close(runId)`. A comparação de "Sempre neste projeto" acontece no Main; o comando nunca vai para `--allowedTools`. Acrescentar `--settings` a `CLAUDE_REQUIRED_FLAGS`. No `SECURITY.md`, explicar em um parágrafo o servidor local, o token e que "Sempre" vale para o comando exato.
- [ ] **Step 6:** Testes focados (PASS) e as três verificações.
- [ ] **Step 7:** Dois commits: `"Pedido de permissão do Claude chega ao app"` e `"Comando pode ficar liberado no projeto"`.

### Task 5: Pedido de permissão na interface

**Files:**
- Create: `src/renderer/src/PermissionCard.tsx`
- Modify: `src/renderer/src/project-attention.ts`, `src/renderer/src/operational-projection.ts`, `src/renderer/src/operational-state-meta.ts`, `src/renderer/src/cerrado/Workspace.tsx`, `src/renderer/src/App.tsx`, `src/renderer/src/SettingsPage.tsx`
- Test: `tests/renderer/permission-card.test.ts`, `tests/renderer/operational-projection.test.ts`, `tests/renderer/settings-page.test.ts`

**Interfaces:**
- Consumes: `Projection.permissions`, `decidePermission`, `removeAllowedCommand` (Tarefa 4).
- Produces: `RequestKind` ganha `'permission'`; `AttentionReason` ganha `'permission'`, prioridade 0; `RequestTarget` ganha `{ type: 'permission'; requestId: string }`.

- [ ] **Step 1: Testes que falham:**
  - um pedido pendente soma 1 em `counters.awaitingYou` e em `requests`, com rótulo `quer rodar um comando`; some ao ser decidido ou expirar.
  - o cartão aparece no topo da conversa do agente com: nome do agente, ferramenta, comando inteiro em bloco de código com rolagem, descrição marcada como `Explicação do agente`, e os botões `Permitir uma vez`, `Sempre neste projeto` e `Recusar`.
  - `canAlwaysAllow: false` esconde `Sempre neste projeto` e mostra o `warning`.
  - nenhum botão recebe foco sozinho e Enter na caixa de mensagem nunca decide um pedido.
  - durante o envio os botões ficam desativados; erro do Main aparece no cartão.
  - vários pedidos aparecem do mais antigo para o mais novo.
  - Configurações, em `Comandos liberados`, lista cada comando com `Remover`; vazia mostra `Nenhum comando liberado.`
- [ ] **Step 2:** Rodar os três arquivos. Esperado: FAIL.
- [ ] **Step 3: Implementar.** "Precisa de você" abre a conversa do agente e leva o foco ao título do cartão. O aviso do sistema já usa `requests`; não mudar `attention-notifier.ts`.
- [ ] **Step 4:** Testes focados (PASS) e as três verificações.
- [ ] **Step 5:** `git commit -m "Pessoa responde ao pedido de permissão sem sair do app"`

### Task 6: Branch e PR no Main

**Files:**
- Create: `src/main/github.ts` (só processos `git`/`gh`), `src/main/pull-request-service.ts` (regras e eventos)
- Modify: `src/shared/domain.ts`, `src/core/projector.ts`, `src/shared/bridge.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/renderer/src/operational-projection.ts`
- Test: `tests/main/github.test.ts`, `tests/main/pull-request-service.test.ts`, `tests/renderer/operational-projection.test.ts`

**Interfaces:**
- Consumes: `decideHumanApproval`, `evaluatePolicy` (ação `integration`), `unlockReadyDependentTasks` (passar a exportar), `redact`, `redactBounded`.
- Produces:
```ts
// domain.ts: Execution ganha
pullRequest?: { url: string; number: number; branch: string; baseBranch: string; state: 'open' | 'closed' | 'merged'; openedAt: string }
lastPullRequestError?: { reason: string; occurredAt: string }
// bridge.ts
export interface PullRequestPreview {
  executionId: string; available: boolean
  /** Sem GitHub: a tela mostra só a integração local, sem tratar como erro. */
  hasGitHub: boolean
  blockReason?: string; repository?: string; branch?: string; baseBranch?: string; title?: string
  commitSha: string; possibleSecret: boolean
}
export interface OpenPullRequestInput { executionId: string; approvalId?: string; commitSha: string; baseBranch: string; humanConfirmed: true; secretConfirmed?: boolean; projectId?: string }
export interface OpenPullRequestResult { url: string; number: number; branch: string }
```
  Comandos `previewPullRequest`, `openPullRequest` e `refreshPullRequest({ executionId })`. Eventos `execution.pull_request.opened`, `execution.pull_request.updated` e `execution.pull_request.failed`. `pull-request-service.ts` recebe o módulo `github` por injeção.

- [ ] **Step 1: Testes de `github.ts` que falham**, com repositório remoto `bare` em pasta temporária e um executável `gh` falso que grava os argumentos recebidos:
  - envia `<sha>:refs/heads/<branch>` ao remoto; nunca usa `--force`; ambiente com `GIT_TERMINAL_PROMPT=0` e `GH_PROMPT_DISABLED=1`; limite de 120 s.
  - branch remota já no mesmo SHA conta como sucesso; em outro SHA, erro `A branch <nome> já existe no GitHub com outro conteúdo.`
  - corpo do PR vai por `--body-file -` na entrada padrão; repositório, base e branch são sempre explícitos (`--repo`, `--base`, `--head`).
- [ ] **Step 2: Testes do serviço que falham:**
  - branch é `mirante/<título em minúsculas, sem acento, só a-z0-9 e hífen, até 40 caracteres>-<8 primeiros do id da execução>`; título vazio após limpar vira `tarefa`.
  - base: branch padrão do repositório quando contém o commit inicial da worktree (conferido depois de `git fetch`); senão, a branch remota acompanhada pela branch local atual, se contiver; senão bloqueia com `Há commits locais que ainda não estão no GitHub. Envie-os antes de abrir o PR, para não publicar trabalho sem querer.`
  - sem remoto GitHub: `hasGitHub: false`. `gh` ausente: `Instale o GitHub CLI (gh) para abrir o PR.` Sem login: `Entre no GitHub com "gh auth login".` Em todos, nada é gravado.
  - bloqueio encontrado na conferência acontece antes de `approval.granted`.
  - ordem no sucesso: `approval.granted`, push, criação, `execution.pull_request.opened`; a tarefa fica `completed` e sai de `pendingIntegrations`.
  - push ou criação falham: aprovação mantida, `execution.pull_request.failed` com motivo mascarado, e a entrega continua em "Precisa de você"; tentar de novo sem `approvalId` completa.
  - duas chamadas juntas, ou PR aberto já existente para a branch: um único PR.
  - `commitSha` ou `baseBranch` diferentes da conferência: recusa sem enviar.
  - diff bruto que `redact` mudaria: `possibleSecret: true`, e `openPullRequest` sem `secretConfirmed` recusa.
  - `humanConfirmed` ausente ou política `integration: 'deny'`: recusa.
  - corpo tem objetivo, resumo do Dev, resultado do teste rodado pelo app e arquivos alterados, até 20.000 caracteres e mascarado. No resumo do Dev, `@nome` e `#12` ficam inertes (caractere `U+200B` depois de `@` e `#`), para não notificar pessoas nem fechar issues.
  - `refreshPullRequest`: aberto não muda nada; fechado sem merge grava `closed` e a entrega volta a `pendingIntegrations`; mergeado com o commit de merge já na branch local grava `execution.integrated` e libera as tarefas dependentes; mergeado sem esse commit grava `merged` e devolve `PR mergeado. Atualize a pasta do projeto com git pull para liberar as próximas tarefas.`
- [ ] **Step 3:** Rodar os três arquivos. Esperado: FAIL.
- [ ] **Step 4: Implementar**, com uma fila por execução. Nenhuma IA escreve título ou corpo. O `git fetch` só atualiza referências remotas; a pasta da pessoa não muda.
- [ ] **Step 5:** Testes focados (PASS) e as três verificações.
- [ ] **Step 6:** Dois commits: `"Entrega aprovada pode virar branch no GitHub"` e `"App abre o PR e acompanha se ele foi mergeado"`.

### Task 7: "Aprovar e abrir PR" na revisão

**Files:**
- Modify: `src/renderer/src/TaskReviewDialog.tsx`, `src/renderer/src/task-review-model.ts`, `src/renderer/src/App.tsx`, `src/renderer/src/KanbanBoard.tsx`, `src/renderer/src/cerrado/Workspace.tsx`, `src/main/index.ts`
- Test: `tests/renderer/pull-request-ui.test.ts`, `tests/renderer/approve-and-integrate-ui.test.ts`, `tests/renderer/electron-security-boundary.test.ts`

**Interfaces:**
- Consumes: `PullRequestPreview`, `openPullRequest`, `refreshPullRequest` (Tarefa 6); `TaskReview.quick` (Tarefa 2).
- Produces: canal `mirante:shell:open-pull-request` com `{ executionId }`; o Main lê o endereço do log e só abre `https:`. O renderer nunca envia endereço.

- [ ] **Step 1: Testes que falham:**
  - com GitHub: botão principal `Aprovar e abrir PR`, seguido de `Só aprovar` e `Pedir ajustes`; acima dele, `Vai para <dono/repositório>, branch <base>. O merge continua com você.`
  - sem GitHub: `Aprovar entrega` e `Pedir ajustes`, como hoje, sem aviso de erro.
  - GitHub com bloqueio: botão de PR desativado, motivo visível e `Só aprovar` ativo.
  - possível segredo: aviso `O diff parece conter uma senha ou chave.` e caixa `Conferi e quero publicar mesmo assim`; sem marcar, o botão fica desativado.
  - durante o envio: `Abrindo PR…`, com todos os botões desativados.
  - depois: `PR #12 aberto`, `Abrir no GitHub` e `Conferir se já foi mergeado`; o Quadro mostra `PR #12`.
  - entrega aprovada sem PR: `Abrir PR` principal e a integração local dentro de `Outras opções`.
- [ ] **Step 2:** Rodar os três arquivos. Esperado: FAIL.
- [ ] **Step 3: Implementar.** A conferência roda ao abrir a revisão de uma entrega pendente ou aprovada.
- [ ] **Step 4:** Testes focados (PASS) e as três verificações.
- [ ] **Step 5:** `git commit -m "Um clique aprova e abre o PR"`

### Task 8: Arestas que atrapalham o uso diário

**Files:**
- Modify: `src/renderer/src/App.tsx`, `src/renderer/src/prepare-project-model.ts`, `src/renderer/src/cerrado/Workspace.tsx`, `src/renderer/src/cerrado/cerrado.css`, `src/renderer/src/cerrado/office-cta.css`, `src/renderer/src/task-cost.ts`
- Test: `tests/renderer/prepare-project.test.ts`, `tests/renderer/task-cost.test.ts`

- [ ] **Step 1: Testes que falham:** o que foi digitado em "Preparar projeto" volta depois de trocar de projeto e retornar (guardar em `sessionStorage`, por `projectId`; apagar após "Começar"; conteúdo inválido é ignorado); custo maior que zero e menor que US$ 0,01 aparece como `menos de US$ 0,01`.
- [ ] **Step 2:** Rodar os dois arquivos (FAIL), implementar e rodar de novo (PASS).
- [ ] **Step 3: Corrigir o visual** e conferir com capturas em 1024x700 e 1440x900, nos modos Sessão, Dividido e Escritório: "Sessão do Mirante" não cobre o Quadro; o botão "Preparar projeto" não encosta no Quadro nem cobre "Mesa livre"; todas as colunas do Quadro são alcançáveis; a chave "Rápido" e o cartão de permissão não cortam texto.
- [ ] **Step 4:** As três verificações e `git commit -m "Rascunho do projeto não se perde e painéis não se cobrem"`

### Task 9: Teste no app real

Sonnet conduz; IA real só em Haiku 5.5, com teto de US$ 0,50. Projeto fictício e dados do app em pasta temporária. Corrigir e repetir até passar ou registrar o que ficou aberto.

- [ ] **Step 1: Sem GitHub real** (remoto `bare` local e `gh` falso no `PATH` do app de teste):
  1. Modo Rápido do envio até `PR aberto`, com 1 execução de IA e custo visível.
  2. Teste que falha: uma nova tentativa, depois a tarefa para.
  3. Parar durante o teste do projeto.
  4. Permissão: permitir uma vez, sempre, recusar, parar com pedido aberto, fechar o app com pedido aberto.
  5. Modelos: Rápido e Revisão diferentes aparecem nas execuções certas.
  6. Tarefa normal com plano e Reviewer continua funcionando.
  7. Uma tarefa curta com Codex no modelo padrão da máquina, se o login estiver ativo.
  8. Cartão "Preparar projeto" num projeto que já tem conversa.
- [ ] **Step 2: Com GitHub real: só depois de pedir e receber o ok do Victor** para criar um repositório privado descartável na conta dele. Abrir 1 PR, conferir conteúdo e base, mergear pelo GitHub e ver o app reconhecer. O repositório só é apagado se ele pedir.
- [ ] **Step 3:** Registrar resultado, notas e itens não testados no ledger. Rodar `npm test`, `npm run typecheck`, `git diff --check origin/main...HEAD` e `ferramentas/checa_entrega.sh . origin/main`.

## Ordem e dependências

1 → 2; 1 → 3; 4 → 5; 6 → 7; depois 8 e 9. Um implementador por vez, na ordem numérica. Se for preciso entregar antes, as Tarefas 1, 2, 6 e 7 já cumprem o Goal; 3, 4 e 5 são independentes dele.
