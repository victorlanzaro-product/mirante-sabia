# Relatorio — Pixel Office visual spec

## Diagnostico

O renderer anterior mostrava uma sala pequena com personagens hardcoded e nao
conseguia materializar a operacao. A frente paralela adicionou contratos de
dominio, runtime e Operations; esta frente assumiu a home visual, reconciliou o
App sem apagar esses campos e separou o Canvas como pagina de conexoes.

## Arquivos alterados nesta frente

- `PIXEL_OFFICE_SPEC.md`
- `coordination/AGENT_BOARD.md`
- `src/renderer/src/App.tsx`
- `src/renderer/src/Office.tsx`
- `src/renderer/src/Inspector.tsx`
- `src/renderer/src/styles.css`
- `src/renderer/src/controls.css`
- `src/renderer/src/office.css`
- `src/renderer/src/main.tsx`
- `src/renderer/src/office-scene-model.ts`
- `src/renderer/src/office-layout.ts`
- `src/renderer/src/office-interactions.ts`
- `src/renderer/src/demo-office.ts`
- `src/renderer/src/OfficeActionPanel.tsx`
- `tests/renderer/office-scene-model.test.ts`
- `tests/renderer/office-layout.test.ts`
- `tests/renderer/office-interactions.test.ts`
- `tests/renderer/demo-office.test.ts`
- `coordination/reports/root-pixel-office-spec.md`
- `outputs/office-6-wide.png`, `outputs/office-12-wide.png`,
  `outputs/office-blocked.png`, `outputs/office-delegation.png`

## Contrato implementado

`projectOfficeScene()` e uma projecao pura e deterministica: filtra humanos,
ordena IDs, escolhe uma execucao principal por agente, associa a hot desk da
tarefa, cria salas apenas para review/consultation ativos e conta consultas
secundarias sem clonar o personagem. A roupa deriva de hash estavel do ID. O
Maestro sempre vai para `orchestrator-office`; idle vai para `rest-area`;
blocked/failed/awaiting-human permanecem na mesa associada a tarefa.

`Office` renderiza planta top-down inteira em PixiJS (sala fixa do Maestro,
corredor, arquivo, hot desks, tres salas de colaboracao e descanso), com camada
DOM sobreposta para foco, nomes, estados e rotulos de tarefas. O palco tem
limite de altura e `object-fit: contain` para manter a planta completa em
viewports largos. A chegada de uma delegacao usa caminho declarado passando
diante da mesa do Maestro; reduced motion desliga interpolacao, pulse e ambient
motion sem remover significado.

`OfficeActionPanel` expoe Inspecionar, Enviar instrucao, Atribuir tarefa,
Consultar agente e Cancelar execucao, com disabled/reason conforme role, estado
e policy. A camada DOM tambem oferece foco para agentes, tarefas e salas; as
setas percorrem o roster e Escape limpa a selecao. Canvas, Activity e Settings
sao rotas de hash separadas; Operations, recovery, resource limits e exportacao
da frente paralela foram preservados.

## Verificacoes executadas

- `npm test`: 21 arquivos passando, 105 testes passando, 3 testes live
  intencionalmente ignorados.
- `npm run typecheck`: concluido sem erros.
- `npm run build`: concluido; unico aviso e a diretiva `use client` do bundle
  React Flow, sem falha de build.
- `tests/renderer/office-scene-model.test.ts`: estados, hot desks, salas,
  determinismo de roupa, policy, comandos, concluido/offline e ausencia de
  clones.
- `tests/renderer/office-layout.test.ts`: 12 slots dentro da planta, caminho
  via visitante do Maestro e orquestrador fixo.
- `tests/renderer/office-interactions.test.ts`: foco circular por setas e
  atalhos dos comandos contextuais.
- `tests/renderer/demo-office.test.ts`: fixtures in-memory de 6 e 12 agentes,
  Maestro presente, blocked/reviewing/starting e consulta secundaria.
- QA browser em `?demo=6` e `?demo=12`: arvore acessivel confirmou 6/12 agentes,
  estados (incluindo iniciado, concluido e indisponivel), tarefas e salas;
  selecao real do Specialist 3 confirmou bloqueio, tarefa `Pipeline de dados`
  e comandos contextuais.

## Evidencias visuais

- [Office com 6 agentes](../../outputs/office-6-wide.png)
- [Office com 12 agentes](../../outputs/office-12-wide.png)
- [Agente bloqueado associado a tarefa](../../outputs/office-blocked.png)
- [Traco de delegacao via sala do Maestro](../../outputs/office-delegation.png)

As capturas foram feitas no preview web local. A captura de delegacao mostra o
traco amber entre a sala do Maestro e a hot desk; a captura de bloqueio mostra o
monitor vermelho, a faixa interrompida e o painel com estado/tarefa.

## Riscos residuais

- A fixture visual e in-memory e deliberadamente nao persiste eventos; ela e
  ativada apenas por `?demo=6`/`?demo=12` para QA.
- A roupa ainda e derivada, nao armazenada no dominio. Se a identidade visual
  precisar sobreviver a troca de ID, deve ser promovida a um campo persistido.
- A compatibilidade de fontes externas depende de rede; a hierarquia e a
  paleta permanecem legiveis com fallback monospace.

## Pendencias fora deste corte

- Gravar um video automatizado longo da coreografia (a captura de frame e o
  teste de rota ja estao cobertos).
- Promover appearance para entidade persistida, caso o produto exija edicao de
  uniforme pelo operador.
- Adicionar um modo de zoom/pan somente na pagina Canvas, mantendo o Office
  como viewport inteiro.
