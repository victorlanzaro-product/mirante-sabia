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
Renderer (Canvas / Activity / Operations / Pixel Office / Inspector)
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
único `needsYou` por agente com prioridade determinística. HUD, escritório e Squad agora consomem
essa projeção; a fila ordena por `since` e id. A projeção não depende da cena nem do Canvas e pode
ser reutilizada pela ADE e pela visualização “Ver no escritório”. Estados legíveis e sinal de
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

### Fronteira renderer ↔ Main (`src/preload`)

O preload expõe quatro namespaces: `events` (**apenas `list` e `subscribe`**), `commands`,
`workspace` e o runtime. **Não existe `events.publish`:** o renderer não consegue forjar um fato
no log. Toda mutação é um comando que o Main valida antes de emitir o evento correspondente.

Os canais IPC usam os prefixos `mirante:runtime:*` e `mirante:commands:*`. `setAgentRuntime` é validado e publicado pelo Main; o provider e o modelo são fixados no evento de execução para preservar o histórico. Disponibilidade e perfil pessoal são verificados antes de preparar/iniciar o dispatch.

## Limites explícitos

- `codex-cli` e `claude-code` têm adapters; `openai-compatible` permanece sem implementação.
- `projectId` ainda é a constante `project-calculator` nos serviços do Main; múltiplos projetos
  não são isolados.
- `codex-cli` e `claude-code` têm adapters; cada agente escolhe provider e modelo no Inspector.
  O projeto declara perfis pessoais por provider; o campo legado `runtimeProfile` segue lido como
  perfil Codex.
- `Agent.runtime` mistura provider e natureza do ator (`'human'`), pendente de separação.
- O Maestro planeja em um disparo; ainda não é um supervisor persistente.
- SQLite é local por projeto; sincronização e multiusuário estão fora do escopo.
