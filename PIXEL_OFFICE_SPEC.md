# Mirante Sabiá — Pixel Office Visual Spec

Status: aprovado para implementacao incremental  
Versao: 1.0  
Data: 27 de agosto de 2026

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

- O estado padrao mostra todo o escritorio, sem pan obrigatorio.
- O layout reorganiza hot desks para manter todos os agentes relevantes visiveis.
- Zoom e pan ficam fora do primeiro corte; `Centralizar escritorio` fica reservado
  para quando forem introduzidos.
- Ao abrir o inspetor, a cena reduz sua area util sem cortar o orquestrador, os
  agentes ativos ou as hot desks bloqueadas.
- A aplicacao desktop deve funcionar a partir de `920 × 640`; em dimensoes
  menores, o inspetor vira drawer sobreposto.

## 11. Movimento, pathfinding e ocupacao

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

- Estado nao depende apenas de cor, movimento ou som.
- Todos os agentes, tarefas, salas e comandos sao alcancaveis pelo teclado.
- Elementos PixiJS interativos possuem equivalente semantico no DOM.
- O inspetor anuncia mudancas criticas em regiao `aria-live` sem narrar movimento
  ambiente.
- Rotulos mostram nomes reais de estado e tarefa; nenhuma fala humoristica e
  inserida.
- Erros explicam o que falhou e qual acao segura esta disponivel.

## 14. Performance

- Meta de renderizacao: 60 fps em hardware desktop comum; sprites podem animar a
  6–10 quadros visuais por segundo.
- Um unico ticker coordena movimento e animacao.
- Spritesheets e texturas sao carregados uma vez e reutilizados.
- Atualizacoes da store recalculam o modelo somente quando entidades relevantes
  mudarem.
- O aceite inclui 12 agentes, 5 hot desks e 3 salas sem queda perceptivel de
  resposta dos comandos.

## 15. Fora do primeiro corte

- Editor de planta.
- Customizador manual de personagem.
- Multiplos andares.
- Pan, zoom livre ou minimapa.
- Objetos puramente comicos e falas de sitcom.
- Arrastar personagens para comandar o dominio.
- Representar uma mesma pessoa com clones simultaneos.
- Replica de layout, marca ou personagens de propriedade audiovisual existente.

## 16. Fases de implementacao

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
