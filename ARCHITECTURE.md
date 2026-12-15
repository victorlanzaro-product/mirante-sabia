# Arquitetura — Mirante Sabiá

## Princípios

- **Core antes da interface:** regras e transições pertencem ao domínio.
- **Eventos são o contrato:** interfaces observam eventos; não se notificam mutuamente.
- **Office é uma projeção:** PixiJS nunca altera tarefas diretamente.
- **Provider por trás de um adapter:** a orquestração conhece um `ProviderId`, nunca uma CLI.
- **O renderer pede, o Main decide:** o renderer não publica eventos nem toca em processos.
- **Persistência local:** SQLite guarda o log de eventos e projeções recuperáveis.

## Camadas

```text
Renderer (ADE / Escritório Lobinhos do Eixo / Activity / Operations / Inspector)
        │ observa projeção            │ solicita comandos
        ▼                             ▼
   Zustand store  ◀── stream IPC ── Main process
                                      │
                    ┌─────────────────┼──────────────────┐
                    ▼                 ▼                  ▼
            Command Service   Orchestration Service   Policy / Audit
                    │                 │
                    └──────► Event Bus ◄── projeções ── SQLite
                                      │
                              Runtime Registry
                                      │
                              RuntimeAdapter
                                      │
            Codex CLI Adapter       Claude Code Adapter
```

### Core (`src/core`)

Tipos de domínio, catálogo de eventos, `EventBus`, projetor e máquinas de estado. Um evento
publicado é validado, persistido e entregue aos assinantes. `projectEvents()` traduz o log num
snapshot de UI. **Toda leitura de estado passa por replay do log** — não há tabela de estado
mutável.

`src/renderer/src/project-attention.ts` implementa `projectAttention(events)`: função pura que
reconstrói approvals, planos, execuções, dispatch recusado e bloqueios por replay e escolhe um
único `needsYou` por agente com prioridade determinística. A ADE e o escritório consomem
essa projeção; a fila ordena por `since` e id, e a coluna esquerda da ADE segue essa ordem. Estados legíveis e sinal de
provider são outra derivação dos eventos/estado replayado, sem porcentagens inventadas.

### Runtimes (`src/runtimes`)

`domain.ts` define o contrato provider-agnostic: `RunSpec`, `RuntimeRun`, `RuntimeExit`,
`RuntimeUsage`, `RuntimeAvailability` e `RuntimeAdapter`. `registry.ts` resolve adapters por
`ProviderId`; a orquestração nunca instancia um runtime concreto.

`runtimes/cli-runtime.ts` executa CLIs com argv separado e sem shell, controla os processos,
timeout, cancelamento, limite de saída e parsing incremental JSONL. `runtimes/codex/` e
`runtimes/claude/` contêm adapters com argv, sondagem e tradução dos streams de cada provider
para `RuntimeActivity`. Codex traduz itens JSONL de início e conclusão; Claude traduz `tool_use` e
`tool_result`. Ferramentas desconhecidas viram `other`. O Main redige e limita alvos a 120
caracteres e coalesce atividade por agente a cada 500 ms, reiniciando a janela quando começa uma nova execução antes de publicar `execution.activity`,
preservando no evento quantas ferramentas começaram na janela; o projetor reconstrói a ferramenta
atual e a contagem real de ações iniciadas por replay.

Claude read-only combina `--permission-mode plan` com a lista positiva `--tools Read,Grep,Glob`,
então Edit, Write, Bash, NotebookEdit e demais ferramentas de escrita/execução não ficam
disponíveis; workspace-write usa `acceptEdits` e limita as edições ao cwd selecionado. Os dois
adapters passam o prompt após `--`, para que ele nunca seja lido como flag.

**Invariante de segurança:** `RunSpec` é serializado em evento e exportado na auditoria, então
não carrega credenciais, headers nem environment. Segredos entram pela construção do adapter
(`RuntimeAdapterOptions`), que não é persistida. Há teste que falha se alguém adicionar campo de
segredo ao contrato.

### Main (`src/main`)

| Módulo | Responsabilidade |
| --- | --- |
| `orchestration-service.ts` | Cadeia Dev → Reviewer → gate humano; pool de adapters por provider |
| `command-service.ts` | Valida e executa comandos vindos do renderer |
| `prompt-assembler.ts` | Monta o prompt com missão, contexto dirigido, memória e inbox |
| `evidence-service.ts` | Extrai evidência verificável de comandos executados |
| `review-service.ts` | Lê a decisão do revisor; ausência de decisão é reprovação |
| `redaction.ts` | Saneia texto antes do Event Bus, que é append-only |
| `policy-service.ts` | `allow`/`ask`/`deny`, limites e circuit breaker |
| `git-workspace.ts` | Worktrees isolados por escritor e integração condicional |
| `memory-service.ts` | Condensação de memória operacional por tarefa |
| `audit-service.ts` | Exportação JSON sanitizada do projeto |

### Infraestrutura (`src/infrastructure/sqlite`)

Repositório SQLite via WebAssembly — sem módulos nativos. O Main abre `mirante-sabia.db` no
diretório de dados da aplicação e é o único processo com acesso. Instalações anteriores ao rename
têm o `maestri-pixel.db` migrado uma única vez, e apenas quando não existe banco atual.

### ADE e escritório (A1a)

- `app-views.ts`: `parseViewHash` lê o hash. Vazio, `#/canvas` (removido) ou desconhecido abrem a ADE.
- `ade-model.ts`: funções puras sobre o estado projetado. `adeStateFor` reduz o status a quatro
  estados (trabalhando, aguardando você, bloqueado, ocioso); status desconhecido vira `unknown`, com
  a cor de ocioso e o texto "desconhecido". `adeAgentRows` ordena a esquerda pela fila do G1.
  `adeSession` filtra atividade e mensagens só do agente selecionado. `boardFor` monta o quadro.
  `usageRows` monta a barra "Uso" a partir de `providerSignals`.
- `operational-projection.ts` (P2): `projectOperational(state, { now, projectId, providerDetection? })`
  é a projeção operacional única, pura e com `now` injetado. Devolve `agents` (nove estados:
  running, reviewing, delivery_ready, plan_pending, blocked, failed, no_signal, idle, unknown, com
  motivo e `requestIds`), `requests` (um item por pedido — aprovação, plano, falha, bloqueio — com
  `targetId` explícito e ordem estável, mais antigo primeiro), `board` (Revisão só com `in_review`;
  `awaiting_human` em coluna própria, "Entrega pronta") e `counters`. "Sem login" só com evidência
  (detecção do J1 `signed_out` ou motivo registrado inequívoco); perfil ausente é "sem perfil
  declarado". `projectAttention`, `adeAgentRows(..., projection)`, `requestQueue` e `boardFor`
  derivam dela; as formas legadas (um pedido por agente, quatro colunas) ficam até a UI ler a
  projeção. `operational-state-meta.ts` dá rótulo, ícone e cor de cada estado. Não há evento novo.
- `AdeShell.tsx` e `EixoScene.tsx` não têm hooks nem acesso à ponte: recebem dados e callbacks.
  A seleção (`selectedAgentId`) é uma só, no `App`, e vale para a ADE e para a cena.
- `palette.ts` concentra as cores; `ade.css` usa só as variáveis `--ade-*` geradas dela.
  `tests/renderer/palette-contrast.test.ts` mede o contraste AA de cada par.

### Sinais por provider

O que cada adapter envia hoje para o Event Log. [LI] marca o que foi lido no código.
A barra "Uso" segue esta tabela (`providerSignals` em `ade-model.ts`): sinal ausente ou sem
valor aparece como "sem dado".

| Sinal | Codex (`codex-cli`) | Claude (`claude-code`) |
| --- | --- | --- |
| Mensagens | Envia: texto final do `agent_message` [LI `src/runtimes/codex/runtime.ts:47`] | Envia: `result` final [LI `src/runtimes/claude/runtime.ts:74`] |
| Ferramentas | Envia: `item.started`/`item.completed` viram `execution.activity` [LI `codex/runtime.ts:41-46`] | Envia: `tool_use`/`tool_result` viram `execution.activity` [LI `claude/runtime.ts:52-66`] |
| Estado | Envia: ciclo de vida da execução e erro [LI `codex/runtime.ts:34-37`, `src/runtimes/cli-runtime.ts`] | Envia: idem, mais `is_error` [LI `claude/runtime.ts:70-72`] |
| Modelo | Falta: o Mirante passa `--model`, mas o provider não informa o modelo usado [LI `codex/runtime.ts:22-23`] | Falta: idem [LI `claude/runtime.ts:31-32`] |
| Uso: tokens | Envia: `input_tokens`, `cached_input_tokens`, `output_tokens` do `turn.completed` [LI `codex/runtime.ts:52`] | Envia: `usage` das mensagens e do `result` [LI `claude/runtime.ts:75`] |
| Uso: custo | Falta: o Codex não envia custo; a barra mostra "sem dado" | Envia: `total_cost_usd` do `result` [LI `cli-runtime.ts:72`, `claude/runtime.ts:75`] |
| Diff | Falta (G2) | Falta (G2) |

### Fronteira renderer ↔ Main (`src/preload`)

O preload expõe quatro namespaces: `events` (**apenas `list` e `subscribe`**), `commands`,
`workspace` e o runtime. **Não existe `events.publish`:** o renderer não consegue forjar um fato
no log. Toda mutação é um comando que o Main valida antes de emitir o evento correspondente.
`tests/renderer/renderer-commands-only.test.ts` garante isso: a ponte só tem `list` e `subscribe`
em `events`, e nenhum código do renderer chama outra coisa ali.

Os canais IPC usam os prefixos `mirante:runtime:*` e `mirante:commands:*`. `setAgentRuntime` é validado e publicado pelo Main; o provider e o modelo são fixados no evento de execução para preservar o histórico. Disponibilidade e perfil pessoal são verificados antes de preparar/iniciar o dispatch.

### Terminal por worktree (A1b-1, `src/main/terminal`)
- `terminal-sessions.ts`: uma sessão por worktree, criada só por gesto do usuário; reabrir no mesmo worktree reusa a viva. Fechar manda SIGTERM ao grupo e a todo processo da sessão do shell; após 2 s, SIGKILL para quem sobrou. Shell que sai sozinho leva SIGHUP aos jobs restantes. Sair do app manda SIGKILL a toda sessão viva (`will-quit`). Ao encerrar, a tela e os assinantes saem da memória; ficam só os 50 últimos status.
- `terminal-service.ts`: liga as sessões ao Event Log e ao IPC. A lista de worktrees vem do Main (pasta do projeto + `git worktree list`), com id `wt-<sha256 curto>` do caminho. Na abertura do app, `terminal.opened` sem `closed` ganha `terminal.closed` `app_crashed`, sem recriar processo.
- `terminal-ipc.ts`: canais `mirante:terminal:*`. O renderer só manda `{ worktreeId }`, teclas/colar (`kind: 'key' | 'paste'`), tamanho e fechar.
- `pty-shell.ts`: shell com `node-pty` (pseudo-terminal real, `setsid`). O módulo nativo é compilado para o Electron da main com `npm run rebuild:pty` (precisa de make e g++); `npm run test:pty` roda os testes de terminal dentro do Electron.
- Event Log: só `terminal.opened` e `terminal.closed` (worktree, hora, código, motivo). A tela fica só na memória da sessão (até 200 mil caracteres).
- Assinar de novo a mesma sessão pela mesma janela troca a assinatura anterior: voltar a um agente não duplica a saída.

### Terminal no centro da ADE (A1b-2, `src/renderer/src`)
- `terminal-controller.ts` (sem DOM, testado com Main falso): escolhe o worktree do agente selecionado (pasta da execução mais recente dele; sem execução, a pasta do projeto; caminho que o Main não lista vira "worktree não encontrado"). Ao montar, só se liga a uma sessão já viva; o shell nasce só por clique em "Abrir terminal" ou Ctrl+`. Manda ao Main apenas tecla (`key`) ou colar (`paste`), tamanho e fechar; confere o status a cada 1 s e mostra "sessão encerrada (código N)" com "Abrir de novo".
- `TerminalPanel.tsx`: `@xterm/xterm` 6 com `screenReaderMode`, 5000 linhas de rolagem e `@xterm/addon-fit` ligado a um `ResizeObserver`. Copiar: Ctrl+Shift+C; colar: Ctrl+Shift+V ou o colar do sistema (marcado como `paste`). Um terminal por worktree: trocar de agente desmonta a tela, a sessão segue viva e volta com o histórico. Sem `window.mirante` (versão web) mostra "Terminal só no app desktop."; na demonstração fictícia, fica desligado.

## Limites explícitos

- `codex-cli` e `claude-code` têm adapters; `openai-compatible` permanece sem implementação.
- `projectId` ainda é a constante `project-calculator` nos serviços do Main; múltiplos projetos
  não são isolados.
- `codex-cli` e `claude-code` têm adapters; cada agente escolhe provider e modelo no Inspector.
  O projeto declara perfis pessoais por provider; o campo legado `runtimeProfile` segue lido como
  perfil Codex.
- `Agent.runtime` mistura provider e natureza do ator (`'human'`), pendente de separação.
- O Maestro planeja em um disparo; ainda não é um supervisor persistente.
- A ADE lista projetos de `state.projects`, mas o Main ainda grava um projeto só; criar projeto fica para o GP-a.
- `Office.tsx` (cena PixiJS) e seus módulos de layout seguem no código e nos testes, mas não são mais renderizados; a remoção fica para uma PR própria.
- O terminal acompanha o worktree da execução mais recente do agente; agentes sem execução própria compartilham a sessão da pasta do projeto.
- SQLite é local por projeto; sincronização e multiusuário estão fora do escopo.
