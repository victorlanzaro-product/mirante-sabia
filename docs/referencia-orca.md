# Referência: como o Orca funciona e o que o Mirante Sabiá pode aproveitar

Fonte: `stablyai/orca` (MIT), commit `adb4319c` de 16/12/2026, lido em um clone raso.
O Orca tem cerca de 41 mil arquivos. Este documento cobre só o que importa para o Mirante:
arquitetura geral, o modelo de **projetos e worktrees**, e como os agentes rodam e reportam status.

---

## 1. Arquitetura em uma página

```mermaid
flowchart LR
  subgraph Desktop["App Electron"]
    R["Renderer (React 19 + Zustand + Tailwind/shadcn)<br/>sidebar de projetos, abas, splits,<br/>terminal xterm WebGL, Monaco, diff"]
    P["Preload<br/>(ponte IPC tipada)"]
    M["Main (Node)<br/>repos, worktrees, git, persistência,<br/>hook server, orquestração, integrações"]
    R <--> P <--> M
  end

  D["Daemon de terminais (orcad)<br/>processo separado que segura os PTYs"]
  M <-->|socket local| D
  D --> T1["PTY: claude"] & T2["PTY: codex"] & T3["PTY: shell"]

  H["Hook server (loopback HTTP)<br/>porta + token por sessão"]
  T1 -- "hooks do agente<br/>(SessionStart, Stop, ...)" --> H
  T2 -- "OSC 7501 no stream" --> D
  H --> M

  CLI["CLI `orca`<br/>(worktree, orchestration, browser...)"] --> M
  Mob["App mobile / runtime remoto / SSH"] <--> M
  M --> FS[("orca-data.json<br/>+ ~/orca/workspaces/&lt;repo&gt;/&lt;nome&gt;")]
```

Peças principais:

| Peça | Onde fica | O que faz |
| --- | --- | --- |
| Renderer | `src/renderer/src` | Interface. Store Zustand fatiado (`store/slices`, `projects`, `workspaces`, `terminals`, `workspace-layout`). Nunca fala com o git direto. |
| Main | `src/main` | Dono do estado: repos, worktrees, git, persistência, integrações (GitHub, Linear, Jira...), servidor de hooks, orquestração. |
| Daemon de terminais | `src/main/daemon`, `src/main/orcad` | Processo à parte que mantém os PTYs vivos. Fechar ou atualizar o app não mata o agente; o scrollback sobrevive. |
| Hook server | `src/main/agent-hooks` | Recebe POSTs dos hooks que o Orca instala em cada CLI (no Claude Code, em `~/.claude/settings.json`). É assim que ele sabe se o agente está trabalhando, esperando você ou terminou. |
| CLI `orca` | `src/cli` | Os próprios agentes usam para criar worktrees, mandar mensagens e abrir workers. |
| Persistência | `src/main/persistence` | Arquivo JSON (`orca-data.json`) com gravação atômica, e não um banco. |

Stack: Electron 45, React 19, Zustand 5, Tailwind 4 + shadcn/Radix, xterm.js 6 (WebGL),
`node-pty`, Monaco, `ssh2`. É bem próxima da do Mirante (Electron 45, React 19, Zustand, xterm,
node-pty). A diferença está no escopo, não na tecnologia.

---

## 2. Projetos e worktrees (o mergulho)

### 2.1 O modelo de dados

```mermaid
erDiagram
  PROJECT ||--o{ REPO : "members (0..N)"
  REPO ||--o{ WORKTREE : "git worktree"
  WORKTREE ||--o{ TAB : "abas e splits"
  TAB ||--o| AGENT_SESSION : "1 agente por painel"
  PROJECT {
    string id
    string displayName
    string badgeColor
    string shortCode
    ProjectMember[] members
    ProjectConfig config
  }
  REPO {
    string id
    string path
    string displayName
    string worktreeBaseRef "ex.: origin/main"
    string worktreeBasePath
    hookSettings hookSettings
  }
  WORKTREE {
    string path
    string branch
    string displayName
    string baseRef
    bool isPinned
    bool isArchived
    bool isUnread
    number lastActivityAt
    string createdWithAgent
    links linkedPR_issue
  }
```

Tipos reais: `src/shared/project/project-types.ts` (`Project`),
`src/shared/repository/repo-types.ts` (`Repo`), `src/shared/worktree/meta-types.ts` (`WorktreeMeta`).

- **Projeto** é o item de cima da sidebar. Na maioria dos casos, 1 projeto = 1 repo. Também pode
  agrupar vários repos e pastas soltas (*multi-repo project*).
- **Repo** é um checkout principal registrado, com `worktreeBaseRef` (de onde nascem os worktrees).
- **Worktree** (ou *workspace*) é uma tarefa: diretório próprio em disco, branch própria e terminais
  próprios. O git não guarda os metadados do Orca (nome exibido, pin, arquivado, não lido, links de
  PR/issue, agente usado); eles ficam em `WorktreeMeta`.
- O Orca **descobre** worktrees com `git worktree list` e **cruza** com os metadados salvos. Worktrees
  que ele não criou ficam ocultos por padrão ("Non-Orca worktrees").

### 2.2 Onde as coisas ficam em disco

- Worktrees: `~/orca/workspaces/<nome-do-repo>/<nome-aleatório>`. Os nomes aleatórios são de peixes;
  este próprio repositório está em `~/orca/workspaces/mirante-sabia/turbot`. O caminho base pode mudar
  por repo (`worktreeBasePath`).
- Estado do app: `orca-data.json`, com gravação atômica (`atomic-snapshot-writer.ts`).
- Por repo, versionado: `orca.yaml` (scripts de setup, abas padrão, `worktree.sharedDirectories`) e
  `.worktreeinclude` (arquivos ignorados pelo git a **copiar** para cada worktree novo, como `.env`).

### 2.3 Ciclo de vida de uma tarefa

```mermaid
stateDiagram-v2
  [*] --> Criando: nome + "começar de" + agente<br/>(+ link opcional de PR/issue)
  Criando --> Trabalhando: git fetch + worktree add<br/>em segundo plano, setup do orca.yaml
  Trabalhando --> Revisando: diff contra o ref de origem,<br/>comentários por linha devolvidos ao agente
  Revisando --> Trabalhando: pedir ajustes
  Revisando --> Entregando: commit, push, PR, checks
  Entregando --> Arquivado
  Trabalhando --> Dormindo: sleep (libera recursos)
  Dormindo --> Trabalhando
  Arquivado --> [*]: delete remove diretório e branch
```

Detalhes que fazem a experiência funcionar:

1. **Criar não bloqueia.** O diálogo fecha na hora, e o `git fetch` e o `git worktree add` continuam em
   segundo plano, com uma linha de progresso na sidebar.
2. **"Começar de"** aceita o ref base, outra branch local (para empilhar trabalho), um SHA ou uma
   branch remota.
3. **Arquivos ignorados pelo git** (`node_modules`, `.env`) chegam ao worktree novo por symlink, por
   clone APFS ou por cópia, conforme a configuração.
4. **A branch ganha nome** a partir do nome da tarefa ou da issue vinculada. Se o nome foi gerado
   automaticamente, ele é refeito depois da primeira mensagem ao agente.
5. **Worktrees filhos**: um worktree pode ter filhos. Isso aparece aninhado na sidebar e é usado pela
   orquestração.
6. **Limpeza**: regras automáticas (desligadas por padrão) e um gerenciador de recursos para apagar
   em lote.

### 2.4 A sidebar

- Linha de cima = projeto (cor, ícone). Embaixo, os worktrees ativos, cada um com o **ponto de status
  do agente**: girando = trabalhando, `?` âmbar = precisa de você, verde = pronto, vermelho = falhou,
  cinza = parado.
- Pin, renomear com duplo clique, arquivar, dormir, apagar. Filtros (dormindo, branch padrão, criados
  por automação ou CLI).
- `Cmd-J` abre a paleta para pular para qualquer worktree.

---

## 3. Agentes: como rodam e como o Orca sabe o que estão fazendo

- **O agente roda interativo, num PTY de verdade.** O Orca abre `claude` ou `codex` no terminal do
  worktree, como você faria à mão. Ele não usa o modo `-p`. Você pode digitar no agente a qualquer
  momento.
- **O status vem de dois canais:**
  1. **Hooks gerenciados.** O Orca instala hooks em cada CLI suportado. O hook faz POST em um servidor
     loopback com `ORCA_AGENT_HOOK_PORT`, `ORCA_AGENT_HOOK_TOKEN` e `ORCA_PANE_KEY`, injetados no
     ambiente do PTY. É assim que ele liga o evento ao painel certo.
  2. **OSC 7501** (*Program Status Protocol*): o agente escreve o próprio status no stream do terminal.
     Claude Code (2.1.295+), Codex, Grok e pi já suportam.
  Quando os dois falam, o hook ganha. O OSC 7501 cobre o caso em que não há hook.
- **Orquestração** (`orca orchestration`, experimental): *Run* (caixa de entrada do coordenador) →
  *Tasks* com dependências → *Dispatch* (uma tentativa num terminal) → *worker_done* → *decision gates*
  (perguntas que bloqueiam até alguém responder). O coordenador encerra o turno e é acordado quando um
  worker responde.

---

## 4. Mirante Sabiá × Orca

| Tema | Mirante Sabiá hoje | Orca |
| --- | --- | --- |
| Projetos | **Um projeto ativo** por vez, com até 10 recentes (`active-project.ts`). Trocar de projeto troca o escopo do app inteiro. | **Vários projetos abertos ao mesmo tempo** na sidebar, cada um com seus worktrees. |
| Worktrees | Temporários, em `tmpdir()/mirante-sabia-worktrees/<repo>`, em `--detach`, um por execução do Dev (`git-workspace.ts`). Invisíveis para você. | Persistentes, com branch, nome e metadados. São a unidade de trabalho que você vê e escolhe. |
| Como o agente roda | Headless: `claude -p --output-format stream-json` (`runtimes/claude/runtime.ts`), lendo JSONL. | Interativo num PTY, e você pode intervir. |
| Status do agente | Derivado do stream JSONL e do registro de eventos. | Hooks + OSC 7501, mapeados para 5 estados com o mesmo ícone em toda a UI. |
| Papéis | **Maestro / Dev / Reviewer** com regras de autonomia e aprovação. | Sem papéis fixos. A orquestração é genérica (Run/Task/Dispatch/gate). |
| Persistência | SQLite com registro de eventos (`core/event-bus`, `projector`). | JSON com gravação atômica. |
| Integração | Cherry-pick verificado na branch local, sem push. | Commit, push, PR e checks dentro do app. |
| Identidade | Pixel art do Cerrado, Escritório, bichos com estado. | Visual neutro de ferramenta. |

**Leitura:** o Mirante já tem coisas que o Orca não tem: governança (papéis, aprovação em duas etapas,
auditoria) e identidade (Escritório). O que falta para ele "parecer uma ADE" é o **eixo de
projetos e worktrees como coisa visível e persistente**. Hoje o worktree é um detalhe interno de cada
execução. No Orca, ele é o centro da interface.

---

## 5. Proposta: "Projetos" no Mirante, com a sua cara

Em fases, cada uma entregável sozinha:

**Fase 1: vários projetos visíveis ao mesmo tempo.**
- Trocar o `ProjectRegistryState { activeId, recent }` por uma lista de projetos abertos (cada um com
  cor e ícone, como o `badgeColor`/`repoIcon` do Orca), mantendo um "projeto em foco".
- A sidebar da tela Trabalho passa a mostrar projeto → squad/tarefas, com o ponto de status por
  tarefa (reaproveitar os 5 estados do Orca: trabalhando, precisa de você, pronto, falhou, parado).
- `F8` ("próximo pedido") passa a varrer **todos** os projetos.

**Fase 2: worktree como tarefa visível.**
- Sair do `tmpdir()` para um diretório estável (ex.: `~/mirante/tarefas/<repo>/<nome>`) com **branch
  nomeada** a partir do título da tarefa, em vez de `--detach`.
- Guardar metadados próprios por worktree (título, papel, agente, pin, arquivado, não lido), como o
  `WorktreeMeta`, cruzando com `git worktree list` na inicialização.
- Copiar `.env` e afins com um `.worktreeinclude`. É barato e resolve o "worktree novo não roda".

**Fase 3: status em tempo real pelo hook.**
- Instalar um hook do Claude Code e do Codex que faça POST num servidor loopback com token e id do
  painel, igual ao Orca. Isso alimenta direto a **pose do bicho no Escritório**, sem depender só do
  JSONL.
- Considerar um modo interativo (PTY) para o Dev, além do headless, para você poder intervir.

**O que vale manter como identidade do Mirante:** os papéis com aprovação, o registro de eventos
auditável, o Escritório. O Escritório pode virar a "sidebar visual": cada projeto é uma sala, cada
tarefa é uma mesa.

**O que não vale copiar agora:** daemon de PTY separado, SSH/runtime remoto, mobile, multi-repo,
browser embutido e as integrações com GitHub/Linear/Jira. Cada um desses é um produto à parte dentro
do Orca.
