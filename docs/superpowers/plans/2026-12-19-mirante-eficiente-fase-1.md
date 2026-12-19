# Mirante eficiente, fase 1: parar o desperdício

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Num projeto novo, um pedido vai da abertura da pasta até a integração sem erro cru, com o teste rodado pelo app antes do Reviewer e o custo da tarefa visível.

**Architecture:** Um comando novo no Main prepara o projeto de uma vez (perfil, squad, modelo, verificação, autonomia). O orquestrador passa a rodar a verificação salva na worktree depois do Dev e antes do Reviewer, com uma única nova tentativa automática. A interface usa `projectOperational` como única fonte da contagem de pedidos e soma o custo por tarefa.

**Tech Stack:** Electron 45, React 19, TypeScript, Zustand, Vitest, event log em SQLite. Nenhuma dependência nova.

**Spec:** seção "Roadmap e critérios" deste arquivo (aprovada pelo Victor em 19/12/2026).

## Roadmap e critérios

| Fase | Entregas | Pronto quando |
| --- | --- | --- |
| 1 (este plano) | Preparar projeto numa tela; testar antes do Reviewer; custo por tarefa; sinais iguais | O Goal acima passa num QA real com Haiku 5.5 |
| 2 | Modo Rápido (Dev, teste, você); Branch + PR num botão; modelo por tipo de trabalho; pedido de permissão | Tarefa pequena vira PR sem plano nem Reviewer de IA; o merge continua da pessoa |
| 3 | Sessões (retomar, continuar no terminal, abrir no editor); CI volta ao Dev; automação com checagem prévia; limpeza de worktrees | Um dia de trabalho sem abrir o Orca |

As fases 2 e 3 ganham plano próprio quando a anterior passar no QA.

## Global Constraints

- Regras do `AGENTS.md`: commits pequenos, autor e committer Victor Lanzaro (o git config já está certo). Não adicionar nenhum trailer `Co-authored-by`.
- Nunca commitar em `main`, fazer merge, push, force-push, deploy, PR ou issue.
- Textos da interface e mensagens de commit em português do Brasil, linguagem simples. Nada de "dispatch", "workspace", "provider" ou "gate" em texto novo visível.
- O Event Log é append-only: não renomear tipos nem valores gravados; campo novo é sempre opcional.
- O renderer só envia comandos; quem valida e grava é o Main. `projectId` do renderer passa por `ipcScoped`/`ipcProjectId`.
- Fixtures fictícias. Nenhum teste chama IA, rede ou CLI real do Claude/Codex.
- Antes de cada commit: `npm test`, `npm run typecheck` e `git diff --check`, todos sem erro.
- Nenhuma dependência nova.

## Review Focus

1. Comando de verificação que trava ou deixa processo filho: deve parar no tempo limite, matar o grupo de processos e liberar a vaga (Tarefa 3).
2. Parar a execução ou fechar o app durante a verificação: o teste é encerrado e a tarefa não segue para o Reviewer (Tarefa 4).
3. Teste que falha para sempre: só uma nova tentativa automática; depois a tarefa para e aparece em "Precisa de você" (Tarefa 4).
4. Clicar duas vezes em "Começar", ou preparar projeto que já tem Dev: nenhum agente duplicado (Tarefa 1).
5. Tarefa com parte das execuções sem custo informado: mostrar o valor como parcial, nunca como total exato (Tarefa 5).

---

### Task 1: Comando que prepara o projeto

**Files:**
- Create: `src/main/prepare-project.ts`
- Modify: `src/shared/bridge.ts`, `src/preload/index.ts`, `src/main/command-service.ts` (registro IPC), `src/main/index.ts`
- Test: `tests/main/prepare-project.test.ts`

**Interfaces:**
- Consumes: `selectRuntimePersonalProfile`, `configureAgent`, `createAgent`, `setVerificationCommand` (`src/main/command-service.ts`); `configurePolicy` (`src/main/policy-service.ts`); `autonomyRules` (`src/shared/mirante-intent.ts`); `agentSuggestion` (`src/renderer/src/agent-suggestions.ts`)
- Produces, em `src/shared/bridge.ts`:
```ts
export interface PrepareProjectInput {
  provider: 'claude-code' | 'codex-cli'
  /** Vazio ou ausente: modelo padrão da ferramenta. Vale para Mirante, Dev e Reviewer. */
  model?: string
  /** Vazio: sem teste automático. */
  verificationCommand: string
  autonomy: 'autonomous' | 'approval'
  projectId?: string
}
export interface PrepareProjectResult { createdAgentIds: string[] }
```
  `prepareProject(bus: EventBus, raw: PrepareProjectInput): Promise<PrepareProjectResult>`; canal `mirante:commands:prepare-project`; ponte `window.mirante.commands.prepareProject(input)`.

- [ ] **Step 1: Testes que falham** em `tests/main/prepare-project.test.ts`. Usar `EventBus` + `MemoryEventRepository`, `bootstrapProject` e `recordWorkspaceSelection`, como em `tests/main/orchestration-service.test.ts`. Casos:
  - `prepara projeto vazio`: com `{ provider: 'claude-code', model: 'claude-haiku-5-5', verificationCommand: 'npm test', autonomy: 'approval' }`, a projeção tem `runtimeProfiles['claude-code'] === 'claude-personal'`, `verificationCommand === 'npm test'`, um `developer` chamado `Desenvolvedor`, um `reviewer` chamado `Revisor de código`, conexão `reviews` de um para o outro e `approves` do revisor para a pessoa; Mirante, Dev e Reviewer com `runtime === 'claude-code'` e `model === 'claude-haiku-5-5'`; `autonomyModeForPolicy(...) === 'approval'`; `createdAgentIds.length === 2`.
  - `não duplica agentes`: duas chamadas seguidas e duas chamadas com `Promise.all` terminam com 1 developer e 1 reviewer.
  - `completa só o que falta`: projeto que já tem um developer próprio ganha apenas o reviewer; nome, missão, ferramenta e modelo do developer existente não mudam.
  - `valida antes de gravar`: com `verificationCommand: 'npm test && rm x'` a chamada rejeita e `bus.list(projectId)` tem o mesmo tamanho de antes.
  - `exige pasta`: projeto sem `workspacePath` rejeita com `Escolha a pasta do projeto antes de começar.` e não grava nada.
- [ ] **Step 2:** `npx vitest run tests/main/prepare-project.test.ts`. Esperado: FAIL, módulo inexistente.
- [ ] **Step 3: Implementar `prepareProject`.** Validar tudo primeiro (provider, modelo, comando, autonomia, pasta, execução ativa do Mirante se a ferramenta ou o modelo dele mudar); só então gravar. Serializar por `projectId` com um `Map<string, Promise<unknown>>`. Os agentes criados usam nome, instruções e bicho das sugestões `desenvolvedor` e `revisor`, com `autoReviewRoute: true`; o Dev é criado antes do revisor.
- [ ] **Step 4:** Registrar o IPC com `ipcScoped`, expor no preload e na interface da ponte, seguindo os comandos vizinhos.
- [ ] **Step 5: Corrigir a primeira abertura.** Hoje, com dados vazios, `mirante:projects:list` falha com `project rejected: projeto ativo não existe`, porque o projeto inicial só nasce quando o renderer chama `bootstrap`. Em `src/main/index.ts`, chamar `bootstrapProject(eventBus)` antes de `ensureDefaultSquad` (a função precisa continuar idempotente). Teste: num bus vazio, após `bootstrapProject` chamado duas vezes, `createProjectService({...}).list()` resolve e há exatamente um evento `project.created`.
- [ ] **Step 6:** Rodar o teste focado (PASS) e as três verificações do Global Constraints.
- [ ] **Step 7:** `git commit -m "Projeto novo fica pronto com um único comando"`

### Task 2: Cartão "Preparar projeto"

**Files:**
- Create: `src/renderer/src/prepare-project-model.ts`, `src/renderer/src/cerrado/PrepareProjectCard.tsx`
- Modify: `src/renderer/src/App.tsx` (`miranteIntro`), `src/renderer/src/failure-message.ts`, `src/main/orchestration-service.ts:245,804` (só o texto do erro), a folha de estilo onde moram as classes `cz-welcome`
- Test: `tests/renderer/prepare-project.test.ts`, `tests/renderer/failure-clarity.test.ts`

**Interfaces:**
- Consumes: `PrepareProjectInput` e `window.mirante.commands.prepareProject` (Tarefa 1)
- Produces:
```ts
export interface PrepareProjectDraft { provider?: ToolProvider; model: string; verificationCommand: string; autonomy: AutonomyMode }
export function needsPreparation(input: { hasFolder: boolean; hasDeveloper: boolean; hasReviewer: boolean; miranteProvider?: string; profiles: Partial<Record<ToolProvider, string>> }): boolean
export function initialPrepareDraft(input: { detections: readonly ToolDetection[] | null; suggestedCommand?: string; savedCommand?: string; autonomy: AutonomyMode }): PrepareProjectDraft
```
  Componente `PrepareProjectCard({ draft, readyTools, hasTestSuggestion, busy, error, onChange, onSubmit })`.

- [ ] **Step 1: Testes que falham.** Modelo: `needsPreparation` é `true` com pasta e sem Dev, sem Reviewer ou sem perfil da ferramenta do Mirante; `false` sem pasta ou com tudo pronto. `initialPrepareDraft` usa `preferredReadyTool`, prefere `savedCommand` a `suggestedCommand` e devolve `''` sem nenhum dos dois. Componente (`renderToStaticMarkup`): título `Preparar projeto`, campos rotulados `Ferramenta`, `Modelo (opcional)`, `Comando de teste`, o grupo `Como o Mirante deve agir` com as opções `Sempre pedir minha aprovação` e `Executar sozinho`, e o botão `Começar`. Sem ferramenta pronta, o botão sai desabilitado e aparece `Conecte uma ferramenta para começar.`
- [ ] **Step 2:** `npx vitest run tests/renderer/prepare-project.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar modelo e cartão.** Textos fixos:
  - Introdução: `Confira e clique em Começar. Eu crio um Desenvolvedor e um Revisor se ainda faltarem.`
  - Ajuda do teste: `O Mirante roda este comando no seu computador, com as suas permissões, na cópia de trabalho do agente. Ele roda antes da revisão.`
  - Teste vazio: `Sem um comando de teste, o Revisor recebe a entrega sem prova de que ela funciona.`
  - Conta: reutilizar `PROFILE_DECLARATION_NOTICE` ao lado do botão; clicar em Começar declara o perfil.
- [ ] **Step 4: Ligar no App.** Em `miranteIntro`, quando `needsPreparation`, o cartão substitui `MiranteAgentPrompt` e aparece também com `welcomeStage === 'none'`. Envio por `execute(...)`; o rascunho é por projeto e não é perdido se o comando falhar. Na demo o cartão não aparece.
- [ ] **Step 5: Erro claro.** Os dois pontos de `orchestration-service.ts` passam a lançar `Falta preparar este projeto: confirme a conta do ${nome da ferramenta} em "Preparar projeto", na conversa com o Mirante.` Atualizar os testes que fixavam o texto antigo, mantendo o comportamento de bloquear. `formatFailureReason` remove o prefixo `Error invoking remote method '<canal>': Error: `; garantir que o erro de "Propor um plano" passe por ela antes de ir para a tela. Teste: a entrada completa com prefixo vira só a frase em português.
- [ ] **Step 6:** Teste focado (PASS) e as três verificações.
- [ ] **Step 7:** `git commit -m "Cartão Preparar projeto reúne conta, agentes, teste e autonomia"`

### Task 3: Executor da verificação

**Files:**
- Create: `src/main/verification-runner.ts`
- Test: `tests/main/verification-runner.test.ts`

**Interfaces:**
- Consumes: `parseVerificationCommands` (`src/shared/verification-command.ts`)
- Produces:
```ts
export interface VerificationResult { command: string; status: 'ok' | 'error' | 'timed_out' | 'cancelled'; exitCode?: number; output: string }
export function runVerification(input: { cwd: string; commands: string; timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv; killGraceMs?: number }): Promise<VerificationResult[]>
```

- [ ] **Step 1: Testes que falham**, com scripts Node fictícios em pasta temporária:
  - comando que sai com 0 → `ok`, `exitCode: 0`, saída contém stdout e stderr;
  - dois comandos em que o primeiro sai com 1 → um único resultado `error`, o segundo não roda;
  - comando inexistente → `error`, sem `exitCode`, saída em português dizendo que o comando não foi encontrado;
  - script que cria um filho e trava, `timeoutMs: 300` → `timed_out`, e o PID do filho não existe mais;
  - `signal` abortado no meio → `cancelled`; já abortado antes → `cancelled` sem iniciar processo;
  - saída de 1 MB → `output.length <= 16_000`, mantendo o fim;
  - `env` com `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` e `PATH` → o filho vê `PATH` e não vê os outros dois.
- [ ] **Step 2:** `npx vitest run tests/main/verification-runner.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** `spawn(arquivo, argumentos, { shell: false, detached: true fora do Windows })`, separando cada linha por espaço (o formato aceito já garante palavras simples). Comandos em sequência, parando no primeiro que não for `ok`. `timeoutMs` é o total. Parada com SIGTERM no grupo e SIGKILL depois de `killGraceMs` (padrão 2000). Tirar do ambiente as variáveis cujo nome case com `/(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|CREDENTIAL)/i`; definir `CI=1`.
- [ ] **Step 4:** Teste focado (PASS) e as três verificações.
- [ ] **Step 5:** `git commit -m "Executor de verificação com tempo limite e encerramento do grupo de processos"`

### Task 4: Testar antes do Reviewer

**Files:**
- Modify: `src/main/orchestration-service.ts` (`onExit`, `cancel`, `shutdown`, `startReview`), `SECURITY.md`, `README.md` (passo 4 de "Primeira tarefa")
- Test: `tests/main/verify-before-review.test.ts`

**Interfaces:**
- Consumes: `runVerification`, `VerificationResult` (Tarefa 3); `redactBounded`; `getResourceLimits`
- Produces: evidência `{ id: 'evidence:<executionId>:verification:<índice>', kind: 'test', label: 'Teste do projeto', command, status: 'ok' | 'error', exitCode?, content }`. `createOrchestrationService` e `createProjectOrchestrators` aceitam `runVerification` opcional para os testes.

- [ ] **Step 1: Testes que falham**, com repositório Git temporário e adaptador falso como em `tests/main/orchestration-service.test.ts`:
  - `passa e segue`: verificação `ok` → evidência gravada, Reviewer iniciado uma vez, e o prompt dele contém o comando e `terminou sem erro`;
  - `falha uma vez e volta ao Dev`: Reviewer não inicia; o Dev inicia de novo na mesma worktree, e o prompt contém o comando e o fim da saída;
  - `falha duas vezes e para`: duas execuções do Dev no total, nenhuma do Reviewer, tarefa `failed` com motivo `O teste "npm test" falhou de novo depois da correção. Veja a saída e decida como seguir.`, e `projectOperational(...).counters.awaitingYou === 1`;
  - `nova chance após ação da pessoa`: depois da parada, um `start` manual volta a ter direito a uma nova tentativa automática;
  - `sem comando salvo`: fluxo atual intacto, sem evidência de verificação;
  - `cancelar durante o teste`: o `signal` é abortado, a execução termina `cancelled` e o Reviewer não inicia;
  - `fechar durante o teste`: `shutdown()` aborta, resolve, e nenhuma execução nova começa.
- [ ] **Step 2:** `npx vitest run tests/main/verify-before-review.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Rodar depois do commit isolado e antes de `execution.succeeded`, mantendo a execução `running` e a vaga ocupada. Só em `isolation === 'git_worktree'`. Tempo limite: o `timeoutMinutes` do projeto. Na falha: gravar evidências, `execution.failed` e `task.failed`, e iniciar a nova tentativa pelo mesmo caminho que respeita limites e política de recursos, retomando a sessão da ferramenta quando houver `providerThreadId`. Marcar a tentativa automática no próprio evento `execution.created` com o campo opcional `verificationRetryOf?: Id` em `Execution`; uma execução que já tem esse campo não gera outra. Se a nova tentativa for recusada, a tarefa fica parada com o motivo da recusa.
- [ ] **Step 4:** A verificação não pode alterar a entrega: se ela modificar arquivos da worktree, o commit já feito continua sendo o entregue. Cobrir com um teste em que o comando altera um arquivo rastreado e `commitSha` não muda.
- [ ] **Step 5:** Em `SECURITY.md` e no `README.md`, dizer que o app roda o comando salvo com as permissões da pessoa, fora do isolamento do agente, e que ele executa código escrito pelo agente.
- [ ] **Step 6:** Teste focado (PASS) e as três verificações.
- [ ] **Step 7:** `git commit -m "Teste do projeto roda antes do Reviewer e devolve a falha ao Dev uma vez"`

### Task 5: Custo por tarefa e sinais iguais

**Files:**
- Create: `src/renderer/src/task-cost.ts`
- Modify: `src/renderer/src/KanbanBoard.tsx`, `src/renderer/src/Operations.tsx`, `src/renderer/src/TaskReviewDialog.tsx`, `src/renderer/src/task-review-model.ts`, `src/renderer/src/App.tsx`
- Test: `tests/renderer/task-cost.test.ts`, `tests/renderer/pending-signals.test.ts`

**Interfaces:**
- Consumes: `projectOperational(...).counters.awaitingYou` e `.requests` (`src/renderer/src/operational-projection.ts`)
- Produces:
```ts
export interface TaskCost { usd?: number; partial: boolean; runs: number }
export function taskCost(taskId: string, executions: readonly Execution[]): TaskCost
export function taskCostLabel(cost: TaskCost): string | undefined
```

- [ ] **Step 1: Testes que falham.** `taskCost` soma todas as execuções da tarefa, inclusive as que falharam e as revisões: `0.01 + 0.0054` → `usd` próximo de `0.0154`, `partial: false`; uma execução encerrada sem custo → `partial: true`; nenhuma com custo → `usd` ausente. Textos: `US$ 0,02`, `menos de US$ 0,01`, `US$ 0,02 + parte sem dado`, `custo não informado`; sem execuções → `undefined`.
- [ ] **Step 2: Sinais.** Com uma tarefa na fila no modo de aprovação, sem aprovação pendente: o resumo do Quadro diz `1 precisa de você` e a Atividade mostra `Precisa de você` com `1`, iguais a `counters.awaitingYou`. Com zero pedidos, os dois mostram `0`.
- [ ] **Step 3:** `npx vitest run tests/renderer/task-cost.test.ts tests/renderer/pending-signals.test.ts`. Esperado: FAIL.
- [ ] **Step 4: Implementar.** Quadro e Atividade recebem `awaitingYou` por prop obrigatória; o rótulo `Gates pendentes` vira `Precisa de você`. O custo aparece no cartão do Quadro e nos dados da revisão como `Custo da tarefa`.
- [ ] **Step 5: Aviso antigo.** O texto `Pedido não está mais pendente…` deve sumir quando um pedido novo entra na fila ou quando a pessoa troca de projeto. Extrair a regra para uma função pura em `next-request.ts` e testar os dois casos.
- [ ] **Step 6:** Testes focados (PASS) e as três verificações.
- [ ] **Step 7:** `git commit -m "Custo por tarefa e uma única contagem de pedidos em todas as telas"`

## QA de aceite (depois da Tarefa 5)

App Electron real, dados isolados, projeto fictício com `npm test`, todos os papéis em `claude-haiku-5-5`, no máximo um fluxo com IA: abrir a pasta, Começar, pedir, executar, ver o teste passar, revisão, **aprovar e integrar**. Registrar número de cliques, custo da tarefa e capturas.
