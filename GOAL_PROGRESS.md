# Goal Progress — Vertical Slice Operacional

## Checkpoint 4 — Canvas operacional e contexto compartilhado (em andamento)

Data: 2026-08-28

- Blueprint de arquitetura convertido em requisitos e em `PRODUCT_ROADMAP.md`.
- `Context` registra tarefa, origem, tipo, audiência, execução, evidências e horário.
- Operador compartilha contexto persistido com Dev e Reviewer pela UI.
- Resumo do Dev vira contexto dirigido ao Reviewer antes da revisão.
- Review rejeitada vira feedback dirigido ao próximo Dev.
- Prompts são enriquecidos a partir do contexto reconstruído do Event Log.
- Buffer de hidratação preserva eventos que chegam durante o replay inicial.
- Nós do Canvas agora são selecionáveis e destacam o agente inspecionado.
- Inspetor operacional mostra tarefa, critérios, Context Packs, execuções e evidências por agente.
- Inspeção visual no Electron confirmou a hierarquia, legibilidade e integração com a estética pixel/control-room.
- Operador cria novas tarefas com título, objetivo, escopo e critérios de aceite.
- Seletor de tarefa ativa alimenta Canvas, inspetor, controles e gates.
- Workspace escolhido é persistido no Event Log e restaurado após restart.
- Runtime bloqueia dispatch enquanto nenhum workspace tiver sido escolhido.
- Recovery em SQLite prova restauração do workspace e de tarefas criadas pelo operador.
- Instalações novas iniciam como projeto vazio; a calculadora ficou restrita ao modo explícito de exemplo dos testes.
- Nome e objetivo do projeto são configuráveis e persistidos pelo operador.
- Prompt do Dev é derivado da tarefa ativa, incluindo escopo e critérios, sem texto fixo da calculadora.
- Retry de uma tarefa falha volta deterministicamente por `queued` antes da nova execução.
- Runtime Codex aceita workspaces não-Git explicitamente escolhidos pelo operador.
- Dev executa com sandbox `workspace-write`; Reviewer executa separadamente com sandbox `read-only`.
- E2E live opcional cobre Codex real → arquivo → Reviewer real → Context Packs → gate → aprovação humana.
- Execução live validada em workspace temporário: 1 teste passou em 26,9 segundos.
- Inbox persistida registra tarefa, thread, remetente, destinatário e intenção (`request/query/propose/inform/done`).
- Mensagens humanas dirigidas entram automaticamente no próximo prompt do agente.
- Dev → Reviewer e Reviewer → Maestro/Dev produzem handoffs operacionais auditáveis.
- Inspetor do Canvas exibe inbox e handoffs por agente, diferenciando entrada e saída.
- E2E live com handoffs reais passou em 31,2 segundos.
- Operador cria especialistas `developer` e `reviewer` com nome e missão persistidos.
- Nova tarefa pode ser atribuída ao developer escolhido no roster.
- Rota de revisão Dev → Reviewer é configurada no Canvas e controla o handoff real do runtime.
- Prompt de cada execução inclui a missão do especialista selecionado.
- E2E live com roster e rota customizados passou em 34,2 segundos.
- Inspeção visual confirmou o painel de squad, a rota de revisão e o Canvas em uma janela Electron real.
- Operador seleciona vários especialistas para uma consulta paralela antes da implementação.
- Consultores executam simultaneamente em sandbox `read-only`, recebem o mesmo Context Pack e não alteram o workspace.
- Cada consulta produz evidência, handoff e `consultation_summary` persistido para o Dev responsável.
- O Dev é bloqueado enquanto consultas estão ativas, evitando leitura concorrente com escrita no workspace.
- Cancelamento operacional encerra todas as execuções ativas da tarefa, não apenas a primeira.
- E2E real com dois consultores Codex paralelos passou em 16,6 segundos; o circuito Dev → Reviewer → humano passou no mesmo run em 25,2 segundos.
- Tarefas agora registram dependências explícitas e formam um DAG persistido.
- Tarefa dependente permanece em `draft` até todos os pré-requisitos chegarem a `completed`.
- Aprovação do último pré-requisito libera automaticamente a próxima tarefa e envia uma solicitação ao Dev responsável.
- Resumos e evidências das implementações anteriores viram Context Packs `decision` para o Dev e Reviewer da tarefa liberada.
- Editor “Nova missão” permite selecionar pré-requisitos e explica o bloqueio antes da criação.
- Inspetor mostra o estado de cada pré-requisito da tarefa selecionada.
- Recovery SQLite cobre a restauração de dependências e tarefas bloqueadas.
- Implementações em workspace Git agora recebem um worktree temporário exclusivo por execução.
- Reviewer usa exatamente o mesmo worktree e commit produzido pelo Dev, em sandbox `read-only`.
- O commit isolado só é aplicado ao workspace principal durante a aprovação humana.
- Workspace principal sujo bloqueia integração sem sobrescrever alterações do operador.
- Conflito de cherry-pick é abortado e revertido antes de retornar o erro ao gate.
- Rework reutiliza o worktree anterior e amenda a entrega para continuar como um commit integrável.
- Dois escritores concorrentes foram validados em worktrees independentes com integração não conflitante.
- Workspace não-Git mantém o fluxo simples, mas rejeita escritores simultâneos.
- “Executar fila” faz preflight atômico e dispara todas as tarefas prontas em paralelo quando há isolamento Git.
- E2E Codex real provou que a entrega não aparece no projeto principal antes do gate e é integrada somente após aprovação.
- Maestro agora executa como um agente Codex real em sandbox `read-only` e analisa objetivo + workspace.
- Saída do Maestro passa por contrato estruturado para especialistas, rotas de revisão, tarefas, critérios e dependências.
- Validação rejeita chaves duplicadas, referências inválidas, ciclos e múltiplos reviewers para o mesmo developer.
- Proposta fica persistida como `proposed`; nenhum agente ou tarefa é criado antes da decisão humana.
- Painel do Maestro mostra resumo, especialistas e DAG completo com ações explícitas de rejeitar ou aplicar.
- Aplicação aprovada cria IDs determinísticos, roster, conexões e tarefas; apenas raízes do DAG entram na fila.
- Proposta pendente sobrevive ao restart e pode ser aplicada depois da recuperação do SQLite.
- Extrator JSON balanceado tolera texto/blocos auxiliares sem relaxar a validação semântica.
- E2E real confirmou Maestro → proposta sem efeitos → aprovação humana → roster e DAG materializados.
- Startup reconcilia `queued`, `starting` e `running` órfãos como execuções interrompidas, sem deixá-las eternamente ativas.
- Reconciliação é idempotente, diferencia planning/consultation de escritores e preserva metadados do worktree para retry.
- Tarefas de implementação/review interrompidas viram `failed` recuperável e o agente volta a `waiting`.
- Cada reconciliação gera uma memória operacional com objetivo, critérios, decisões, handoffs, execuções e evidências.
- Context Pack `memory_summary` registra até qual evento foi condensado e não é duplicado sem novos fatos.
- Ao acumular mais de 12 itens novos, a memória é condensada automaticamente antes do próximo prompt.
- Prompts passam a usar a memória mais somente contexto/mensagens posteriores, limitando crescimento indefinido.
- Operador também pode solicitar “Condensar memória” manualmente pela UI; o resultado aparece no Inspetor.
- Policy engine persistido aplica `allow`, `ask` e `deny` a planejamento, consulta, implementação, lote, integração e aplicação de plano.
- Toda avaliação de política vira uma decisão auditável; uma negação impede o efeito antes de iniciar o runtime ou integrar código.
- Saídas estruturadas de comandos do Codex viram evidências de teste/log com comando e output.
- Entregas isoladas registram stat e patch do commit Git como evidência vinculada à execução.
- Segredos comuns em comandos, outputs e diffs são sanitizados antes da persistência.
- Smoke test Electron abriu Governança, exibiu as seis regras e persistiu `policy.configured` no mesmo Event Log da Activity.
- Recovery Center aparece no primeiro viewport quando a missão selecionada está `failed`.
- A retomada explica o erro real da última execução, tentativa, worktree/workspace e evidências preservadas.
- O operador pode selecionar o workspace, retentar a mesma missão ou abrir uma nova missão pré-preenchida sem perder o histórico.
- Inspeção visual confirmou Recovery Center + Canvas + Inspector + Activity simultaneamente na janela Electron.
- Exportação de auditoria gera JSON versionado com snapshot projetado e Event Log replayável.
- Export aplica redaction defensiva a chaves sensíveis e padrões comuns de token antes da gravação.
- O caminho é sempre escolhido explicitamente pelo operador em diálogo nativo; o renderer não acessa o filesystem.
- Governança persiste timeout por execução, máximo de execuções simultâneas e limiar de falhas consecutivas.
- Timeout configurado é propagado para cada processo Codex, incluindo Maestro, consultas, Dev e Reviewer.
- Dispatch individual, consultas e lote verificam capacidade antes de iniciar; lote excedente falha atomicamente.
- Circuit breaker abre após N implementações terminais sem sucesso posterior e registra a negação como decisão auditável.
- Uma implementação bem-sucedida fecha o breaker naturalmente; limites inválidos ou excessivos são rejeitados pelo Main.
- Inspeção visual confirmou os três controles de recursos integrados ao painel de Governança.
- Operations Center deriva fila, execuções, gates, falhas e concluídas do mesmo replay persistido.
- Resumo operacional exibe capacidade usada, gates pendentes, Context Packs, handoffs e estado real do circuit breaker.
- Cada tarefa aparece numa raia acionável; selecionar o cartão troca a missão ativa do Canvas e do Inspector.
- Estados vazios são explícitos e o painel continua útil tanto com uma missão quanto com um DAG completo.
- Inspeção visual confirmou Recovery + Operations + Canvas no primeiro viewport, com a falha histórica na raia “Atenção”.
- Runtime expõe `outputBytes`, `outputLines` e `providerThreadId` no resultado terminal.
- Projector preserva telemetria e identidade de sessão durante replay, sem quebrar eventos antigos.
- Inspector mostra volume por execução e prefixo da sessão do provider quando disponível.
- Operations Center agrega output processado em KB/linhas para a visão do projeto.
- Testes do adapter provam captura de thread, bytes e linhas; orchestration prova persistência no Execution.
- O CLI local foi verificado em `codex-cli 0.150.1` e oferece `codex exec resume <SESSION_ID> <PROMPT>`.
- Recovery Center usa resume real quando há `providerThreadId`; sem sessão, mantém fallback explícito para novo re-run com histórico.
- Resume cria nova tentativa e preserva a Execution anterior, reaproveitando o worktree quando ele existe.
- Testes cobrem argv explícito de resume, Recovery “Retomar sessão” e service iniciando a nova tentativa com o thread anterior.
- Roster configurável aceita um modelo opcional por especialista, preserva-o no replay da Agent/Execution, mostra-o no Canvas/Inspector e encaminha o override ao processo sem shell.
- Testes cobrem validação de identificadores de modelo, replay e argv de execução com o modelo selecionado.
- Telemetria de runtime agora preserva tokens de entrada/cache/saída e custo informado pelo provider, mantendo bytes/linhas para eventos antigos e exibindo “custo não informado” quando não há dado confiável.
- Operations Center agrega tokens e custo por projeto; Inspector mostra os contadores por execução para auditoria e diagnóstico.
- Configurador do Canvas agora registra delegação Maestro → especialista, revisão Dev → Reviewer e aprovação Reviewer → humano, com regras de papéis validadas no Main e IDs determinísticos para idempotência.
- O grafo passou a ter efeito operacional: uma missão sem responsável explícito usa a última delegação Maestro → developer, uma revisão aprovada só abre gate quando o Reviewer tem rota de aprovação humana, e planos aprovados materializam delegação, revisão e aprovação.
- A audiência dos Context Packs passou a ser resolvida no Main: o responsável e os Reviewers conectados recebem automaticamente o contexto, enquanto consultores entram apenas como destinatários adicionais explícitos.
- O Specialist Registry foi materializado no Event Log: cada especialista novo ou proveniente de plano recebe `specialistId` e versão `1.0.0`; agentes e execuções preservam essa referência para auditoria, e Canvas/Inspector a exibem.
- O Operations Center ganhou o comando explícito “Maestro: despachar fila”, que usa o batch dispatch existente sem ultrapassar workspace, policy ou limites de concorrência.
- O serviço agora observa `task.queued` e `plan.applied` e faz uma varredura após o recovery: com `implementation: allow`, o Maestro despacha tarefas prontas de forma serializada e idempotente; com `ask` ou `deny`, nenhuma execução automática é iniciada.
- Pixel Office interativo está conectado ao estado de seleção do App: clicar em um agente ou estação troca o Inspector/tarefa ativa sem criar uma segunda fonte de verdade.
- A jornada do chefe está no primeiro viewport: boas-vindas, escolha de autonomia, Posto de comando, linha direta e editor de plano.
- A linha direta interpreta a intenção no Main (`recordMaestroIntent`): aplica policy, plano, gate, grito, pausa ou planejamento no mesmo circuito de comandos, e persiste a resposta do Maestro como `message.sent`.
- O roteador de intenção é um módulo puro compartilhado (`src/shared/maestro-intent.ts`), testável sem Electron.
- Atalhos I/M/A/C do escritório disparam os mesmos comandos contextuais do painel, ignorados enquanto o operador digita.
- Agentes com execução `queued` ocupam até três pontos diante da mesa do Maestro (`delegating`); o excedente segue para a hot desk em `starting`.
- Escritório, Canvas, Atividade e Configurações são shells de rota separados; o tema natural (paper/sage) é a fonte visual da chrome.

Evidência atual:

- `npm test`: suíte unitária do Event Log, Office, intenção do Maestro e command service.
- `npm run typecheck`: passando.
- `npm run build`: passando.

Próximo checkpoint:

- Endurecer o motor (limites de custo/output, multi-projeto) só depois que um operador real completar a jornada do chefe; providers adicionais permanecem posteriores.

## Checkpoint 1 — Fundação verificável

Data: 2026-08-23

Concluído:

- Domínio separado em `Task`, `Execution`, `Evidence` e `Approval`.
- State machines de tarefa e execução.
- Projector idempotente e reidratação por eventos.
- Event Bus sem retransmissão de duplicatas.
- SQLite com migration e ordem monotônica de replay.
- Runtime Codex com JSONL incremental, timeout, cancelamento e shutdown.
- Runtime integrado ao lifecycle do Electron Main.
- Aprovação não conclui tarefa sem gate pendente.
- `updatedAt` acompanha transições de tarefa.
- Evidência gravada antes da execução é reassociada no replay.
- Falha de tarefa rejeitada em estados inválidos.
- Vitest instalado e suíte habilitada.

Evidência:

- `npm test`: 6 arquivos, 23 testes passando.
- `npm run typecheck`: passando.
- `npm run build`: passando.

Próximo checkpoint:

- Criar command gateway validado no Main.
- Remover `events.publish` do bridge/preload/renderer.
- Emitir entidades iniciais pelo Main e remover seed hardcoded.
- Implementar Reviewer como `Execution` separada.
- Registrar evidências e abrir `Approval` pendente após revisão aprovada.

Goal permanece ativo: ainda faltam UI operacional, rework completo e E2E com recovery.

## Checkpoint 2 — Fronteira de comandos

Data: 2026-08-23

Concluído:

- Removido o canal arbitrário `events.publish` do renderer, preload e Main.
- Bootstrap idempotente das entidades iniciais passou a ser um comando do Main.
- Decisões de Reviewer validam tarefa, execuções, resultado e vínculo pai/filho.
- Aprovação humana valida um gate realmente pendente antes da decisão.
- Testes cobrem bootstrap repetido, review vinculado e aprovação inválida/válida.

Evidência:

- `npm test`: 7 arquivos, 27 testes passando.
- `npm run typecheck`: passando.
- `npm run build`: passando.

Próximo checkpoint:

- Executar Reviewer como uma segunda `Execution` real.
- Registrar evidência da implementação e interpretar a decisão do Reviewer.
- Remover seed/simulador da UI e exibir os controles conforme o estado projetado.
- Validar rework e recuperação após reinício.

## Checkpoint 3 — Vertical slice operacional

Data: 2026-08-23

Concluído:

- Dev e Reviewer são execuções Codex distintas e persistidas.
- A revisão referencia a implementação por `parentExecutionId`.
- Cada execução concluída registra evidência antes do resultado.
- Saída estruturada inválida do Reviewer reprova de forma segura.
- Review aprovada abre um `Approval` pendente; somente a decisão humana conclui.
- Review ou aprovação rejeitada retorna a tarefa para rework.
- UI removida de seed e simulação; todas as visões usam o mesmo replay persistido.
- UI oferece executar/cancelar, acompanha Reviewer e apresenta o gate humano.
- Recovery fecha e reabre SQLite, recompõe Execution/Evidence/Approval e continua a decisão.

Evidência final:

- `npm test`: 9 arquivos, 31 testes passando.
- `npm run typecheck`: passando.
- `npm run build`: passando.
- Busca por `events.publish`, `mirante:events:publish`, simulador e seed: nenhuma ocorrência.
