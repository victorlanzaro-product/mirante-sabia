# Mirante Sabiá — Plano de Implementação

## Objetivo do próximo marco

Transformar o protótipo atual em uma vertical slice operacional confiável:

> um operador abre um workspace, despacha uma tarefa para um agente Codex, acompanha a execução, recebe uma entrega com evidências, solicita uma revisão independente, decide um gate humano e recupera toda a operação após reiniciar o aplicativo.

O Floor pixel-art e o Canvas continuam como projeções do estado, mas não comandam a execução nem definem a prioridade do desenvolvimento.

## Decisões para esta etapa

1. Manter Electron, React, TypeScript, Zustand, PixiJS e SQLite.
2. Manter Codex como único provider até o fluxo completo ser confiável.
3. Evoluir a estrutura atual incrementalmente; não migrar para monorepo agora.
4. Separar `Task` de `Execution`: uma tarefa pode ter execução de implementação, revisão e tentativas futuras.
5. Persistir entidades operacionais e não depender de estado inicial hardcoded no renderer.
6. Validar todo comando IPC e toda transição de estado no processo principal.
7. Tratar evidências, aprovação humana e auditoria como parte do MVP, não como acabamento posterior.

## Vertical slice de referência

1. Operador escolhe um workspace.
2. Operador cria uma tarefa com objetivo, escopo e critérios de aceite.
3. O sistema cria uma `Execution` para o especialista Dev.
4. O adapter Codex executa a solicitação e publica eventos estruturados de lifecycle.
5. A entrega registra resumo, arquivos alterados, testes e evidências.
6. O sistema cria uma execução separada para o Reviewer, em modo read-only.
7. O Reviewer aprova ou devolve a tarefa com achados verificáveis.
8. Uma revisão aprovada abre um gate humano.
9. O operador aprova ou rejeita a entrega.
10. O estado completo é restaurado após fechar e abrir o app.

## Modelo mínimo de domínio

### Entidades

- `Project`: workspace, objetivo e configuração.
- `Specialist`: definição versionada de Dev e Reviewer.
- `Task`: intenção de trabalho, responsável atual e critérios de aceite.
- `Execution`: tentativa concreta executada por um runtime.
- `Evidence`: arquivo, teste, log ou resultado verificável.
- `Approval`: gate pendente e sua decisão.
- `AuditEvent`: fato imutável e ordenado da operação.

### Estados

`Task`

```text
draft → queued → in_progress → in_review → awaiting_human → completed
                      ↘ failed       ↘ queued (rework)
```

`Execution`

```text
queued → starting → running → succeeded | failed | cancelled | timed_out
                              succeeded → reviewed → accepted
```

`Approval`

```text
pending → granted | rejected | expired
```

## Fase 1 — Fundação executável

### Entregas

- Instalar e estabilizar o ambiente de desenvolvimento.
- Adicionar testes unitários e de integração mínimos.
- Criar schemas runtime para IPC, eventos e payloads.
- Introduzir `Execution`, `Evidence` e `Approval` no domínio.
- Implementar reducers/state machines puros para transições.
- Versionar o schema SQLite e criar migrations.
- Remover a autoridade de publicação arbitrária de eventos do renderer.

### Critérios de aceite

- `npm run typecheck`, `npm test` e `npm run build` passam.
- Um evento inválido ou uma transição impossível é rejeitado no Main.
- Eventos duplicados não alteram projeções.
- Reiniciar o app restaura projeto, tarefa, agentes e execução sem defaults ocultos.

## Fase 2 — Execução Codex observável

### Entregas

- Substituir o spawn simples por um serviço de lifecycle de execução.
- Implementar `start`, `cancel`, timeout e cleanup de processos órfãos.
- Normalizar a saída JSONL do `codex exec` em eventos do domínio.
- Registrar stdout/stderr bruto como log, sem usá-lo como única fonte de estado.
- Persistir workspace e configuração do provider.
- Exibir status e erro de disponibilidade do Codex antes do dispatch.

### Critérios de aceite

- Uma execução possui ID próprio, horários de início/fim e resultado terminal.
- Fechar a janela não deixa um processo Codex órfão.
- Cancelamento e falha produzem estados determinísticos.
- O operador consegue distinguir `starting`, `running`, `failed` e `succeeded`.

## Fase 3 — Dev → Reviewer → Humano

### Entregas

- Criar definições versionadas dos especialistas Dev e Reviewer.
- Padronizar o resultado do agente: `summary`, `evidence`, `findings`, `recommendations`, `needsApproval` e `nextActions`.
- Capturar arquivos alterados e comandos de teste como evidências.
- Executar o Reviewer separadamente e, por padrão, em modo read-only.
- Implementar aprovação, reprovação e ciclo de rework.
- Substituir os botões de simulação pelo fluxo operacional; manter demo apenas em modo explícito de desenvolvimento.

### Critérios de aceite

- O Reviewer não aprova sem evidência mínima.
- Revisão reprovada retorna a tarefa ao Dev com notas persistidas.
- Revisão aprovada cria exatamente um gate humano pendente.
- A tarefa só chega a `completed` após aprovação humana explícita.

## Fase 4 — Operations UI e auditoria

### Entregas

- Criar tela de dispatch com objetivo, escopo, restrições e critérios de aceite.
- Criar painel de execução com log, resultado, evidências e controles.
- Criar Gate Center com impacto, justificativa e ações de aprovar/rejeitar.
- Criar timeline de auditoria filtrável por tarefa e execution.
- Fazer Canvas, Activity e Floor projetarem o mesmo estado operacional.
- Adicionar ação explícita de criar novo run e arquivar runs anteriores.

### Critérios de aceite

- O estado da operação é compreensível em menos de 30 segundos.
- Toda decisão exibe origem, horário, ator e execution correlacionada.
- Um run persistido não impede iniciar outro.
- Nenhuma tela altera estado de domínio sem passar por um caso de uso no Main.

## Fase 5 — Segurança e resiliência do piloto

### Entregas

- Política inicial allow/ask/deny para operações do runtime.
- Limites de duração, tentativas e volume de output.
- Redação de segredos antes de persistir logs e eventos.
- Auditoria de path traversal e canonicalização do workspace.
- Testes de crash, duplicação, timeout e recovery.
- Circuit breaker mínimo para repetição e ausência de progresso.

### Critérios de aceite

- Ações destrutivas permanecem bloqueadas por padrão.
- Uma execução interrompida aparece como recuperável ou terminal, nunca eternamente `running`.
- Payloads sensíveis não são enviados ao renderer nem gravados sem redaction.
- A timeline mantém uma cadeia causal reconstruível do pedido à decisão humana.

## Fora do próximo marco

- Múltiplos providers.
- `askBatch` e paralelismo entre vários escritores.
- Git worktrees automáticos.
- Hive completa, memória condensada e mailbox entre agentes.
- Slack, webhooks, colaboração remota e multiusuário.
- Monaco IDE e terminal PTY interativo completo.
- Empacotamento e distribuição assinada.

Esses itens entram depois que a vertical slice Dev → Reviewer → Humano estiver coberta por testes e for recuperável após reinício.

## Primeiro pacote de implementação

Ordem recomendada para começar:

1. Instalar dependências e obter baseline verde de typecheck/build.
2. Adicionar Vitest e testes para reducer, Event Bus e repositório.
3. Definir schemas e comandos IPC tipados.
4. Modelar `Execution`, `Evidence` e `Approval`.
5. Criar casos de uso no Main: `createTask`, `startExecution`, `completeExecution`, `submitReview` e `decideApproval`.
6. Migrar a store para projeções reconstruídas integralmente a partir dos eventos.
7. Conectar o runtime Codex ao lifecycle de `Execution`.
8. Implementar a execução separada do Reviewer.
9. Completar gate humano e rework.
10. Atualizar UI, documentação e cenário E2E.

## Definition of Done do marco

- Um workspace real é selecionado e persistido.
- Dev e Reviewer são execuções separadas e auditáveis.
- Resultado inclui evidências verificáveis.
- Reprovação gera rework; aprovação gera gate humano.
- Aprovação humana é obrigatória para concluir.
- Cancelamento, falha e reinício têm comportamento definido.
- Typecheck, testes, build e E2E do fluxo passam.
- Canvas, Activity, Operations e Floor mostram a mesma verdade operacional.

