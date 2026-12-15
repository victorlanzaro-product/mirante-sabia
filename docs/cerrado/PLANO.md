# Cerrado ao Entardecer · Plano de refatoração da experiência

Data: 14/12/2026. Situação: **plano para aprovação do Victor. Nada aqui foi implementado.**

Fontes deste plano:
- as três telas aprovadas, em `referencias/`;
- a conversa de design com o Codex (Astra) e a revisão de arquitetura feita por ele;
- três levantamentos só de leitura: design system, Escritório e mapa funcional;
- os PRDs e o Discovery no Notion.

Citações `arquivo:linha` referem-se à `main` em `1a6b75c`.

## 1. Objetivo

Transformar a ADE atual numa experiência única, escura e brasileira, com três modos sobre o mesmo estado:

| Modo | Referência | Em uma frase |
| --- | --- | --- |
| Trabalho | `referencias/trabalho-v2.png` | Agentes à esquerda, conversa do agente no centro, "Precisa de você", Quadro e Maestro à direita |
| Escritório | `referencias/escritorio-v2.png` | Cena pixel-art com os agentes como animais brasileiros, estado e motivo em texto em cada mesa |
| Dividido | `referencias/dividido-v2.png` | Trabalho à esquerda e Escritório ao vivo à direita, com fila e Quadro compactos |

As imagens são **referência visual com dados fictícios**. Não podem ser usadas como fundo nem como sprite.

**Princípio central (Astra):** Trabalho, Escritório e Dividido são três formas de ver e operar **a mesma sessão operacional**. Nenhum modo tem estado próprio.

## 2. Regras que nenhum PR pode quebrar

1. O Event Log é a fonte de verdade. O renderer só pede (sem `events.publish`), e o Main valida.
2. **Decisão humana só dentro da revisão ou do plano.** Fila, chat, F8 e cena só navegam.
3. Nada se move ou muda de estado na tela sem evento real. Respeitar `prefers-reduced-motion`.
4. Estado sempre com texto e ícone ou forma, nunca só cor.
5. A lista de agentes continua sendo o equivalente acessível da cena.
6. Demos (`?demo=6`, `?demo=12`) continuam fictícias e sem CLI.
7. Cada PR é pequeno e passa `npm test`, `npm run typecheck`, `git diff --check` e `ferramentas/checa_entrega.sh`. PRs visuais anexam captura comparada com a referência.

## 3. Achados que mudam a ordem do trabalho

- **A entrega é aprovada em quatro lugares, com motivo fixo:**
  - cartão "Precisa de você" (`App.tsx:578-581`);
  - tarefa em foco (`App.tsx:562`);
  - posto de comando (`MaestroCommandCenter.tsx:85-95`);
  - **texto no chat do Maestro** (`command-service.ts:587-592`, intenções `apply_plan` e `approve_delivery`).

  Isso fere a regra 2 e o PRD G4a. Também existe um risco de decidir a tarefa errada: `App.tsx:125,473-482` combina a aprovação selecionada com um fallback.
- **Causa do "branco e depois escuro":**
  - a janela nasce com fundo `#EEF1F6` (`src/main/index.ts:28`);
  - o `natural-theme.css` força painéis brancos com cerca de 290 `!important`, de cerca de 340 no total;
  - há cinco fontes de cor: `palette.ts`, `natural-theme.css`, `office.css`, `EixoScene.tsx` e `Office.tsx`.
- **Estados se perdem na apresentação, não no domínio:**
  - o domínio já tem `reviewing`, `in_review` e `awaiting_human`;
  - `ade-model.ts:18` converte `reviewing` em `working`, e `ade-model.ts:73` junta `in_review` com `awaiting_human`;
  - "sem sinal do provider" só aparece no `Office.tsx`, que não é renderizado.
- **`App.tsx` concentra tudo:** 652 linhas e 43 `useState`, com navegação, F8, comandos e montagem de JSX. Os três modos vão doer ali primeiro.
- **A cena atual:**
  - é SVG com um único sprite de lobo e paginação de 4 (`EixoScene.tsx:7`);
  - tem animações em loop sem evento (`ade.css:64-73`);
  - a ordem das mesas segue a fila de atenção, então os agentes trocam de lugar.
- **Testes frágeis:**
  - testes leem CSS e TSX como texto (`legacy-contrast`, `ade-shell`, `task-review`, `next-request`, `terminal-panel`);
  - `app-tabs` exige "exatamente duas abas";
  - há testes que cobrem só o `Office.tsx` morto.
- **Fontes:** o IBM Plex não está empacotado (não há `@font-face` nem arquivo de fonte). Precisa ir no app, sem CDN.

## 4. Decisões

### Já tomadas

- Tema escuro único, com a paleta Cerrado:

  | Papel | Cor |
  | --- | --- |
  | Fundo | `#10182B` |
  | Painel | `#19233A` |
  | Elevado | `#293750` |
  | Execução | `#86E5CC` |
  | Atenção | `#FFD181` |
  | Bloqueio | `#FF9DB4` |
  | Texto | `#F5F7FC` |

  O roxo de "em revisão" ainda precisa ser definido e testado.
- Tipografia e forma: IBM Plex Sans para a interface e IBM Plex Mono para código, terminal e métricas; fonte pixel só na cena. Texto de 13 a 15 px, mínimo de 12 px, cantos de 6 a 10 px.
- Na fila, "Aprovar plano" vira **"Ver plano"**. "Revisar entrega" **abre** o painel de revisão. Os rótulos de revisão são "Revisar entrega" e "Pedir ajustes".
- Quem espera revisão humana mostra **"Entrega pronta"**, separado de **"Em revisão"** (o reviewer trabalhando).
- Maestro é lobo-guará, em pé, com posto próprio fora da grade. Sem "Raposa".

### Abertas (do Victor)

| # | Decisão | Opções e custo | Quando decidir |
| --- | --- | --- | --- |
| a | Conversa com qualquer agente | Só o Maestro (P, já existe) ou qualquer agente (G: turno real, comando novo no Main, política de modo, concorrência com o gate; os adapters já aceitam `resumeSessionId`) | Depois do teste do G7a |
| b | Explorador | Arquivos alterados por tarefa (P–M, sai do diff salvo) ou árvore completa (M–G: IPC de leitura do sistema de arquivos e estado vivo fora do log) | Depois do G7a |
| c | Aba Código | Visualizador do diff salvo (P), leitor de arquivo (M) ou editor (G, conflita com "o renderer só pede") | Depois do G7a |
| d | Animal de cada agente | Hash determinístico ou evento persistido (`agent.appearance.set`) | Antes do E1 |
| e | Mais de 12 agentes | Variantes por acessório ou cor, ou numeração | Antes do E9 |
| f | Nome na etiqueta | Nome real do agente ou nome do animal | Antes do E4 |
| g | Arte final | Quem produz os sprites (artista, ferramenta, licença) | Antes do E8 |
| h | Lugar na fila do Notion | O redesign não está na fila aprovada (G7a → G3 → G4a → G4b → G7); a identidade do Escritório está "depois do G7" | **Antes do primeiro PR** |

## 5. PRs

São seis fases. A ordem dentro de cada fase importa; fases diferentes podem correr em paralelo quando indicado. Os critérios de aceite resumem o esperado, e cada PR detalha os seus.

### Fase 0 · Gate seguro (é o G4a da fila)

| PR | Conteúdo | Aceite |
| --- | --- | --- |
| **G0-1** Decisão só na revisão | Remover a decisão de `App.tsx:562`, `App.tsx:578-581` e `MaestroCommandCenter.tsx:85-95`. As intenções `apply_plan` e `approve_delivery` do chat passam a abrir o plano ou a revisão. A decisão fica no painel "Revisar entrega", com diff visível, motivo obrigatório para "Pedir ajustes" e `executionId` validado no Main. | Sem decisão válida, nenhum `review.approved`. Evento antigo, reenvio ou projeto diferente não aprova. Testes de `task-review` e `command-service`. |

### Fase 1 · Preparação sem mudança visual

| PR | Conteúdo | Aceite |
| --- | --- | --- |
| **P1** Caracterização | Testes de comportamento para seleção, aprovação, F8, terminal e troca de projeto, antes de mexer | Os testes passam no código atual |
| **P2** Projeção operacional única | Estados `running`, `reviewing`, `delivery_ready`, `plan_pending`, `blocked` (com motivo), `failed`, `no_signal` (com `now` injetado) e `idle`. `stateMeta` (rótulo, token, ícone) e `squadCounters`. O Quadro separa `in_review` de `awaiting_human`. | Cada rótulo provado por replay. Lista, fila, rodapé e cena consomem a mesma projeção. |
| **P3** Desmontar o `App.tsx` | Extrair `useWorkspaceNavigation`, `useRequestNavigation`, `useReviewSession` e `useOperatorCommands`, mais os componentes `AgentSession`, `RequestQueue`, `TaskBoard` e `MaestroPanel` | A aparência não muda, P1 continua verde, e os rascunhos mantêm a chave (`App.tsx:401-403`) |
| **P4** Três modos | `AppView` ganha `split` (`#/dividido`). `#/canvas` → Trabalho, `#/office` mantido. F8, Esc e `returnView` funcionam nos três modos. Um controlador de terminal compartilhado: a sessão não se perde ao trocar de modo. | Três abas no padrão WAI-ARIA, hashes antigos funcionam, terminal sem duplicar. `app-tabs`, `app-views` e `next-request` atualizados. |

### Fase 2 · Design system (D1 pode começar em paralelo à Fase 1)

| PR | Conteúdo | Aceite |
| --- | --- | --- |
| **D1** Tokens e fim do flash | `palette.ts` como fonte única (primitivos → semânticos → componente). `tokens.css` no `:root`, importado primeiro, com aliases `--ade-*` e `--natural-*`. Janela `#10182B`. IBM Plex empacotada (`@fontsource` ou woff2 local). `@layer` com as folhas antigas em `legacy`. | Abrir o app não pisca branco. Teste garante `palette.ts` = `tokens.css`. |
| **D2** Tudo escuro | Aliases `--natural-*` apontando para o tema escuro. Contraste por `usedPairs`. Reescrever os testes que leem CSS como texto. | Nenhuma superfície clara (cabeçalho, Configurações, Atividade, Welcome, painéis, inputs). Contraste AA nos pares usados. |
| **D3** Primitivos | `StateBadge` (ícone e texto, 5 estados ou mais), `Panel`, `Button` (primary, secondary, text), `Field`, `Notice`, `EmptyState` e `Tabs` | Rodapé, etiqueta e badge com a mesma cor e o mesmo ícone por estado |
| **D4** Migração por área | Shell e abas → Welcome → Configurações → Atividade e Operações → painéis da ADE → TaskReview. Uma área por PR, sem `!important` novo e removendo as regras antigas da área. | Por área: captura comparada e testes verdes |
| **D5** Limpeza | Remover `styles.css`, `controls.css`, `office.css` e os aliases | Zero `!important` fora de `legacy` e zero folha legada |

### Fase 3 · Telas (depende de P2, P4 e D3)

| PR | Conteúdo | Aceite |
| --- | --- | --- |
| **T1** Barra e rodapé | Projeto no topo, sino "N pedidos", engrenagem (Configurações) e ⋮ (Atividade, `#/activity` mantido). Rodapé com contadores, Uso e "Dados fictícios" na demo. | Contadores iguais à projeção P2 |
| **T2** Fila "Precisa de você" | Lista com agente, motivo e ação. Ações só navegam: "Ver plano" e "Revisar entrega" abrem o painel. Funciona com F8. | O trecho do G5 continua sem `decide` nem `execute`. Um pedido por item, não um por agente. |
| **T3** Quadro | Compacto (contadores) e expandido (cartões, absorvendo as trilhas de Operações) | Paridade com o quadro atual |
| **T4** Evidência rica (Main) | Gravar `files` na evidência de diff. Comando do Bash no Claude, com redação e limite. O alvo do Codex passa a ser o comando completo. | Testes de runtime e orquestração. Nenhum segredo no log. |
| **T5** Centro com abas | Conversa como timeline por execução: mensagens, bloco "Trabalhou por N s", arquivos +/−, comandos ✓. Terminal como aba. Código oculto até a decisão (c). Mensagem a outro agente continua rotulada como interrupção até a decisão (a). | Timeline testada por replay; a demo tem fixture de diff e comando |
| **T6** Maestro à direita | Sessão do Maestro fixa, sem atalhos que decidem | Sem `apply_plan` nem `approve_delivery` no chat |

### Fase 4 · Escritório (E0–E2 podem correr em paralelo à Fase 3)

| PR | Conteúdo | Aceite |
| --- | --- | --- |
| **E0** Spec | Atualizar `PIXEL_OFFICE_SPEC.md`: zoom e pan, estados, animais, Maestro e escala | Spec revisada pelo Victor |
| **E1** Elenco estável | `office-roster.ts`: lugar pela ordem de criação do agente (só acrescenta) e estado da cena vindo de P2 | Mudar a atenção não move ninguém |
| **E2** Planta procedural | `layoutOffice` puro com ilhas 2×2. Faixas: 1–4, 5–8, 9–12, 13–24 (segunda ala), 25–50 (alas e minimapa). Maestro fora da grade. | Sem sobreposição. Limites 4, 8, 12, 24 e 50 testados. |
| **E3** Sprites provisórios | `sprites.json` (célula 32×32, Maestro 32×48, poses trabalhando, esperando, revisando, bloqueado e ocioso, `avatarCrop`). Tileset 16×16 e validador de PNG em node. | Os 12 animais com todas as poses. O avatar da lista sai do mesmo sprite. |
| **E4** Nova cena | SVG ou DOM com sprites `pixelated` em escala inteira, etiquetas em HTML (nome, ícone, estado e motivo) e botões com `aria-label`. Sem paginação. | 12 mesas sem página, e `renderer-commands-only` verde |
| **E5** Câmera | Reducer de zoom inteiro (1–6), pan, centralizar, foco no selecionado e tela cheia | Nenhuma escala fracionária |
| **E6** Dividido | Cena à direita com as mesmas coordenadas do Escritório e nomes com tamanho mínimo | A seleção é a mesma nos três modos |
| **E7** Movimento por evento | `execution.activity` dispara cerca de 600 ms de quadros. Remover os loops atuais. | Sem evento, nada se move. Com reduced-motion, nada se move. |
| **E8** Arte final | 12 animais, Maestro e cenário (Brasília, ipê, cobogó) | Validador do manifesto verde. Depende da decisão (g). |
| **E9** Panorâmica | Grupos e minimapa para 25 a 50 agentes | Testes com 25 e 60 agentes. Depende da decisão (e). |
| **E10** Remover legado | `Office.tsx`, `office-layout`, `office-hud`, `office-interactions`, PixiJS, `@pixi/react` e os testes deles | Nenhuma importação restante e `build` OK |

### Fase 5 · Dependente das decisões abertas

| PR | Conteúdo | Depende de |
| --- | --- | --- |
| **X1** Explorador | Arquivos alterados por tarefa, ou árvore | (b) |
| **X2** Aba Código | Visualizador do diff ou leitor | (c) |
| **X3** Conversa com qualquer agente | Turno real por agente, com `resumeSessionId` | (a) |

## 6. Ordem sugerida e paralelismo

```text
G0-1 ──► P1 ──► P2 ──► P3 ──► P4 ──► T1 ─ T2 ─ T3 ─ T5 ─ T6
              │              D1 ─ D2 ─ D3 ─ D4… ─ D5
              │                    T4 (Main, a qualquer momento depois de P2)
              └──► E0 ─ E1 ─ E2 ─ E3 ─ E4 ─ E5 ─ E6 ─ E7 ─ (E8, E9 conforme decisões) ─ E10
```

- O caminho crítico é G0-1 → P1 → P2 → P4.
- D1 e E0 não dependem de nada e podem abrir logo.
- Cada PR deve caber numa revisão de até cerca de 400 linhas de código de produção. PRs de arte (E8) ou de remoção (D5, E10) podem ser maiores.

## 7. Riscos

1. **Decidir a tarefa errada** durante a troca de layout. Mitigação: G0-1 primeiro e ações sempre com ID explícito.
2. **Perder ou duplicar o terminal** ao trocar de modo (`TerminalPanel.tsx:96-109`). Mitigação: controlador compartilhado em P4.
3. **Estados contraditórios** entre lista, cena, fila e rodapé. Mitigação: P2 antes de qualquer tela.
4. **F8 e foco quebrados**: `next-request.ts:80` conhece só dois modos. Mitigação: P1 e P4.
5. **Falsa segurança dos testes**, que leem texto e cobrem código morto. Mitigação: reescrever junto em D2 e E10.
6. **Escopo fora da fila do Notion** (decisão h). O G7a pode mostrar outras prioridades.
7. **Arte:** consistência e licença dos sprites. As imagens geradas são só referência.

## 8. Fora deste plano

Push, integração automática, empacotamento do instalador, notificações fora do app, adapter Antigravity, horário do dia na cena (o padrão fica entardecer fixo) e personalização de avatar pelo usuário.
