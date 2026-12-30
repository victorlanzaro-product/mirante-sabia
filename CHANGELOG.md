# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). O projeto ainda está na v0.x: a interface e os dados gravados podem mudar entre versões.

## [Não lançado]

### Adicionado

- Squad de agentes coordenado pelo Mirante, com papéis de Dev e Reviewer (opcional no Modo Rápido), e decisões de aprovar entrega, pedir ajustes e integrar sempre do usuário.
- Integração na branch local por `cherry-pick`, com confirmação, sem push, recusando alterações locais sem commit e desfazendo em caso de conflito.
- Ação **Abrir PR** para publicar uma entrega no GitHub (`git push` da branch e `gh pr create`), sempre mediante confirmação do usuário.
- Adaptadores em `src/runtimes` para Codex CLI e Claude Code (todos os papéis), Cursor CLI (`agent`, apenas conversa, leitura e revisão — bloqueado como Dev) e base para provider `openai-compatible` via API Key direta (cofre local cifrado com `safeStorage` fora do Event Log e painel de configuração/teste em Configurações → Ferramentas), com provider e modelo escolhidos por agente e verificação de estado em Configurações.
- Cada Dev trabalha em um Git worktree separado, com terminal embutido isolado por worktree (`node-pty`).
- Registro de eventos em SQLite local, com remoção de segredos em formatos conhecidos antes de gravar evidências.
- Telas Trabalho, Escritório (pixel art do Cerrado, com o Mirante circulando), Atividade e Configurações.
- Refatoração visual com paleta sóbria e suporte aos temas escuro, claro e de alto contraste em toda a interface (incluindo Escritório, Revisão, Quadro, Terminal e Configurações).
- Instaladores `.dmg` para macOS (Apple Silicon `arm64` e Intel `x64`) e `.exe` para Windows (`x64`), workflow de rascunho de release no GitHub Actions com `SHA256SUMS.txt`, leitura do `PATH` do shell de login ao abrir pelo Finder e guia de instalação em `docs/instalar-no-mac.md`.
- Modo Web local (`MIRANTE_WEB_SERVER=1`): servidor HTTP/SSE em loopback (`127.0.0.1`) protegido por token aleatório de sessão, servindo a interface estática e a ponte `WebMiranteBridge` no navegador.
- Preparo e abertura de projetos pela interface, com suporte a clonar repositórios Git.
- Escolha entre conversa (chat) ou terminal para interagir com os agentes, além de modo rápido e time livre configurável.
- Atalho `F8` para o próximo pedido que espera pelo usuário.
- Modo demonstração sem login e sem executar agentes (`npm run dev:web`, `?demo=ipe|6|12`).
- Vários projetos, criação de projeto e retomada da execução.
- CI no GitHub Actions: typecheck, testes e `git diff --check`.
- Teste automático em um Mac com Apple Silicon: instalação, build, terminal, ciclo completo no app e geração do `.dmg`.
- Revisão automática dos PRs por IA, em um único comentário do app Mirante Sabiá. Só comenta: não altera código, não aprova e não integra.
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, modelos de issue e de PR, e Dependabot.
- Apresentação animada do Mirante no primeiro uso, com uma decisão por etapa. Dá para pular, retomar e rever em Configurações.
- Pedido feito pela apresentação ou pela conversa vira plano, e aprovar o plano já começa as tarefas livres. O que ficar esperando mostra o motivo.
- Ferramenta e modelo de cada agente aparecem no plano antes de ele começar.
- **Aprovar e integrar** em um clique, com projeto e branch à vista. O app confere o projeto antes da decisão e, se algo impedir, explica e oferece **Só aprovar**.
- A revisão avisa, antes de **Pedir ajustes**, que o agente recomeça na hora e usa a conta de IA da pessoa.
- Base para português e inglês: o idioma se escolhe na apresentação ou em Configurações > Aparência e fica salvo. Por enquanto as abas e os botões do topo, os filtros e a contagem do Escritório, a apresentação (menos a lista de ferramentas e os campos de Ajustar) e o seletor estão traduzidos; o resto segue em português.
- **Privacidade e feedback** em Configurações: o que fica no computador e o que sai, quais empresas recebem dados das IAs conectadas, apagar o histórico do projeto (com aviso quando uma cópia antiga ainda pode ter o texto) e contar um problema ou ideia. O relato mostra o texto exato, com senhas escondidas, também as escritas em frase, como "minha senha é…", e só é publicado quando a pessoa confirma no GitHub. Em português e inglês.
- Resumo ao concluir uma entrega: o que mudou, teste, parecer, branch, commit, modelo e custo quando a ferramenta informa, com o próximo passo.
- Faixa **Agora, Próximo e Você** no alto da conversa.

### Alterado

- No Windows, a falta do Git aponta para o Git for Windows, e os comandos de instalação das ferramentas de IA usam o instalador oficial de cada fornecedor.
- A pergunta de revisão aparece como aviso que dá para fechar, com a opção recomendada já marcada, sem travar o campo de mensagem.
- A demonstração no navegador mostra a faixa **Demonstração com dados fictícios. Nada é executado.**, sem as boas-vindas de instalação, e os agentes usam os nomes dos animais.
- Configurações: **Ferramentas de IA**, **Conferir de novo** e **Marcar como conta pessoal**. O motivo da rejeição do plano só aparece depois de **Rejeitar plano**.
- O aviso do comando de verificação explica que o comando roda no computador, fora do isolamento, com as permissões da pessoa.
- O **Escritório** agora fica em uma floresta do Cerrado, com Brasília ao fundo: cada agente tem uma clareira, oito por tela, e o Mirante fica no centro. O seletor de cidade saiu.
- Textos da interface sem termos internos: "squad" virou "time", "Reviewer" virou "Revisor", e as telas de Atividade e Configurações usam palavras comuns. Um teste impede a volta desses termos.
- Objetivo do projeto é opcional.
- Uma falha mostra o que houve, o que fazer e **Tentar de novo** no próprio pedido, com o texto original em Detalhes técnicos.
- Agentes são orientados a escrever em português do Brasil, e as respostas mostram títulos, listas numeradas e blocos de código formatados.

### Corrigido

- O Revisor e o Desenvolvedor recebem os ajustes que a pessoa pediu, e o mais novo vale sobre o plano. Antes, a revisão podia devolver exatamente o que a pessoa tinha mandado mudar.
- **Pedir ajustes** recomeça a tarefa sem um segundo clique, e uma tarefa devolvida diz por quê.
- A pasta escolhida na apresentação passa a ser o projeto aberto.
- Pedido de permissão fica no alto da conversa, com os botões sempre à vista.
- A janela não rola mais sozinha escondendo o cabeçalho.
- Terminal abre a ferramenta com o modelo escolhido para o agente. Antes, usava sempre o modelo padrão da ferramenta.
- O texto de exemplo do objetivo do projeto não é mais enviado aos agentes.
- Aviso de tarefa criada some quando deixa de ser verdade.
- Fechar o app antes do primeiro pedido não perde mais a última etapa da apresentação de um projeto novo.
- Pedido em um time só com revisor avisa que falta quem execute, em vez de ir para o revisor.
- A falha ao compilar o terminal cita `make`, além do compilador C++ e do Python 3.
- Títulos da descrição do PR passam a ser renderizados corretamente como títulos no GitHub, e a revisão aguarda a resposta do GitHub antes de oferecer a ação principal.
- Redação de variáveis sensíveis e auditoria única de redação.
- Histórico mais fiel ao que de fato aconteceu.
- Teste de orquestração instável.
- Execução de `npm run dev` em Linux e Windows.
- Escritório conta "esperando você" com a mesma regra da tela Trabalho: agente bloqueado ou com falha não entra mais na conta.
- Sessão do Mirante abre na pergunta de revisão pendente, e a demonstração mostra a mesma pasta fictícia no Mirante e em Configurações.
- Preferência de revisão preservada na criação do projeto (`project.created`) e definida por padrão na demonstração.
- Escritório com mesas de largura uniforme, etiqueta de status sem corte no meio da palavra e painel de detalhe abrindo na lateral quando não cabe na tela.
- Instalador para macOS: `npm run dist:mac` funciona em um Mac sem headers do Electron em cache, e o app empacotado não fecha mais ao abrir. O arquivo passa a se chamar `Mirante Sabia.app`, sem acento, e ganha o ícone do Sabiá.
- Plano do Mirante usa só as ferramentas preparadas no projeto, aproveita o time que já existe e segue a preferência de revisão salva. Antes, ele podia propor o Codex em um projeto preparado só com o Claude Code.
- A conversa não diz mais "Nada espera por você" acima de um pedido de permissão do próprio agente.
- Modo Rápido não entrega mais a implementação ao revisor depois de um plano aplicado.
- Plano com tarefa sem responsável é completado quando só um especialista pode executar, em vez de falhar.
- Avisos do sistema ligados uma vez só na abertura do app, sem repetição.
- Reviewer 4 na demonstração 6 sem execuções em andamento contradizendo o estado "Entrega pronta".

[Não lançado]: https://github.com/victorlanzaro-product/mirante-sabia/commits/main
