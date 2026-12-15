# Mirante Sabiá — Pixel Office Visual Spec

- Status: v2 em revisão (Escritório "Cerrado ao Entardecer"); a v1 segue como histórico
- Versao: 2.0
- Data: 14 de dezembro de 2026
- Versao anterior: 1.0, 27 de agosto de 2026 (preservada abaixo, com marcas de substituição)

## 0. Mudanças da v2

Esta versão acompanha o goal "ADE funcional com o design Cerrado" (PR 7a, E0 do plano).
Referências aprovadas: `escritorio-v2.png` e `dividido-v2.png`, em
`docs/cerrado/referencias/` do plano. As imagens são só referência visual: não
entram como fundo nem como sprite.

Como ler: o texto das seções 1 a 18 é a v1. Onde a v2 muda algo, a seção traz a
marca **[SUBSTITUÍDO NA v2]** ou **[ATUALIZADO NA v2]** com a seção nova que vale.
Nada foi apagado. Em caso de conflito, vale a seção 19 em diante.

### Mantido da v1

- Tese: entender em até cinco segundos quem trabalha, em quê e quem está bloqueado (§1).
- O renderer só projeta o estado e pede comandos validados ao Main; posição e
  animação nunca são fonte de verdade (§1, §7, §12).
- Estado nunca só por cor: sempre texto e ícone ou forma (§5, §13).
- Tiles de 16 × 16, escala inteira, `image-rendering: pixelated` (§9).
- Modelo de cena determinístico: mesmo snapshot, mesma cena (§12).
- Acessibilidade por teclado e equivalente semântico no DOM (§13).
- Demos fictícias; Maestro como ponto de entrada e posto de comando (§8).
- Fora do corte: editor de planta, customizador manual, vários andares, arrastar
  personagem para comandar, clones do mesmo agente, personagens de propriedade
  audiovisual (§15).

### Substituído pela v2

| v1 | v2 |
| --- | --- |
| Hot desks que pertencem a tarefas; agentes circulam (§2, §4.2) | Uma mesa por agente, pela ordem de criação (§20) |
| Sala do orquestrador com vidro, fila de atendimento (§4.1) | Posto próprio do Maestro, fora da grade (§19.2, §20.4) |
| Salas de colaboração, área de descanso, caminhada e pathfinding (§4.3, §4.4, §6, §11) | Sem deslocamento de personagens; movimento só por evento (§24) |
| Planta com tamanho único e "reorganiza hot desks" (§10) | Planta procedural por faixas, sem paginação (§20) |
| Pixi, aparência por roupa e sprite 24 × 32 (§8, §13) | SVG/DOM com sprites PNG de animais, célula 32 × 32 (§21, §22) |
| Luz de dia, paleta Paper/Sage/Walnut (§9) | Entardecer fixo com a paleta fechada do Cerrado (§19.1, §21.4) |
| Exclusão de zoom e pan (§10, §15) | Câmera com zoom inteiro 1 a 6, pan, centralizar, foco e tela cheia (§23) |
| Loops de animação do SVG atual (`ade.css`) | Quadros só por evento real (§24) |
| Rótulo da mesa com título da tarefa (§4.2) | Etiqueta com nome, ícone e estado em texto (§22) |

### Acrescentado pela v2

- Tema e elenco de 12 animais, com o Maestro lobo-guará (§19).
- Planta procedural por faixas e regra de ocupação (§20).
- Contrato dos sprites e do manifesto `sprites.json` (§21).
- Etiqueta por mesa e tecnologia de renderização (§22).
- Câmera (§23), movimento (§24) e modo Dividido (§25).
- Decisões abertas (§26) e critérios de aceite por PR, E1 a E10 (§27).

## 1. Tese do produto

O Pixel Office e a visualizacao operacional oficial do Mirante Sabiá. Sua unica
funcao principal e permitir que o operador entenda, em ate cinco segundos:

1. quem esta trabalhando;
2. em qual tarefa cada agente esta trabalhando;
3. quem esta bloqueado.

O operador e o chefe do orquestrador. O orquestrador comanda o squad e permanece
fisicamente em sua sala. Os demais agentes circulam pelo escritorio e ocupam
estacoes associadas a tarefas, nunca mesas pessoais.

O Floor projeta o estado persistido do dominio e envia comandos validados ao
Main. Posicao, animacao ou interacao visual nunca se tornam uma segunda fonte de
verdade.

## 2. Decisoes fechadas

> **[ATUALIZADO NA v2]** Substituídos: hot desks por tarefa, circulação e sala do orquestrador (ver §0 e §20). Valem os demais itens.

- O Office e a home do produto e ocupa o primeiro viewport.
- O Canvas passa a ser uma pagina separada para configurar agentes, conexoes e
  rotas.
- A camera e top-down em 3/4 e mostra o escritorio inteiro por padrao.
- A primeira escala suportada e de 6 a 12 agentes, alem do orquestrador.
- O orquestrador nunca sai de sua sala.
- Agentes podem parar diante da mesa do orquestrador para receber delegacao.
- Mesas sao `hot desks`: pertencem a tarefas e execucoes, nao aos agentes.
- Um agente possui no maximo uma execucao principal representada fisicamente.
- Consultas paralelas secundarias usam indicadores; nao clonam o personagem.
- Agentes ociosos dormem na area de descanso.
- Agentes bloqueados permanecem na hot desk da tarefa, com monitor de alerta e
  rota interrompida.
- Roupa e aparencia sao geradas inicialmente e persistem por agente.
- O tom e operacional, sem humor ou imitacao de personagens conhecidos.
- O primeiro corte prioriza fidelidade dos estados operacionais.

## 3. Arquitetura de informacao

> **[ATUALIZADO NA v2]** O desenho abaixo é da v1. A planta v2 está em §20.

Navegacao primaria:

- **Office**: operacao ao vivo e comandos contextuais.
- **Canvas**: criacao e conexao do squad.
- **Activity**: eventos, execucoes e evidencias em timeline.
- **Settings**: projeto, politicas e preferencias visuais.

O Office nao deve dividir o primeiro viewport com o Canvas ou uma timeline
permanente. Detalhes aparecem em um inspetor sobreposto ou painel lateral aberto
sob demanda.

```text
+-----------------------------------------------------------------------+
| Projeto / missao      Trabalhando 4   Bloqueado 1      Canvas  Activity|
+-----------------------------------------------------------------------+
| +---------------------+   +-----------------------------------------+ |
| | SALA DO ORQUESTRADOR|   | SALAS DE COLABORACAO A / B / C         | |
| | Maestro + mesa      |   | consulta, revisao ou colaboracao ativa | |
| +----------porta------+   +-----------------------------------------+ |
|                                                                       |
| HOT DESK 1          HOT DESK 2          HOT DESK 3                    |
| tarefa + agente     tarefa + agente     tarefa + agente               |
|                                                                       |
| HOT DESK 4          AREA DE CIRCULACAO  HOT DESK 5                    |
|                                                                       |
| +----------------------------+  +-----------------------------------+ |
| | DESCANSO: agentes ociosos  |  | fila diante do orquestrador      | |
| +----------------------------+  +-----------------------------------+ |
+-----------------------------------------------------------------------+
```

## 4. Modelo espacial

> **[SUBSTITUÍDO NA v2]** Sem hot desks de tarefa, salas de colaboração, descanso ou fila. Vale §20.

### 4.1 Sala do orquestrador

- Posicao fixa e dominante, visivel de qualquer ponto da planta.
- Paredes de vidro mantem o personagem e seu estado visiveis.
- O orquestrador permanece atras da mesa em todos os estados.
- Delegacoes fazem o agente destinatario caminhar ate um ponto de atendimento
  diante da mesa.
- A fila de atendimento comporta ate tres agentes; os demais aguardam em seus
  estados atuais ate o ponto ficar livre.
- Clicar no orquestrador abre a visao consolidada da missao, squad, bloqueios e
  gates.

### 4.2 Hot desks

- Uma hot desk nasce visualmente quando uma tarefa possui execucao principal
  `queued`, `starting`, `running`, `blocked` ou `in_review`.
- A estacao exibe titulo curto da tarefa e status com texto e icone.
- O nome completo aparece no foco, hover ou inspetor.
- O agente caminha ate a estacao quando a execucao inicia.
- A mesa continua vinculada a tarefa durante bloqueio e revisao.
- A estacao e liberada depois do estado terminal e de uma curta animacao de
  conclusao.
- Se houver mais tarefas ativas do que mesas visiveis, uma baia compacta e
  criada em uma linha modular sem remover areas essenciais.

### 4.3 Salas de colaboracao

Conexoes do Canvas representam rotas permitidas, nao presenca fisica. Um agente
vai para uma sala apenas quando existe um evento ativo de:

- consulta formal;
- revisao ou handoff;
- colaboracao explicitamente comandada.

Mensagem simples nao move personagens. Ao terminar a colaboracao, cada agente
retorna a sua hot desk, ao ponto de atendimento ou a area de descanso conforme
o estado projetado.

### 4.4 Area de descanso

- Agentes sem execucao principal ficam disponiveis por um breve periodo e depois
  dormem.
- Dormir significa somente `idle`; nao representa falha, offline ou bloqueio.
- O agente acorda assim que recebe delegacao, mensagem que exige acao ou tarefa.

## 5. Linguagem operacional

| Estado projetado | Local | Representacao | Informacao textual |
| --- | --- | --- | --- |
| `available` | circulacao/descanso | andando em baixa frequencia | Disponivel |
| `idle` | descanso | dormindo, animacao minima | Ocioso |
| `delegating` | diante do Maestro | parado, voltado para a mesa | Recebendo tarefa |
| `starting` | rota para hot desk | caminhando com destino destacado | Iniciando · tarefa |
| `working` | hot desk | sentado, monitor ativo | Trabalhando · tarefa |
| `consulting` | sala colaborativa | sentado ou em pe junto ao quadro | Consultando · tarefa |
| `reviewing` | sala colaborativa/hot desk | lendo artefato | Revisando · tarefa |
| `blocked` | hot desk | imovel; monitor ambar/vermelho | Bloqueado · tarefa |
| `awaiting_human` | hot desk | monitor ambar; documento pronto | Aguarda decisao |
| `completed` | saida da hot desk | levanta e libera a estacao | Concluido |
| `failed` | hot desk | monitor vermelho com alerta | Falhou · tarefa |
| `offline` | descanso, sem animacao | personagem dessaturado | Indisponivel |

Cor nunca e o unico canal. Todo estado relevante combina postura ou animacao,
icone e rotulo textual.

## 6. Coreografia dos fluxos

> **[SUBSTITUÍDO NA v2]** Ninguém caminha. A delegação, a consulta e o bloqueio aparecem na etiqueta e na pose, por evento (§22, §24).

### 6.1 Delegacao

1. O Main persiste a atribuicao.
2. Um pulso visual discreto aparece na sala do orquestrador.
3. O agente caminha ate o ponto diante da mesa.
4. A tarefa aparece numa hot desk livre.
5. O agente caminha ate a hot desk.
6. Apenas ao receber o estado real de execucao ele assume a pose de trabalho.

Movimento nunca antecipa sucesso operacional. Se o comando falhar, o personagem
permanece ou retorna ao estado confirmado e o erro aparece no inspetor.

### 6.2 Consulta e revisao

1. O evento cria uma sessao visual em uma sala livre.
2. Participantes caminham para pontos reservados.
3. A sala exibe tarefa, tipo da sessao e participantes.
4. Ao concluir, os agentes retornam aos destinos derivados do estado mais novo.

### 6.3 Bloqueio

1. O agente permanece associado a tarefa e sentado na hot desk.
2. O monitor alterna entre ambar e vermelho conforme `awaiting_human` ou falha.
3. Um segmento interrompido no caminho ate a proxima etapa comunica bloqueio.
4. Clicar no agente ou mesa abre causa, ultima evidencia e acao disponivel.

## 7. Interacoes e comandos

Clicar ou focar um agente abre um menu curto e o inspetor contextual. Acoes:

- **Inspecionar** — abre estado, tarefa, contexto, execucao e evidencia.
- **Enviar instrucao** — envia mensagem para a inbox validada do agente.
- **Atribuir tarefa** — escolhe uma tarefa elegivel e solicita delegacao.
- **Consultar agente** — inicia consulta se politica, estado e conexao permitirem.
- **Cancelar execucao** — aparece somente durante execucao cancelavel e respeita
  gate/policy.

Regras:

- A cena solicita comandos via IPC; nunca altera entidades diretamente.
- Acoes indisponiveis permanecem visiveis quando isso ajudar o entendimento, com
  uma razao objetiva para o bloqueio.
- Escape fecha menu/inspetor; Enter ativa o agente focado; setas ou Tab percorrem
  agentes, tarefas e salas.
- Clicar numa hot desk seleciona primeiro a tarefa; clicar no personagem seleciona
  primeiro o agente.

## 8. Personagens e roupas

> **[SUBSTITUÍDO NA v2]** Os personagens passam a ser os 12 animais (§19.2 e §21). O posto de comando do Maestro (fim desta seção) continua válido.

- Cada `agentId` gera uma aparencia deterministica na primeira criacao.
- A aparencia inclui tom de pele, cabelo, camisa, calca e um acessorio pequeno.
- O conjunto e persistido para evitar mudanca visual entre reinicios.
- O sprite base mantém uma grade compacta (aprox. 24×32 px), com cabelo, olhos,
  gola, mangas, mãos, calçados e crachá de função.
- Postura comunica operação: pernas recolhidas na hot desk, passada aberta em
  circulação, braços cruzados quando bloqueado/aguardando e perfil horizontal na
  área de descanso.
- O crachá usa a cor da função (Maestro, Developer, Reviewer) para preservar
  reconhecimento mesmo quando o nome estiver oculto.
- Roupa diferencia individuos; papel e comunicado por badge/icone, nao por uma
  cor obrigatoria de uniforme.
- Silhuetas precisam ser distinguiveis em escala 1x e para formas comuns de
  daltonismo.
- Customizacao manual fica fora do primeiro corte, mas o formato dos dados deve
  permitir sua inclusao futura.

### Posto de comando do Maestro

- O Maestro e o ponto de entrada da operacao: o posto de comando fica visivel
  mesmo quando outro agente esta selecionado.
- A ordem da interface e fixa: resumo do squad, proxima decisao, planejar
  missao e nova tarefa; detalhes individuais ficam abaixo como contexto.
- Plano proposto e gate humano sobem para o posto de comando com acoes diretas
  de aplicar/rejeitar ou aprovar/solicitar ajustes.
- A sala do Maestro continua fixa no mapa; a interacao de comando acontece no
  painel lateral e materializa a delegacao no canvas por eventos reais.

## 9. Direcao visual

> **[ATUALIZADO NA v2]** Paleta, luz e sprite 24 × 32 substituídos por §19.1 e §21. Tipografia e grade de 16 × 16 continuam.

### Paleta base

A linguagem visual global e clara e natural. Roxo nao faz parte do produto:
nao aparece em fundos, paineis, bordas, sombras, selecao, canvas ou estados.

- **Paper** `#F4F0E7` — fundo geral e superficies de papel.
- **Graphite** `#2F3631` — texto, contornos e contraste.
- **Sage** `#9EAA98` — carpete, disponibilidade e descanso.
- **Walnut** `#8B664A` — madeira, mesas e mobiliario.
- **Operational Blue** `#5F8792` — execucao ativa e colaboracao.
- **Gate Amber** `#D0A052` — espera e decisao humana.
- **Brick Red** `#B85A4D` — falha ou bloqueio critico.

O ambiente usa luz de dia, materiais foscos e detalhes cotidianos de escritorio:
carpete, divisorias, vidro, arquivos, impressora, plantas e papeis. Gradientes,
neon e sombras roxas ficam fora da direcao.

O Canvas, Activity e Settings usam os mesmos tokens: fundo de papel, cartoes
claros, linhas em grafite, selecao em ambar e estados em azul/salvia/ambar/tijolo.

### Tipografia

- Interface: sans-serif legivel (`IBM Plex Sans` ou equivalente de sistema).
- Dados e estados: `DM Mono` para tarefas, comandos e metadados.
- Fonte pixelada fica restrita a sprites ou pequenos detalhes de marca; nao
  domina a interface.

### Grade e sprites

- Cena logica de referencia: `960 × 540`.
- Grade espacial: tiles de `16 × 16` pixels logicos.
- Personagem base: ate `24 × 32` pixels logicos.
- Escala da cena sempre inteira quando possivel e `image-rendering: pixelated`.
- Animacoes de sprite usam baixa cadencia visual mesmo com renderizacao fluida.

### Assinatura visual

A assinatura e a **coreografia de delegacao**: o orquestrador em sua sala emite
um pulso de comando, o agente comparece diante da mesa, uma estacao de tarefa
acende e o agente atravessa o escritorio ate ela. A sequencia e sobria, curta e
inteiramente sustentada por eventos reais.

### Posto de comando e jornada do chefe

- A primeira entrada e uma tela curta de boas-vindas, com linguagem direta e
  narrativa de jogo: a pessoa e o chefe e o Maestro coordena o squad.
- Antes da primeira missão, o chefe escolhe entre **Executar sozinho** e
  **Sempre pedir minha aprovação**. A escolha e persistida, pode ser alterada em
  Configuracoes ou pelo chat e governa as acoes de planejamento, delegacao,
  execucao e integracao.
- O Posto de comando permanece visivel no escritorio. Ele resume fluxo,
  bloqueios e tarefas e sempre oferece a proxima decisao do chefe.
- A linha direta do Maestro permanece disponivel no escritorio e no Canvas. Ela
  aceita intencoes em linguagem natural, exibe o historico chefe–Maestro e
  oferece atalhos para planejar, consultar status e pausar o fluxo.
- O Maestro propos uma missao antes de delegar: o chefe pode editar objetivo,
  resumo, tarefas, responsaveis, revisores, pre-requisitos e ordem do DAG.
  O Main revalida o plano e calcula impactos em dependencias, rotas e escopo;
  esses impactos ficam visiveis antes da aplicacao e no Event Log.
- Depois que uma tarefa comecou, a alteracao acontece por um **grito** dirigido
  ao agente afetado. O comando e um evento auditavel, gera uma mensagem do
  Maestro e um balao/pulso sai da sala dele ate o agente. A UI mostra o impacto
  da intervencao e preserva o historico da tarefa. Se houver uma execucao ativa,
  ela e interrompida com seguranca pelo adapter; a proxima tentativa recebe a
  nova direcao pela inbox persistida.

## 10. Camera e responsividade

> **[ATUALIZADO NA v2]** Zoom e pan deixam de ser exclusão: ver §23. A largura mínima de `920 × 640` continua.

- O estado padrao mostra todo o escritorio, sem pan obrigatorio.
- O layout reorganiza hot desks para manter todos os agentes relevantes visiveis.
- Zoom e pan ficam fora do primeiro corte; `Centralizar escritorio` fica reservado
  para quando forem introduzidos.
- Ao abrir o inspetor, a cena reduz sua area util sem cortar o orquestrador, os
  agentes ativos ou as hot desks bloqueadas.
- A aplicacao desktop deve funcionar a partir de `920 × 640`; em dimensoes
  menores, o inspetor vira drawer sobreposto.

## 11. Movimento, pathfinding e ocupacao

> **[SUBSTITUÍDO NA v2]** Sem pathfinding. Vale §24.

- A planta usa uma grade caminhavel com obstaculos declarados.
- Pontos interativos possuem slots de ocupacao explicitos.
- Rotas sao calculadas apenas entre estados confirmados.
- Se um destino estiver cheio, o agente aguarda em slot seguro; nunca atravessa
  paredes, mesas ou outro personagem parado.
- Em `prefers-reduced-motion`, deslocamentos sao substituidos por transicao curta
  entre origem e destino, mantendo rotulos de estado.
- Movimento ambiente e raro e nunca usa salas de colaboracao ou hot desks ativas.

## 12. Estado, eventos e determinismo

O adaptador visual recebe a store projetada e produz um `OfficeSceneModel`
deterministico com, no minimo:

- `agents`: identidade, aparencia, status, taskId e destination;
- `stations`: taskId, executionId, status, label e occupancy;
- `rooms`: tipo, capacidade, sessao e participantes;
- `alerts`: taskId, severidade, motivo e acao disponivel;
- `commands`: acoes permitidas e razoes de indisponibilidade.

O mesmo snapshot de dominio deve sempre produzir o mesmo modelo de cena. Estados
intermediarios exclusivamente visuais podem controlar interpolacao e frames, mas
nao podem alterar o significado operacional.

## 13. Acessibilidade e confianca

> **[ATUALIZADO NA v2]** Onde se lê "elementos PixiJS", leia "mesas da cena"; elas são botões do DOM (§22).

- Estado nao depende apenas de cor, movimento ou som.
- Todos os agentes, tarefas, salas e comandos sao alcancaveis pelo teclado.
- Elementos PixiJS interativos possuem equivalente semantico no DOM.
- O inspetor anuncia mudancas criticas em regiao `aria-live` sem narrar movimento
  ambiente.
- Rotulos mostram nomes reais de estado e tarefa; nenhuma fala humoristica e
  inserida.
- Erros explicam o que falhou e qual acao segura esta disponivel.

## 14. Performance

> **[ATUALIZADO NA v2]** Sem ticker nem 60 fps contínuos: a cena fica parada sem evento (§24). O aceite de 12 agentes continua.

- Meta de renderizacao: 60 fps em hardware desktop comum; sprites podem animar a
  6–10 quadros visuais por segundo.
- Um unico ticker coordena movimento e animacao.
- Spritesheets e texturas sao carregados uma vez e reutilizados.
- Atualizacoes da store recalculam o modelo somente quando entidades relevantes
  mudarem.
- O aceite inclui 12 agentes, 5 hot desks e 3 salas sem queda perceptivel de
  resposta dos comandos.

## 15. Fora do primeiro corte

> **[ATUALIZADO NA v2]** Pan, zoom e minimapa entram (§23, §20). O resto da lista continua.

- Editor de planta.
- Customizador manual de personagem.
- Multiplos andares.
- Pan, zoom livre ou minimapa.
- Objetos puramente comicos e falas de sitcom.
- Arrastar personagens para comandar o dominio.
- Representar uma mesma pessoa com clones simultaneos.
- Replica de layout, marca ou personagens de propriedade audiovisual existente.

## 16. Fases de implementacao

> **[SUBSTITUÍDO NA v2]** O trabalho segue os PRs E1 a E10 (§27).

### Fase A — Contrato visual

- Criar e testar `OfficeSceneModel` derivado da store.
- Mapear estados, tarefas, execucoes, salas e comandos permitidos.
- Garantir determinismo e compatibilidade com replay.

### Fase B — Planta e personagens

- Substituir a cena atual pela planta top-down inteira.
- Renderizar orquestrador fixo, hot desks, descanso e salas.
- Gerar roupas deterministicas e sprites de estado.

### Fase C — Coreografia operacional

- Implementar delegacao, deslocamento, trabalho, sono, colaboracao e bloqueio.
- Implementar ocupacao e rotas seguras.
- Respeitar reduced motion.

### Fase D — Comandos e inspetor

- Tornar agentes e tarefas selecionaveis por mouse e teclado.
- Integrar as cinco acoes contextuais com os comandos existentes.
- Exibir indisponibilidade, erro e recovery sem alterar o dominio no renderer.

### Fase E — Nova navegacao

- Tornar Office a rota inicial.
- Mover Canvas, Activity e Settings para paginas proprias.
- Preservar deep links, selecao e estado ao trocar de visualizacao.

## 17. Criterios de aceite

> **[ATUALIZADO NA v2]** Os itens 4, 5, 6, 7, 9 e 12 dependem de salas, hot desks e Pixi e estão substituídos pelos critérios de §27. Os demais continuam.

1. Ao abrir o produto, o primeiro viewport mostra o escritorio inteiro e o
   orquestrador dentro de sua sala.
2. Uma pessoa identifica agentes trabalhando, respectivas tarefas e bloqueios em
   ate cinco segundos, sem abrir o inspetor.
3. Entre 6 e 12 agentes permanecem distinguiveis por roupa e rotulo.
4. Agente em execucao principal ocupa a hot desk da tarefa; nenhuma mesa e
   tratada como propriedade permanente do agente.
5. Agente ocioso aparece dormindo; agente indisponivel nao e confundido com
   ocioso.
6. Orquestrador nunca sai da sala em qualquer replay de eventos.
7. Consulta/revisao ativa leva participantes a uma sala; conexao inativa do
   Canvas nao movimenta personagens.
8. Bloqueio preserva agente, tarefa e causa visualmente associados na hot desk.
9. Um agente nunca e clonado para representar execucoes simultaneas.
10. As cinco acoes contextuais respeitam estado e policy do Main.
11. Recarregar ou reproduzir o mesmo Event Log resulta no mesmo modelo espacial.
12. Nenhuma acao PixiJS altera entidades diretamente no renderer.
13. Todos os comandos essenciais possuem acesso por teclado e representacao DOM.
14. Reduced motion mantem todos os significados operacionais.
15. Typecheck, testes unitarios do adaptador, testes de interacao e build passam.
16. Uma validacao visual cobre idle, delegacao, working, consulting, reviewing,
    blocked, awaiting human, completed, failed e offline.

## 18. Evidencias exigidas para conclusao

- Testes do `OfficeSceneModel` cobrindo os estados e invariantes deste spec.
- Capturas do escritorio inteiro com 6 e 12 agentes.
- Captura de pelo menos um agente bloqueado e sua tarefa identificavel.
- Gravacao ou sequencia de frames da coreografia de delegacao.
- Verificacao por teclado das cinco acoes contextuais.
- Resultado de typecheck, suite de testes e build.
- Relatorio de integracao confirmando que arquivos da frente paralela foram
  preservados ou reconciliados explicitamente.

---

# Parte v2 — Escritório "Cerrado ao Entardecer"

As seções 19 a 27 são a especificação vigente do Escritório. Regras gerais do
goal que continuam valendo: o Event Log é a fonte de verdade; decisão humana só
dentro da revisão ou do plano (a cena só navega); nada se move sem evento real;
estado nunca só por cor; a lista de agentes é o equivalente acessível da cena;
demos (`?demo=6`, `?demo=12`) são fictícias e sem CLI.

## 19. Tema e elenco

### 19.1 Direção visual (decidido)

- Pixel-art brasileira "Cerrado ao Entardecer": escritório modernista, com
  Brasília ao entardecer vista pela janela, ipê-amarelo e cobogó.
- O entardecer é fixo. A cena não muda de hora nem de luz.
- A interface ao redor usa a paleta escura Cerrado do plano (fundo `#10182B`,
  painel `#19233A`, execução `#86E5CC`, atenção `#FFD181`, bloqueio `#FF9DB4`).
  A cena usa uma paleta fechada própria, declarada no manifesto (§21.4).
- Imagens geradas são só referência. Não servem de fundo nem de sprite.

### 19.2 Os 12 animais (decidido)

| # | Animal | Observação |
| --- | --- | --- |
| 1 | Maestro, lobo-guará | Em pé, maior, com posto próprio fora da grade. Pernas longas, meias pretas, crina e orelhas grandes. |
| 2 | Capivara | |
| 3 | Arara-azul | |
| 4 | Onça-pintada | |
| 5 | Tucano | |
| 6 | Tamanduá | |
| 7 | Tatu-bola | |
| 8 | Coruja | |
| 9 | Mico-leão-dourado | |
| 10 | Lontra | |
| 11 | Papagaio | |
| 12 | Jabuti | |

Não existe "Raposa". A correspondência entre agente e animal está em aberto (§26).

## 20. Planta procedural

### 20.1 Regras (decidido)

- Sem paginação. O `SLOTS_PER_PAGE = 4` da cena atual sai.
- Uma função pura, `layoutOffice`, recebe a lista de agentes e devolve as
  posições. Mesmo elenco, mesma planta.
- O lugar de cada agente vem da ordem de criação. O elenco só acrescenta: um
  agente novo toma o próximo lugar livre; ninguém é remanejado.
- Mudar a atenção (entrega pronta, bloqueio, revisão) não move ninguém. O estado
  muda a etiqueta e a pose, nunca o lugar.
- As mesas formam ilhas de 2 × 2. Sem sobreposição de mesa, etiqueta ou posto.

### 20.2 Faixas (decidido)

| Agentes | Planta |
| --- | --- |
| 1 a 4 | Uma ilha |
| 5 a 8 | Segunda ilha |
| 9 a 12 | Terceira ilha |
| 13 a 24 | Segunda ala |
| 25 a 50 | Alas e minimapa |

### 20.3 Limites

Valem 4, 8, 12, 24 e 50 agentes. O comportamento acima de 50 não faz parte desta
versão; o E9 testa 60 agentes só para garantir que a planta não quebra.

### 20.4 Posto do Maestro

O Maestro fica fora da grade das ilhas, em posto próprio, sempre no mesmo lugar,
independentemente do número de agentes. O posto não conta como vaga de ilha.

## 21. Sprites

### 21.1 Células (decidido)

- Célula de 32 × 32 por animal. Maestro em 32 × 48.
- Tileset de 16 × 16.
- Paleta fechada, declarada no manifesto. Cor fora da paleta reprova no validador.

### 21.2 Poses (decidido)

Trabalhando (2 quadros), esperando, revisando, bloqueado e ocioso. Cada animal
traz todas as poses; o validador reprova sprite incompleto.

### 21.3 Avatar

O avatar da lista de agentes e dos cartões é um recorte do mesmo sprite, definido
por `avatarCrop` no manifesto. Não há segundo conjunto de imagens.

### 21.4 Manifesto `sprites.json` (decidido)

Para cada animal: arquivo, tamanho da célula, quadro de cada pose, `avatarCrop` e
referência à paleta. Um validador de PNG, em node, confere tamanhos, quadros,
paleta e `avatarCrop`.

### 21.5 Provisório e final

O E3 usa sprites provisórios que cumprem o contrato. A arte final (E8) troca os
arquivos sem mudar o manifesto nem o código. Quem produz a arte final está em
aberto (§26).

## 22. Cena, etiqueta e tecnologia

### 22.1 Tecnologia (decidido)

- SVG/DOM com sprites PNG, `image-rendering: pixelated`, escala inteira.
- Etiquetas em HTML, não dentro da imagem.
- Cada mesa é um `<button>` com nome acessível (nome, estado e motivo, quando houver).
- A lista de agentes continua sendo o equivalente acessível da cena. Selecionar
  na mesa ou na lista dá o mesmo resultado.
- Sai o PixiJS (E10). A cena atual em SVG 1280 × 720 com um sprite de lobo é substituída.

### 22.2 Etiqueta por mesa (decidido)

Cada mesa mostra nome, ícone e estado em texto:

| Situação | Ícone | Texto | Destaque |
| --- | --- | --- | --- |
| Em execução | ▶ | Em execução | |
| Em revisão (o reviewer trabalhando) | ◆ | Em revisão | |
| Entrega pronta | relógio | Entrega pronta | contorno amarelo |
| Aguardando você | relógio | Aguardando você | contorno amarelo |
| Bloqueado | ícone de bloqueio | Bloqueado, com o motivo | |

Estado nunca só por cor: o texto e o ícone sempre estão presentes. O nome que a
etiqueta mostra (real ou do animal) está em aberto (§26).

## 23. Câmera (decidido)

- Zoom inteiro de 1 a 6. Nenhuma escala fracionária.
- Deslocamento (pan), botão de centralizar, foco no agente selecionado e tela cheia.
- Isto atualiza a exclusão de zoom e pan da v1 (§10, §15).
- A largura mínima do aplicativo segue em `920 × 640`.
- Câmera é estado de visualização do renderer, não vai para o Event Log.
- Teclado: zoom, deslocamento, centralizar e tela cheia têm atalhos e botões
  rotulados. Escape sai da tela cheia.

## 24. Movimento (decidido em parte)

- Os loops atuais (`ade.css`) saem.
- Nada se move sem evento real. Sem evento, a cena fica parada.
- Um evento de atividade (`execution.activity`) dispara cerca de 600 ms de quadros
  no agente afetado e a cena volta a parar.
- Com `prefers-reduced-motion`, nada se move; os estados continuam por texto,
  ícone e pose estática.
- Não há caminhada, pathfinding nem deslocamento entre mesas.
- Se a cena fica totalmente parada ou usa poucos quadros por evento está em aberto
  (§26). Os 600 ms acima são o ponto de partida do plano, não uma decisão fechada.

## 25. Modo Dividido

- Trabalho à esquerda e Escritório ao vivo à direita, com a fila ("Precisa de
  você") e o Quadro compactos.
- A cena do Dividido usa as mesmas coordenadas e a mesma planta do Escritório;
  só muda o tamanho.
- Nomes com tamanho mínimo legível. Se não couberem, vale o recorte da câmera,
  nunca texto ilegível.
- A seleção é a mesma nos três modos: selecionar no Escritório, no Dividido ou na
  lista seleciona o mesmo agente. Nenhum modo tem estado próprio.

## 26. Decisões abertas (não decididas)

| # | Decisão | Opções | Antes de |
| --- | --- | --- | --- |
| a | Movimento | Cena parada, ou poucos quadros por evento (§24) | E7 |
| b | Animal de cada agente | Hash determinístico ou evento persistido | E1 |
| c | Mais de 12 agentes | Variantes por acessório ou cor, ou numeração | E9 |
| d | Nome na etiqueta | Nome real do agente ou nome do animal | E4 |
| e | Agrupamento por equipe | Agrupar as ilhas por equipe ou manter só a ordem de criação | E9 |
| f | Arte final | Quem produz (artista, ferramenta) e licença | E8 |

Enquanto uma decisão estiver aberta, o PR que depende dela não começa.

## 27. Critérios de aceite por PR

Todo PR passa `npm test`, `npm run typecheck`, `git diff --check` e
`ferramentas/checa_entrega.sh`. PRs visuais anexam captura comparada com a
referência aprovada.

### E1 · Elenco estável (`office-roster.ts`)

1. O lugar do agente é função da ordem de criação; mesmo log, mesmos lugares.
2. Acrescentar um agente não muda nenhum lugar existente.
3. Mudar a atenção (entrega pronta, bloqueio, revisão) não muda nenhum lugar.
4. O estado da cena vem do estado operacional já projetado, sem novo caminho de escrita.
5. Teste cobre as três regras acima e a repetição do mesmo log.
6. Depende da decisão b (§26).

### E2 · Planta (`layoutOffice`)

1. Função pura e determinística.
2. Ilhas 2 × 2, nas faixas 1–4, 5–8, 9–12, 13–24 (segunda ala) e 25–50 (alas e minimapa).
3. Maestro fora da grade, no mesmo lugar em todas as faixas.
4. Sem sobreposição de mesa, etiqueta ou posto, testado nos limites 4, 8, 12, 24 e 50.
5. Acrescentar um agente só acrescenta lugares.

### E3 · Sprites provisórios

1. `sprites.json` com célula 32 × 32 e Maestro 32 × 48.
2. Os 12 animais com todas as poses (trabalhando em 2 quadros, esperando, revisando, bloqueado e ocioso).
3. `avatarCrop` por animal; o avatar da lista sai do mesmo sprite.
4. Tileset 16 × 16.
5. Validador de PNG em node reprova tamanho errado, pose faltante, cor fora da paleta e `avatarCrop` inválido, com teste dos casos de falha.

### E4 · Nova cena

1. 12 mesas visíveis, sem paginação; `SLOTS_PER_PAGE` removido.
2. Etiqueta por mesa com nome, ícone e estado em texto, e o motivo quando bloqueado.
3. Entrega pronta e Aguardando você com contorno amarelo.
4. Sprites `pixelated`, escala inteira.
5. Cada mesa é `<button>` com `aria-label`; a lista de agentes continua equivalente.
6. O teste `renderer-commands-only` segue verde.
7. Depende da decisão d (§26).

### E5 · Câmera

1. Reducer de zoom inteiro de 1 a 6; zoom fora do intervalo é limitado, nunca fracionário.
2. Pan, centralizar, foco no selecionado e tela cheia.
3. Teste prova que nenhuma escala fracionária é produzida.
4. Atalhos de teclado e botões rotulados.
5. Estado da câmera não é publicado no Event Log.

### E6 · Dividido

1. Cena à direita com as mesmas coordenadas do Escritório.
2. Nomes com tamanho mínimo definido e testado.
3. A seleção é a mesma nos três modos; teste de seleção cruzada.
4. Fila e Quadro compactos continuam só navegando; a decisão humana fica na revisão ou no plano.

### E7 · Movimento por evento

1. `execution.activity` dispara cerca de 600 ms de quadros no agente afetado.
2. Os loops de `ade.css` foram removidos.
3. Sem evento, nada se move.
4. Com `prefers-reduced-motion`, nada se move.
5. Depende da decisão a (§26).

### E8 · Arte final

1. 12 animais, Maestro e cenário (Brasília, ipê, cobogó) no contrato do manifesto.
2. Validador do manifesto verde.
3. Fonte e licença da arte registradas no repositório.
4. Depende da decisão f (§26).

### E9 · Panorâmica

1. Grupos e minimapa para 25 a 50 agentes.
2. Testes com 25 e 60 agentes.
3. Selecionar no minimapa move a câmera ao agente.
4. Depende das decisões c e e (§26).

### E10 · Remoção do legado

1. Removidos `Office.tsx`, `office-layout`, `office-hud`, `office-interactions`, PixiJS, `@pixi/react` e os testes deles.
2. Nenhuma importação restante.
3. `build` OK.
4. Os testes que liam texto do código removido foram reescritos, não só apagados.

### Evidências do conjunto

- Capturas do Escritório com 6 e 12 agentes, comparadas com `escritorio-v2.png`.
- Captura do Dividido comparada com `dividido-v2.png`.
- Verificação por teclado de seleção, zoom, pan e tela cheia.
- Teste com `prefers-reduced-motion` ativo.
