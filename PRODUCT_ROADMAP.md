# Maestri Pixel — Roadmap para o Canvas Operacional

## Objetivo de produto

Tornar o Maestri Pixel uma plataforma desktop local na qual o operador conecta agentes em um canvas, compartilha contexto verificável entre eles, acompanha execuções reais e mantém autoridade sobre decisões de risco.

O produto só será considerado funcional quando o canvas deixar de ser uma representação estática e passar a comandar um fluxo recuperável de trabalho: objetivo → contexto → dispatch → mensagens/evidências → revisão → gate humano.

## Estado comprovado em 28 de agosto de 2026

Já funciona:

- Electron, React, TypeScript, Zustand, React Flow, PixiJS e SQLite.
- Event log persistido e replay após reinício.
- Processo Codex real com lifecycle, timeout, cancelamento e shutdown.
- Execuções Dev e Reviewer independentes e correlacionadas.
- Rework, gate humano e aprovação explícita.
- Canvas, Activity e Pixel Office derivados da mesma projeção.
- Dev real em sandbox `workspace-write` e Reviewer real em sandbox `read-only`.
- E2E live reproduzível para o circuito até aprovação humana.
- Inbox por tarefa com mensagens dirigidas incorporadas ao próximo prompt.
- Roster configurável com especialistas, missão e atribuição de tarefa.
- Rota Dev → Reviewer criada no Canvas e obedecida pelas execuções reais.
- Consulta paralela de múltiplos especialistas em modo somente leitura.
- Resumos independentes dos consultores consolidados automaticamente no contexto do Dev responsável.
- DAG persistido de tarefas com desbloqueio automático e propagação de contexto entre entregas.
- Escritores paralelos isolados por Git worktree, revisão no mesmo checkout e integração condicionada ao gate humano.
- Dispatch atômico de toda a fila pronta em workspaces Git.
- Maestro Codex real propõe roster e DAG estruturado, persistido e condicionado à aprovação humana.
- Recovery determinístico de execuções órfãs e memória operacional condensada por tarefa.
- Policy engine `allow`/`ask`/`deny` persistido, aplicado às operações de risco e auditado no Event Log.
- Evidências verificáveis de comandos/testes e do diff Git da entrega, com sanitização de segredos.
- Recovery Center no primeiro viewport para explicar falhas persistidas e oferecer retomada ou nova missão.
- Exportação JSON auditável e sanitizada, contendo snapshot e eventos necessários para reconstruir a operação.
- Limites persistidos de timeout/concorrência e circuit breaker de falhas, aplicados antes do runtime e auditados.
- Operations Center com quadro de fila/runs/gates/falhas/entregas e métricas de capacidade, contexto e handoffs.
- Operations Center expõe o despacho em lote da fila pronta como ação explícita do Maestro, ainda condicionado a workspace, policy e limites.
- Telemetria persistida de output e identidade de sessão exibida por execução e agregada no Operations Center.
- Resume real de sessões Codex no Recovery Center, com fallback explícito quando o provider não retorna identidade.
- Especialistas podem declarar um modelo Codex opcional (por exemplo, `modelo-de-exemplo`); a escolha é persistida no roster/Execution, exibida no Canvas e encaminhada por argv seguro também ao resume.
- O runtime captura contadores de tokens e custo somente quando o provider os reporta; Operations/Inspector deixam explícito quando o custo é desconhecido, sem fabricar estimativas.

Ainda não funciona como plataforma completa:

- projeto, tarefa, roster e rotas já são configuráveis; especialistas criados e os agentes materializados por planos têm definições versionadas, enquanto edição/migração de versões existentes ainda pode evoluir;
- o Maestro já planeja roster e DAG e pode coordenar automaticamente tarefas liberadas quando a policy de implementação está explicitamente em `allow`; no modo padrão `ask`, o operador continua disparando a execução;
- há inbox e memória condensada, e o Recovery Center retoma sessões Codex quando o provider fornece uma identidade; resta suportar sessões de providers adicionais;
- o canvas cria especialistas e agora configura os três tipos de conexão (`delegates`, `reviews`, `approves`); delegação escolhe o developer quando a missão não fixa responsável e o gate exige uma rota Reviewer → humano; conexões compostas e regras de roteamento mais avançadas ainda podem evoluir;
- o Main deriva a audiência dos Context Packs a partir da tarefa e das rotas de revisão; o renderer envia apenas destinatários adicionais escolhidos pelo operador;
- evidências incluem resumo, comandos/testes e diff Git; o audit é exportável e telemetria de output/tokens/session é persistida, mas custos só aparecem quando informados pelo provider;
- múltiplas tarefas, DAG, consultores, escritores isolados, Maestro, recovery, memória, políticas, circuit breaker e limites de execução já funcionam; ainda faltam limites de custo e output configuráveis;
- concorrência de comandos, hidratação e recovery de runs ativos precisam ser endurecidos.
- a retomada de falhas Codex é orientada pela UI e executada pelo mesmo processo Main; resta definir adaptadores de sessão para providers adicionais.

## Arquitetura-alvo

```text
Canvas / Operations / Floor
           |
      comandos IPC
           v
Application Services
  dispatch | context | gates | recovery
           |
  Orchestration Core
 registry | inbox | task ledger | policies
           |
 Runtime Adapters + Workspaces
 Codex sessions | worktrees | evidence capture
           |
 Event Log + projeções + memória
```

Princípios invariantes:

1. Main executa e valida; renderer solicita e apresenta.
2. Eventos persistidos são a fonte de verdade.
3. Contexto tem origem, audiência, causalidade e evidência.
4. Um agente recebe apenas contexto destinado a ele.
5. Toda execução registra o contexto exato que utilizou.
6. Floor e Canvas projetam o estado operacional; não criam uma segunda verdade.
7. Ações destrutivas, externas ou de ampliação de escopo exigem gate.

## Plano incremental

### Marco 1 — Context Pack funcional

Entregas:

- contexto persistido por tarefa, origem, tipo, audiência, execução e evidências;
- comando validado para o operador compartilhar instruções;
- resumo do Dev entregue ao Reviewer como contexto persistido;
- feedback de review rejeitada entregue ao próximo Dev;
- prompts montados a partir do Event Log, não apenas de variáveis em memória;
- visualização e edição do contexto no painel operacional.

Aceite:

- reiniciar o app não perde o contexto;
- Dev e Reviewer recebem apenas itens de sua audiência;
- o rework contém automaticamente as notas do Reviewer;
- testes provam persistência, replay e composição dos prompts.

### Marco 2 — Canvas operacional e inspetor

Entregas:

- seleção de tarefa e agente no canvas;
- inspetor com objetivo, critérios, contexto recebido, execuções, mensagens e evidências;
- criação e edição de tarefa pelo Main;
- conexões configuráveis com semântica de delegação, revisão e aprovação;
- timeline agrupada por correlação e execução;
- feedback humano editável no gate.

Aceite:

- o operador entende o estado em menos de 30 segundos;
- iniciar uma tarefa pelo nó selecionado usa a configuração exibida;
- nenhuma edição de domínio acontece diretamente no renderer.

### Marco 3 — Sessões, inbox e Maestro

Entregas:

- sessão persistida por agente e thread do provider;
- inbox durável com thread, reply, ack e idempotência;
- steering no próximo boundary seguro;
- Maestro real capaz de decompor objetivo e propor DAG;
- recovery que reconcilia executions interrompidas.

Aceite:

- agentes trocam mensagens sem copiar prompts manualmente;
- toda mensagem tem origem, destino, thread e status de entrega;
- reinício restaura sessões como recuperáveis ou terminais, nunca eternamente running.

### Marco 4 — Squad configurável e paralelismo seguro

Entregas:

- Specialist Registry versionado;
- criação de roster no canvas;
- dispatch individual e batch;
- dependências entre tarefas;
- worktree por agente escritor e integração explícita;
- consolidação de convergências e divergências.

Aceite:

- pelo menos três especialistas recebem o mesmo contexto-base;
- duas execuções trabalham em paralelo sem colisão de arquivos;
- revisores entregam análises independentes antes da consolidação.

### Marco 5 — Governança e piloto

Entregas:

- policy engine allow/ask/deny;
- evidências reais de diff, arquivos, comandos e testes;
- circuit breaker e limites de custo/tempo/output;
- redaction de segredos e hardening de paths;
- audit exportável e pacote macOS.

Aceite:

- um comando destrutivo simulado é bloqueado;
- a cadeia pedido → contexto → execução → ferramentas → diff → testes → revisão → aprovação é reconstruível;
- crash e restart preservam toda a operação;
- o cenário E2E com três especialistas passa.

## Ordem imediata

1. Finalizar e testar o Context Pack.
2. Corrigir a race entre hidratação e stream ao vivo.
3. Serializar comandos por projeto/tarefa e garantir idempotência dos gates.
4. Criar o inspetor de tarefa/contexto/evidência.
5. Substituir a tarefa hard-coded por criação operacional.
6. Persistir workspace e reconciliar runs ativos após restart.

## Fora do próximo corte

Múltiplos providers, Slack, colaboração remota, marketplace, Monaco completo e visual 2D avançado permanecem posteriores. Eles não devem atrasar o circuito local confiável de contexto e coordenação.
